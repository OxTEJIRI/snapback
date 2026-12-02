// Race: a conventional polling bot vs Snapback (Reactive) on the same price gap.
//   node race.mjs --intervals 1000,5000 --per 2
// The bot polls both pools every N ms from this machine, uses the same threshold and sizing
// as the brain, and trades from its own wallet inventory. Whoever lands first on a chain wins
// that chain; the loser reverts (bot) or skips (Snapback) because the price already moved.
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { abi, account, fmt, now, openGapAndTrace, parseEther, prices, pub, sleep, venue, waitForCooldown, wallet } from "./lib.mjs";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "results");
const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const INTERVALS = arg("intervals", "1000,5000").split(",").map(Number);
const PER = Number(arg("per", 2));

// Same parameters as SnapbackBrain.
const THRESHOLD_BPS = 80n, SIZE_BPS = 9000n, MAX_ETH = parseEther("10"), SLIP_BPS = 50n, FEE = 30n, BPS = 10000n;

function isqrt(n) {
  if (n < 2n) return n;
  let x = n, y = (x + 1n) / 2n;
  while (y < x) [x, y] = [y, (y + n / y) / 2n];
  return x;
}

/** Mirror of SnapbackBrain.quote(): returns null when there is nothing worth doing. */
function quote(r) {
  const pa = r.base.usd * r.uni.eth, pb = r.uni.usd * r.base.eth;
  const [lo, hi] = pa < pb ? [pa, pb] : [pb, pa];
  const gapBps = ((hi - lo) * BPS) / lo;
  if (gapBps < THRESHOLD_BPS) return null;
  const cheap = pa < pb ? "base" : "uni", exp = cheap === "base" ? "uni" : "base";
  const c = r[cheap], e = r[exp];
  const sC = isqrt(c.eth * c.usd), sE = isqrt(e.eth * e.usd);
  const num = sE * c.eth, sub = sC * e.eth;
  if (num <= sub) return null;
  let dx = (((num - sub) / (sC + sE)) * SIZE_BPS) / BPS;
  if (dx > MAX_ETH) dx = MAX_ETH;
  const usdIn = (c.usd * dx * BPS) / ((c.eth - dx) * (BPS - FEE)) + 1n;
  const inF = dx * (BPS - FEE);
  const usdOut = (inF * e.usd) / (e.eth * BPS + inF);
  if (usdOut <= usdIn) return null;
  return { cheap, exp, gapBps, dx, usdIn, usdOut };
}

async function reserves() {
  const read = (k, fn) => pub[k].readContract({ address: venue[k].pool, abi: abi.pool, functionName: fn });
  const [be, bu, ue, uu] = await Promise.all([read("base", "reserveEth"), read("base", "reserveUsd"), read("uni", "reserveEth"), read("uni", "reserveUsd")]);
  return { base: { eth: be, usd: bu }, uni: { eth: ue, usd: uu } };
}

async function prepareBotInventory() {
  const me = account().address;
  for (const k of ["base", "uni"]) {
    const v = venue[k], w = wallet(k);
    for (const [tok, amt] of [[v.eth, parseEther("40")], [v.usd, parseEther("120000")]]) {
      const bal = await pub[k].readContract({ address: tok, abi: abi.token, functionName: "balanceOf", args: [me] });
      if (bal < amt) {
        const h = await w.writeContract({ address: tok, abi: abi.token, functionName: "mint", args: [me, amt] });
        await pub[k].waitForTransactionReceipt({ hash: h });
      }
      const al = await pub[k].readContract({ address: tok, abi: abi.token, functionName: "allowance", args: [me, v.pool] });
      if (al < amt * 100n) {
        const h = await w.writeContract({ address: tok, abi: abi.token, functionName: "approve", args: [v.pool, 2n ** 255n] });
        await pub[k].waitForTransactionReceipt({ hash: h });
      }
    }
  }
}

