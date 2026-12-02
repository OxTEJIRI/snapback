// Live reads from Base Sepolia, Unichain Sepolia and Reactive Lasna, straight from public RPCs.
import { createPublicClient, defineChain, http, parseAbi } from "https://cdn.jsdelivr.net/npm/viem@2.21.55/+esm";
import { ADDR, CHAINS } from "./config.js";

export const viemChain = (k) =>
  defineChain({
    id: CHAINS[k].id,
    name: CHAINS[k].name,
    nativeCurrency: { name: k === "lasna" ? "lREACT" : "ETH", symbol: k === "lasna" ? "lREACT" : "ETH", decimals: 18 },
    rpcUrls: { default: { http: [CHAINS[k].rpc] } },
    blockExplorers: { default: { name: "Explorer", url: CHAINS[k].explorer } },
  });

export const pub = Object.fromEntries(
  ["base", "uni", "lasna"].map((k) => [k, createPublicClient({ chain: viemChain(k), transport: http(CHAINS[k].rpc), pollingInterval: 400 })]),
);

export const ABI = {
  pool: parseAbi([
    "function reserveEth() view returns (uint256)",
    "function reserveUsd() view returns (uint256)",
  ]),
  gap: parseAbi(["function open(bool sellEth, uint256 amount) returns (uint256)"]),
  brain: parseAbi([
    "function runId() view returns (uint256)",
    "function lastFireAt() view returns (uint256)",
    "event GapDetected(uint256 indexed runId, uint8 indexed cheapVenue, uint256 gapBps, uint256 ethAmount, uint256 usdIn, uint256 expectedUsdOut, uint256 gapAt, uint256 detectedAt)",
  ]),
  system: parseAbi(["function reserves(address) view returns (uint256)", "function debt(address) view returns (uint256)"]),
  executor: parseAbi([
    "event LegExecuted(uint256 indexed runId, bool indexed buyEth, uint256 amountIn, uint256 amountOut, uint256 gapAt, uint256 executedAt)",
    "event LegSkipped(uint256 indexed runId, bool indexed buyEth, uint256 amountIn, uint256 minOut, uint256 quotedOut, uint8 reason)",
  ]),
};

const E18 = 1e18;

/** Current reserves and price on both pools. */
export async function market() {
  const read = (k, fn) => pub[k].readContract({ address: ADDR[k].pool, abi: ABI.pool, functionName: fn });
  const [be, bu, ue, uu] = await Promise.all([read("base", "reserveEth"), read("base", "reserveUsd"), read("uni", "reserveEth"), read("uni", "reserveUsd")]);
  const base = { eth: Number(be) / E18, usd: Number(bu) / E18 };
  const uni = { eth: Number(ue) / E18, usd: Number(uu) / E18 };
  base.price = base.usd / base.eth;
  uni.price = uni.usd / uni.eth;
  const lo = Math.min(base.price, uni.price), hi = Math.max(base.price, uni.price);
  return { base, uni, gapPct: ((hi - lo) / lo) * 100, cheap: base.price < uni.price ? "base" : "uni" };
}

export async function blocks() {
  const [b, u, l] = await Promise.all(["base", "uni", "lasna"].map((k) => pub[k].getBlockNumber()));
  return { base: b, uni: u, lasna: l };
}

/** Brain run counter and funds (balance + reserves - debt, in lREACT). */
export async function brainState() {
  const [run, bal, res, debt] = await Promise.all([
    pub.lasna.readContract({ address: ADDR.brain, abi: ABI.brain, functionName: "runId" }),
    pub.lasna.getBalance({ address: ADDR.brain }),
    pub.lasna.readContract({ address: ADDR.system, abi: ABI.system, functionName: "reserves", args: [ADDR.brain] }),
    pub.lasna.readContract({ address: ADDR.system, abi: ABI.system, functionName: "debt", args: [ADDR.brain] }),
  ]);
  return { runId: Number(run), funds: (Number(bal) + Number(res) - Number(debt)) / E18 };
}

/** Logs in small windows: public RPCs silently drop wide ranges. */
export async function logsSince(k, params, from, windowSize = 400n) {
  const head = await pub[k].getBlockNumber();
  const out = [];
  for (let s = from; s <= head; s += windowSize) {
    const e = s + windowSize - 1n > head ? head : s + windowSize - 1n;
    out.push(...(await pub[k].getLogs({ ...params, fromBlock: s, toBlock: e })));
  }
  return out;
}

const tsCache = new Map();
export async function blockTs(k, n) {
  const key = `${k}:${n}`;
  if (!tsCache.has(key)) {
    for (let i = 0; ; i++) {
      try {
        tsCache.set(key, Number((await pub[k].getBlock({ blockNumber: n })).timestamp));
        break;
      } catch (e) {
        if (i > 6) throw e;
        await new Promise((r) => setTimeout(r, 300));
      }
    }
  }
  return tsCache.get(key);
}

const brainEvents = ABI.brain.filter((x) => x.type === "event");

/** GapDetected events on Lasna from `from` to head. */
export async function gapEvents(from) {
  const logs = await logsSince("lasna", { address: ADDR.brain, events: brainEvents }, from);
  return logs.filter((l) => l.eventName === "GapDetected");
}

/** Executor leg for `runId` on chain `k`, searching from block `from`. */
export async function findLeg(k, runId, from) {
  const logs = await logsSince(k, { address: ADDR[k].executor, events: ABI.executor }, from, 100n);
  return logs.find((l) => l.args.runId === BigInt(runId)) || null;
}

export const fmtPrice = (p) => (Number.isFinite(p) ? p.toLocaleString("en-US", { maximumFractionDigits: 0 }) : "—");
export const fmtBlock = (n) => Number(n).toLocaleString("en-US");
