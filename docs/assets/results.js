// Results page: everything is computed from data/stats.json and data/race.json (the real runs).
import { txUrl } from "./config.js";

const $ = (id) => document.getElementById(id);
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function dots(el, values, color) {
  const seen = {};
  el.innerHTML = "";
  for (const v of values) {
    const k = v.toFixed(1); seen[k] = (seen[k] || 0) + 1; const n = seen[k] - 1;
    const d = document.createElement("span");
    d.className = "pt";
    d.style.cssText = `left: calc(${(v / 3) * 100}% - 9px); bottom: ${3 + (n % 4) * 13}px; margin-left: ${Math.floor(n / 4) * 20}px; background: ${color}`;
    d.title = `${v} s`;
    el.appendChild(d);
  }
  el.setAttribute("aria-label", `${values.length} runs, from ${Math.min(...values)} to ${Math.max(...values)} seconds`);
}

function runRow(r) {
  const other = r.where === "base" ? "uni" : "base";
  const same = r.legs[r.where].sameChainSeconds;
  const color = r.where === "base" ? "var(--blue)" : "var(--pink)";
  const where = `${r.where === "base" ? "Base" : "Unichain"} · ${r.sellEth ? "sold into" : "bought from"}`;
  return `<div class="run-row">
<span class="id">#${r.runId}</span>
<span class="where"><span class="dot ${r.where}" aria-hidden="true"></span>${esc(where)}</span>
<span class="gap">gap ${(r.gapBps / 100).toFixed(2)}%</span>
<span class="bar-wrap"><span class="bar"><i style="width: ${Math.min(100, (same / 3) * 100)}%; background: ${color}"></i></span><span class="mono" style="font-weight: 700; width: 54px; text-align: right">${same.toFixed(1)} s</span></span>
<span class="profit">+${r.realisedProfitUsd.toFixed(1)}</span>
<span class="links"><a href="${txUrl(r.where, r.gapTx)}" target="_blank" rel="noopener">gap ↗</a><a href="${txUrl("lasna", r.reactTx)}" target="_blank" rel="noopener">brain ↗</a><a href="${txUrl("base", r.legs.base.tx)}" target="_blank" rel="noopener">Base leg ↗</a><a href="${txUrl("uni", r.legs.uni.tx)}" target="_blank" rel="noopener">Unichain leg ↗</a></span>
</div>`;
}

async function main() {
  const [stats, race] = await Promise.all([fetch("data/stats.json").then((r) => r.json()), fetch("data/race.json").then((r) => r.json())]);
  const ok = stats.filter((r) => r.outcome === "closed");
  const baseT = ok.filter((r) => r.where === "base").map((r) => r.legs.base.sameChainSeconds);
  const uniT = ok.filter((r) => r.where === "uni").map((r) => r.legs.uni.sameChainSeconds);
  const loops = ok.map((r) => r.chainTs.loop);
  const profits = ok.map((r) => r.realisedProfitUsd);

  $("sBase").textContent = `${median(baseT).toFixed(1)} s`;
  $("sLoop").textContent = `${median(loops)} s`;
  $("sLoopTxt").textContent = `typical time until both shops are fixed (slowest: ${Math.max(...loops)} s)`;
  $("sClosed").textContent = `${ok.length}/${stats.length}`;
  $("sProfit").textContent = Math.round(median(profits));
  $("sProfitTxt").textContent = `typical profit per run, in test sUSD (best: ${Math.round(Math.max(...profits))})`;

  dots($("plotBase"), baseT, "var(--blue)");
  dots($("plotUni"), uniT, "var(--pink)");

  let snap = 0, bot = 0;
  const intervals = new Set();
  for (const r of race) { intervals.add(r.interval); for (const k of ["base", "uni"]) { if (r.winners[k] === "snapback") snap++; else if (r.winners[k] === "bot") bot++; } }
  $("raceSnap").textContent = snap;
  $("raceBot").textContent = bot;
  $("raceTxt").textContent = `${race.length} races, two trades each. Whoever's trade landed first on a chain won that trade. The bot checked prices every ${[...intervals].map((i) => `${i / 1000} s`).join(" or every ")}.`;

  const rows = [...ok].reverse();
  let filter = "all", showAll = false;
  const render = () => {
    const list = rows.filter((r) => filter === "all" || r.where === filter);
    $("runs").innerHTML = (showAll ? list : list.slice(0, 6)).map(runRow).join("");
    $("showAll").hidden = list.length <= 6;
    $("showAll").textContent = showAll ? "Show fewer" : `Show all ${list.length} runs`;
  };
  render();
  $("showAll").addEventListener("click", () => { showAll = !showAll; render(); });
  document.querySelectorAll("[data-f]").forEach((b) => b.addEventListener("click", () => {
    document.querySelectorAll("[data-f]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    filter = b.dataset.f;
    render();
  }));
}

main().catch(() => ($("runs").innerHTML = '<p class="notice err">Could not load the run data.</p>'));