/** Polls until it sees a tradeable gap (or is stopped), then fires both legs. */
function startBot(intervalMs, tStart) {
  let stop = false;
  const result = { intervalMs, polls: 0 };
  const done = (async () => {
    // Random phase, like a real cron that is not synchronised with the market.
    await sleep(Math.random() * intervalMs);
    while (!stop) {
      const tPoll = now();
      const r = await reserves();
      result.polls++;
      const q = quote(r);
      if (q) {
        result.detected = now() - tStart;
        result.pollRpcMs = now() - tPoll;
        result.gapBps = Number(q.gapBps);
        const send = async (k, ethIn, amountIn, minOut) => {
          const tS = now();
          try {
            const hash = await wallet(k).writeContract({
              address: venue[k].pool,
              abi: abi.pool,
              functionName: "swapExactIn",
              args: [ethIn, amountIn, minOut, account().address],
              gas: 200000n, // fixed so a losing trade is still sent and reverts on-chain, not in simulation
            });
            const rc = await pub[k].waitForTransactionReceipt({ hash, pollingInterval: 150 });
            return { tx: hash, status: rc.status, block: Number(rc.blockNumber), index: rc.transactionIndex, sentAt: tS - tStart, landedSeen: now() - tStart };
          } catch (e) {
            return { error: String(e.shortMessage || e.message).slice(0, 160), sentAt: tS - tStart };
          }
        };
        const [buy, sell] = await Promise.all([
          send(q.cheap, false, q.usdIn, (q.dx * (BPS - SLIP_BPS)) / BPS),
          send(q.exp, true, q.dx, (q.usdOut * (BPS - SLIP_BPS)) / BPS),
        ]);
        result.legs = { [q.cheap]: buy, [q.exp]: sell };
        return;
      }
      const wait = intervalMs - (now() - tPoll);
      if (wait > 0) await sleep(wait);
    }
  })();
  return { result, done, stop: () => (stop = true) };
}

async function legPosition(k, tx) {
  const rc = await pub[k].getTransactionReceipt({ hash: tx });
  return { block: Number(rc.blockNumber), index: rc.transactionIndex };
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  console.log("Preparing bot inventory (mint + approve, one time)...");
  await prepareBotInventory();

  const races = [];
  let n = 0;
  for (const interval of INTERVALS) {
    for (let j = 0; j < PER; j++) {
      n++;
      await waitForCooldown(2);
      const p = await prices();
      const where = n % 2 ? "base" : "uni";
      const sellEth = j % 2 === 0;
      const amount = sellEth ? parseEther("6") : parseEther(String(Math.round(6 * (p.base + p.uni) / 2)));
      process.stdout.write(`race ${n}: bot every ${interval} ms, gap on ${where} (${sellEth ? "sell" : "buy"}) ... `);

      const tStart = now();
      const bot = startBot(interval, tStart);
      const snap = await openGapAndTrace({ where, sellEth, amount, timeoutMs: 40_000 });
      bot.stop();
      await Promise.race([bot.done, sleep(15_000)]);

      const race = { n, interval, where, sellEth, snapback: snap, bot: bot.result, winners: {} };
      for (const k of ["base", "uni"]) {
        const s = snap.legs?.[k];
        const b = bot.result.legs?.[k];
        const sOk = s?.result === "executed";
        const bOk = b?.status === "success";
        if (sOk && bOk) {
          const sp = await legPosition(k, s.tx);
          race.winners[k] = sp.block < b.block || (sp.block === b.block && sp.index < b.index) ? "snapback" : "bot";
        } else race.winners[k] = sOk ? "snapback" : bOk ? "bot" : "none";
      }
      races.push(race);
      console.log(`winners base=${race.winners.base} uni=${race.winners.uni}; bot saw gap at ${fmt((bot.result.detected ?? NaN) / 1000)}s after start`);
      writeFileSync(join(OUT, "race.json"), JSON.stringify(races, (k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
    }
  }

  const tally = {};
  for (const r of races) {
    const t = (tally[r.interval] ??= { races: 0, snapback: 0, bot: 0, none: 0 });
    t.races++;
    for (const k of ["base", "uni"]) t[r.winners[k]]++;
  }
  const md = [
    "# Snapback vs a polling bot",
    "",
    `Generated ${new Date().toISOString()}. Each race opens one price gap; Snapback (Reactive) and a polling bot both try to close it. Each race has two legs (Base and Unichain), and each leg is won by whichever trade lands first on that chain.`,
    "",
    "| Bot polling interval | Races | Legs won by Snapback | Legs won by bot | Neither |",
    "|---|---|---|---|---|",
    ...Object.entries(tally).map(([i, t]) => `| ${i} ms | ${t.races} | ${t.snapback} | ${t.bot} | ${t.none} |`),
    "",
    "**Fairness notes.** The bot runs on an ordinary laptop over public RPC endpoints, where each read and each transaction round trip adds noticeable delay. A bot on a dedicated server next to an RPC node would be faster. Snapback needs no server at all: detection, decision and both trades run on-chain through Reactive.",
    "",
    "| Race | Bot interval | Gap opened | Bot saw gap (s) | Base winner | Unichain winner |",
    "|---|---|---|---|---|---|",
    ...races.map((r) => `| ${r.n} | ${r.interval} ms | ${r.where} | ${fmt((r.bot.detected ?? NaN) / 1000)} | ${r.winners.base} | ${r.winners.uni} |`),
    "",
  ].join("\n");
  writeFileSync(join(OUT, "RACE.md"), md);
  console.log(`\n${md}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
