// Shared config, clients, ABIs and the run tracer for Snapback scripts.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { createPublicClient, createWalletClient, defineChain, http, nonceManager, parseAbi, parseEther } from "viem";
import { privateKeyToAccount } from "viem/accounts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

function readEnv(file) {
  const out = {};
  for (const line of readFileSync(join(ROOT, file), "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"\r\n]*)"?\s*$/);
    if (m) out[m[1]] = m[2].trim();
  }
  return out;
}

export const addr = readEnv("deployments/snapback.env");

export const chains = {
  base: defineChain({
    id: 84532,
    name: "Base Sepolia",
    nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [process.env.BASE_RPC || "https://sepolia.base.org"] } },
  }),
  uni: defineChain({
    id: 1301,
    name: "Unichain Sepolia",
    nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [process.env.UNI_RPC || "https://sepolia.unichain.org"] } },
  }),
  lasna: defineChain({
    id: 5318007,
    name: "Reactive Lasna",
    nativeCurrency: { name: "lREACT", symbol: "lREACT", decimals: 18 },
    rpcUrls: { default: { http: [process.env.LASNA_RPC || "https://lasna-rpc.rnk.dev/"] } },
  }),
};

export const pub = Object.fromEntries(
  Object.entries(chains).map(([k, c]) => [k, createPublicClient({ chain: c, transport: http(), pollingInterval: 200 })]),
);

let _account;
export function account() {
  if (!_account) {
    let pk = readEnv(".env").PRIVATE_KEY;
    if (!pk) throw new Error("PRIVATE_KEY missing in .env");
    if (!pk.startsWith("0x")) pk = `0x${pk}`;
    // Local nonce tracking: public RPCs behind load balancers can report a stale nonce between quick txs.
    _account = privateKeyToAccount(pk, { nonceManager });
  }
  return _account;
}

export function wallet(chainKey) {
  return createWalletClient({ account: account(), chain: chains[chainKey], transport: http() });
}

export const abi = {
  pool: parseAbi([
    "function price() view returns (uint256)",
    "function reserveEth() view returns (uint256)",
    "function reserveUsd() view returns (uint256)",
    "function getAmountOut(uint256 amountIn, bool ethIn) view returns (uint256)",
    "function swapExactIn(bool ethIn, uint256 amountIn, uint256 minOut, address to) returns (uint256)",
    "event Sync(uint256 reserveEth, uint256 reserveUsd, uint256 timestamp)",
  ]),
  gap: parseAbi(["function open(bool sellEth, uint256 amount) returns (uint256)"]),
  token: parseAbi([
    "function mint(address to, uint256 amount)",
    "function approve(address spender, uint256 amount) returns (bool)",
    "function balanceOf(address) view returns (uint256)",
    "function allowance(address, address) view returns (uint256)",
  ]),
  brain: parseAbi([
    "function runId() view returns (uint256)",
    "function lastFireAt() view returns (uint256)",
    "function cooldownSeconds() view returns (uint256)",
    "function currentGap() view returns (uint256 gapBps, uint8 cheap)",
    "event GapDetected(uint256 indexed runId, uint8 indexed cheapVenue, uint256 gapBps, uint256 ethAmount, uint256 usdIn, uint256 expectedUsdOut, uint256 gapAt, uint256 detectedAt)",
  ]),
  executor: parseAbi([
    "event LegExecuted(uint256 indexed runId, bool indexed buyEth, uint256 amountIn, uint256 amountOut, uint256 gapAt, uint256 executedAt)",
    "event LegSkipped(uint256 indexed runId, bool indexed buyEth, uint256 amountIn, uint256 minOut, uint256 quotedOut, uint8 reason)",
  ]),
};

export const venue = {
  base: { chain: "base", pool: addr.BASE_POOL, executor: addr.BASE_EXECUTOR, gap: addr.BASE_GAPMAKER, eth: addr.BASE_ETH, usd: addr.BASE_USD },
  uni: { chain: "uni", pool: addr.UNI_POOL, executor: addr.UNI_EXECUTOR, gap: addr.UNI_GAPMAKER, eth: addr.UNI_ETH, usd: addr.UNI_USD },
};

