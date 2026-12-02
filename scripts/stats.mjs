// Runs N live Snapback arbitrages and reports latency statistics.
//   node stats.mjs --runs 50
// Writes results/stats.json (every run) and results/STATS.md (summary + per-run table).
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openGapAndTrace, waitForCooldown, prices, parseEther, fmt, addr } from "./lib.mjs";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "results");
const arg = (name, dflt) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : dflt;
};
const RUNS = Number(arg("runs", 50));
const TAG = arg("tag", "stats");

// Balanced schedule: alternate the chain where the gap opens and the direction,
// so inventory flows both ways and pool prices stay near the start.
function plan(i, price) {
  const where = i % 2 === 0 ? "base" : "uni";
  const sellEth = Math.floor(i / 2) % 2 === 0;
  const eth = 3 + ((i * 7) % 6); // 3..8 sETH-sized pushes: roughly 6% to 17% gaps
  const amount = sellEth ? parseEther(String(eth)) : parseEther(String(Math.round(eth * price)));
  return { where, sellEth, amount, label: `${where} ${sellEth ? "sell" : "buy"} ~${eth} sETH` };
}

function pct(arr, p) {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1);
  return s[Math.max(0, idx)];
}
function summary(vals) {
  const v = vals.filter((x) => typeof x === "number" && Number.isFinite(x));
  return { n: v.length, median: pct(v, 50), p95: pct(v, 95), max: v.length ? Math.max(...v) : null, min: v.length ? Math.min(...v) : null };
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const runs = [];
  console.log(`Snapback stats: ${RUNS} runs. Brain ${addr.BRAIN}`);

  for (let i = 0; i < RUNS; i++) {
    await waitForCooldown(2);
    const p = await prices();
    const step = plan(i, (p.base + p.uni) / 2);
    process.stdout.write(`#${i + 1} ${step.label} (base ${fmt(p.base)} / uni ${fmt(p.uni)}) ... `);
    let rec;
    try {
      rec = await openGapAndTrace(step);
    } catch (e) {
      rec = { outcome: "error", error: String(e.shortMessage || e.message || e) };
    }
    rec.i = i + 1;
    runs.push(rec);
    console.log(
      rec.outcome === "closed"
        ? `closed: detect +${rec.chainTs.detected}s, loop +${rec.chainTs.loop}s (watcher ${fmt(rec.wall.loop / 1000)}s), gap ${fmt(rec.gapBps / 100)}%`
        : `${rec.outcome}${rec.error ? ` ${rec.error}` : ""}`,
    );
    writeFileSync(join(OUT, `${TAG}.json`), JSON.stringify(runs, null, 2));
  }

  const ok = runs.filter((r) => r.outcome === "closed");
  const other = (r) => (r.where === "base" ? "uni" : "base");
  const s = {
    sameBase: summary(ok.filter((r) => r.where === "base").map((r) => r.legs.base.sameChainSeconds)),
    sameUni: summary(ok.filter((r) => r.where === "uni").map((r) => r.legs.uni.sameChainSeconds)),
    cross: summary(ok.map((r) => r.legs[other(r)].chainTs)),
    loopChain: summary(ok.map((r) => r.chainTs.loop)),
    loopWall: summary(ok.map((r) => r.wall.loop / 1000)),
    profit: summary(ok.map((r) => r.realisedProfitUsd)),
  };
  const outcomes = runs.reduce((m, r) => ((m[r.outcome] = (m[r.outcome] || 0) + 1), m), {});

  const row = (name, x, unit = "s", d = 2) =>
    `| ${name} | ${x.n} | ${fmt(x.median, d)}${unit} | ${fmt(x.p95, d)}${unit} | ${fmt(x.max, d)}${unit} |`;
  const md = [
    `# Snapback latency stats (${TAG})`,
    "",
    `Generated ${new Date().toISOString()} from ${runs.length} live runs on Base Sepolia, Reactive Lasna and Unichain Sepolia.`,
    "",
    `Outcomes: ${Object.entries(outcomes).map(([k, v]) => `${k} ${v}`).join(", ")}`,
    "",
    "| Measure | Runs | Median | p95 | Worst |",
    "|---|---|---|---|---|",
    row("Gap on Base → Base leg lands (Base blocks × 0.2 s)", s.sameBase),
    row("Gap on Unichain → Unichain leg lands (Unichain blocks × 1 s)", s.sameUni),
    row("Gap → leg on the other chain (block timestamps, 1 s resolution)", s.cross),
    row("Gap → both legs landed (block timestamps, 1 s resolution)", s.loopChain),
    row("Gap tx sent → both legs seen by watcher (includes watcher RPC lag)", s.loopWall),
    row("Realised profit per run (sUSD)", s.profit, "", 1),
    "",
    "**How to read this.** The most precise rows count blocks on the chain where the gap opened (Base makes a block every 0.2 s, Unichain every 1 s, both measured over 3,000 blocks), so they time the full trip out to Reactive Lasna and back. Rows using block timestamps compare two different chains' clocks, which only have 1-second resolution. The watcher row is wall-clock time on the machine running this script, so it includes that machine's RPC round trips and overstates latency. Lasna block timestamps are left out of the table because CometBFT stamps each block with the previous block's commit time; they are kept in the raw JSON.",
    "",
    "## Every run",
    "",
    "| # | Gap opened | Gap | Same-chain leg (s) | Other-chain leg (s) | Both legs (s) | Watcher (s) | Profit sUSD | Outcome |",
    "|---|---|---|---|---|---|---|---|---|",
    ...runs.map((r) => {
      const same = r.legs?.[r.where];
      const oth = r.where ? r.legs?.[other(r)] : undefined;
      return `| ${r.i} | ${r.where ?? ""} ${r.sellEth === undefined ? "" : r.sellEth ? "sell" : "buy"} | ${r.gapBps ? fmt(r.gapBps / 100) + "%" : ""} | ${same?.sameChainSeconds ?? ""} | ${oth?.chainTs ?? ""} | ${r.chainTs?.loop ?? ""} | ${r.wall?.loop ? fmt(r.wall.loop / 1000) : ""} | ${r.realisedProfitUsd ? fmt(r.realisedProfitUsd, 1) : ""} | ${r.outcome} |`;
    }),
    "",
  ].join("\n");
  writeFileSync(join(OUT, `${TAG.toUpperCase()}.md`), md);
  console.log(`\n${md.split("## Every run")[0]}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