/** Measured average block times (seconds), used to turn same-chain block counts into time. */
export const BLOCK_TIME = { base: 0.2, uni: 1.0, lasna: 1.09 };

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const now = () => performance.timeOrigin + performance.now(); // ms, sub-ms resolution
export const fmt = (x, d = 2) => (x === null || x === undefined ? "n/a" : Number(x).toFixed(d));

const tsCache = new Map();
export async function blockTs(chainKey, blockNumber) {
  const key = `${chainKey}:${blockNumber}`;
  if (!tsCache.has(key)) {
    // Load-balanced RPCs can return a log before every node has the block: retry briefly.
    for (let i = 0; ; i++) {
      try {
        const b = await pub[chainKey].getBlock({ blockNumber });
        tsCache.set(key, Number(b.timestamp));
        break;
      } catch (e) {
        if (i >= 8) throw e;
        await sleep(300);
      }
    }
  }
  return tsCache.get(key);
}

/** Logs from `from` to the current head, in small windows (public RPCs drop wide ranges silently). */
export async function logsSince(chainKey, params, from, window = 400n) {
  const head = await pub[chainKey].getBlockNumber();
  const out = [];
  for (let s = from; s <= head; s += window) {
    const e = s + window - 1n > head ? head : s + window - 1n;
    out.push(...(await pub[chainKey].getLogs({ ...params, fromBlock: s, toBlock: e })));
  }
  return out;
}

export async function prices() {
  const [b, u] = await Promise.all([
    pub.base.readContract({ address: venue.base.pool, abi: abi.pool, functionName: "price" }),
    pub.uni.readContract({ address: venue.uni.pool, abi: abi.pool, functionName: "price" }),
  ]);
  return { base: Number(b) / 1e18, uni: Number(u) / 1e18 };
}

/** Wait until the brain's cooldown has passed (by Lasna block time), plus a margin. */
export async function waitForCooldown(marginSec = 2) {
  const [last, cd] = await Promise.all([
    pub.lasna.readContract({ address: addr.BRAIN, abi: abi.brain, functionName: "lastFireAt" }),
    pub.lasna.readContract({ address: addr.BRAIN, abi: abi.brain, functionName: "cooldownSeconds" }),
  ]);
  for (;;) {
    const b = await pub.lasna.getBlock();
    if (Number(b.timestamp) >= Number(last + cd) + marginSec) return;
    await sleep(500);
  }
}

/**
 * Open a gap on `where` ("base" or "uni") and trace the full Snapback loop.
 * Returns timings from on-chain block timestamps and from this watcher's wall clock.
 */
export async function openGapAndTrace({ where, sellEth, amount, timeoutMs = 45_000, onEvent = () => {} }) {
  const startBlocks = {
    base: await pub.base.getBlockNumber(),
    uni: await pub.uni.getBlockNumber(),
    lasna: await pub.lasna.getBlockNumber(),
  };
  const prevRun = await pub.lasna.readContract({ address: addr.BRAIN, abi: abi.brain, functionName: "runId" });

  const tSend = now();
  const hash = await wallet(where).writeContract({
    address: venue[where].gap,
    abi: abi.gap,
    functionName: "open",
    args: [sellEth, amount],
  });
  const receipt = await pub[where].waitForTransactionReceipt({ hash, pollingInterval: 150 });
  const tGap = now();
  const gapTs = await blockTs(where, receipt.blockNumber);
  onEvent("gap", { hash, ms: tGap - tSend });

  const rec = {
    where,
    sellEth,
    amount: amount.toString(),
    gapTx: hash,
    gapBlock: Number(receipt.blockNumber),
    gapTs,
    status: receipt.status,
    wall: { gapConfirmed: tGap - tSend },
    chainTs: {},
    legs: {},
  };
  if (receipt.status !== "success") return { ...rec, outcome: "gap-reverted" };

  const deadline = tSend + timeoutMs;
  let runId = null;
  const brainEvents = abi.brain.filter((x) => x.type === "event");
  while (now() < deadline) {
    // Poll all three chains in parallel; executor logs are matched to the run once it is known.
    const [lasnaLogs, baseLogs, uniLogs] = await Promise.all([
      runId === null ? logsSince("lasna", { address: addr.BRAIN, events: brainEvents }, startBlocks.lasna) : [],
      rec.legs.base ? [] : logsSince("base", { address: venue.base.executor, events: abi.executor }, startBlocks.base, 100n),
      rec.legs.uni ? [] : logsSince("uni", { address: venue.uni.executor, events: abi.executor }, startBlocks.uni, 100n),
    ]);
    const tSeen = now();

    if (runId === null) {
      const hit = lasnaLogs.find((l) => l.eventName === "GapDetected" && l.args.runId > prevRun);
      if (hit) {
        runId = hit.args.runId;
        rec.runId = Number(runId);
        rec.reactTx = hit.transactionHash;
        rec.reactBlock = Number(hit.blockNumber);
        rec.gapBps = Number(hit.args.gapBps);
        rec.ethAmount = Number(hit.args.ethAmount) / 1e18;
        rec.expectedProfitUsd = (Number(hit.args.expectedUsdOut) - Number(hit.args.usdIn)) / 1e18;
        rec.cheap = Number(hit.args.cheapVenue) === 0 ? "base" : "uni";
        rec.wall.detected = tSeen - tSend;
        // Lasna (CometBFT) stamps a block with the previous block's commit time, so this reads ~1 block early.
        rec.chainTs.detected = (await blockTs("lasna", hit.blockNumber)) - gapTs;
        onEvent("detected", rec);
      }
    }

    for (const [k, logs] of [["base", baseLogs], ["uni", uniLogs]]) {
      if (rec.legs[k] || runId === null) continue;
      const hit = logs.find((l) => l.args.runId === runId);
      if (!hit) continue;
      const ts = await blockTs(k, hit.blockNumber);
      const leg = {
        tx: hit.transactionHash,
        result: hit.eventName === "LegExecuted" ? "executed" : `skipped(${hit.args.reason})`,
        buyEth: hit.args.buyEth,
        amountIn: Number(hit.args.amountIn) / 1e18,
        amountOut: hit.eventName === "LegExecuted" ? Number(hit.args.amountOut) / 1e18 : 0,
        block: Number(hit.blockNumber),
        chainTs: ts - gapTs,
        wall: tSeen - tSend,
      };
      if (k === where) {
        // Same chain as the gap: count blocks for sub-second precision on Base.
        leg.blocksAfterGap = leg.block - rec.gapBlock;
        leg.sameChainSeconds = Number((leg.blocksAfterGap * BLOCK_TIME[k]).toFixed(2));
      }
      rec.legs[k] = leg;
      onEvent("leg", { chain: k, ...leg });
    }
    if (rec.legs.base && rec.legs.uni) break;
    await sleep(150);
  }

  if (runId === null) rec.outcome = "not-detected";
  else if (!rec.legs.base || !rec.legs.uni) rec.outcome = "legs-missing";
  else if (rec.legs.base.result === "executed" && rec.legs.uni.result === "executed") rec.outcome = "closed";
  else rec.outcome = "leg-skipped";

  if (rec.legs.base && rec.legs.uni) {
    rec.chainTs.loop = Math.max(rec.legs.base.chainTs, rec.legs.uni.chainTs);
    rec.wall.loop = Math.max(rec.legs.base.wall, rec.legs.uni.wall);
    const buy = rec.legs[rec.cheap];
    const sell = rec.legs[rec.cheap === "base" ? "uni" : "base"];
    if (buy.result === "executed" && sell.result === "executed") rec.realisedProfitUsd = sell.amountOut - buy.amountIn;
  }
  return rec;
}

export { parseEther };
