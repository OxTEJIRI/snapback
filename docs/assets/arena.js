// Try-it page: live shops, a no-wallet demo, wallet-driven price shake-ups, and a live trace of every fix.
import { createWalletClient, custom, parseEther } from "https://cdn.jsdelivr.net/npm/viem@2.21.55/+esm";
import { ADDR, BRAIN, CHAINS, addrUrl, txUrl } from "./config.js";
import { ABI, blockTs, blocks, brainState, findLeg, fmtBlock, fmtPrice, gapEvents, market, pub, viemChain } from "./chain.js";

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => performance.now();

const sel = { chain: "base", dir: "down", size: 7 };
let mk = null; // what the stage shows
let scale = null; // price range mapped onto the rails
let tracing = false; // a fix (real or demo) is on screen
let demoing = false; // the stage shows the demo, not live prices
let lastRunSeen = null;
let account = null;
let clockTimer = null;

$("brainLink").href = addrUrl("lasna", ADDR.brain);

// ---------------------------------------------------------------- small helpers
function guide(html) { $("guide").innerHTML = html; }
// On phones the buttons sit above the stage, so bring the stage into view when something starts.
function watchStage() { if (window.innerWidth <= 640) $("stage").scrollIntoView({ behavior: "smooth", block: "start" }); }
function notice(text, kind = "", html = false) {
  const n = $("notice");
  if (!text) { n.hidden = true; return; }
  n.hidden = false;
  n.className = `notice ${kind}`;
  if (html) n.innerHTML = text; else n.textContent = text;
}
function refreshButtons() {
  $("goBtn").disabled = !account || tracing;
  $("demoBtn").disabled = tracing;
  $("es1").classList.toggle("done", !!account);
}

// ---------------------------------------------------------------- tabs and choices
const tabs = [["tabDemo", "panelDemo"], ["tabReal", "panelReal"]];
tabs.forEach(([t, p]) => $(t).addEventListener("click", () => {
  tabs.forEach(([t2, p2]) => { $(t2).setAttribute("aria-selected", String(t2 === t)); $(p2).hidden = p2 !== p; });
  if (!tracing) guide(t === "tabReal"
    ? "<strong>Three quick steps:</strong> connect your wallet, pick a shop, then shake it up. I'll do the rest."
    : "<strong>Hi, I'm Snappy!</strong> Press the big green button and watch me fix a price difference between two shops.");
}));

document.querySelectorAll(".choices").forEach((group) => {
  group.addEventListener("click", (e) => {
    const b = e.target.closest(".choice");
    if (!b) return;
    group.querySelectorAll(".choice").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    sel[group.dataset.group] = group.dataset.group === "size" ? Number(b.dataset.value) : b.dataset.value;
  });
});

// ---------------------------------------------------------------- stage drawing
function computeScale(m) {
  const c = (m.base.price + m.uni.price) / 2;
  const half = Math.max(c * 0.12, Math.abs(m.base.price - m.uni.price) * 0.9);
  return { lo: c - half, hi: c + half };
}
// On phones the brain badge sits lower, so keep the shops below it.
const TOP = () => (window.innerWidth <= 640 ? 40 : 24);
const yFor = (p) => Math.max(TOP(), Math.min(86, 86 - ((p - scale.lo) / (scale.hi - scale.lo)) * (86 - TOP())));

function draw(m) {
  if (!m) return;
  if (!scale || !tracing) scale = computeScale(m);
  const yb = yFor(m.base.price), yu = yFor(m.uni.price);
  const tense = m.gapPct >= BRAIN.thresholdBps / 100;
  const mid = (yb + yu) / 2 + (tense ? -2 : 5);
  const d = `M 20 ${yb} Q 50 ${mid} 80 ${yu}`;
  $("bandOuter").setAttribute("d", d);
  $("bandInner").setAttribute("d", d);
  $("bandOuter").setAttribute("stroke-width", tense ? "14" : "10");
  $("bandInner").setAttribute("stroke-width", tense ? "8" : "5");
  $("puckBase").style.top = `calc(${yb}% - 32px)`;
  $("puckUni").style.top = `calc(${yu}% - 32px)`;
  $("face").style.top = `calc(${(yb + yu) / 2 + (tense ? -1 : 2.5)}% - 22px)`;
  $("priceBase").textContent = fmtPrice(m.base.price);
  $("priceUni").textContent = fmtPrice(m.uni.price);
  $("tagBase").textContent = m.base.price < m.uni.price ? "cheaper" : "pricier";
  $("tagUni").textContent = m.uni.price > m.base.price ? "pricier" : "cheaper";
  $("gapVal").textContent = `${m.gapPct.toFixed(2)}%`;
  $("gapBox").classList.toggle("hot", tense && tracing);
  if (!tracing) $("caption").textContent = tense
    ? "The two prices don't match. Snapback fixes it at the next price update."
    : "Both shops agree on the price. Press a button to shake things up!";
}

function spark(id, fromK, toK) {
  const pos = (k) => k === "brain" ? { x: 50, y: window.innerWidth <= 640 ? 24 : 12 } : { x: k === "base" ? 20 : 80, y: yFor(k === "base" ? mk.base.price : mk.uni.price) };
  const el = $(id), a = pos(fromK), b = pos(toK);
  el.style.transition = "none";
  el.style.left = `${a.x}%`; el.style.top = `${a.y}%`; el.style.opacity = "1";
  requestAnimationFrame(() => requestAnimationFrame(() => {
    el.style.transition = "";
    el.style.left = `${b.x}%`; el.style.top = `${b.y}%`;
    setTimeout(() => (el.style.opacity = "0"), 650);
  }));
}

// ---------------------------------------------------------------- live polling
let tick = 0;
async function poll() {
  try {
    if (!demoing) {
      const m = await market();
      if (!demoing) { mk = m; draw(mk); }
    }
    if (tick % 2 === 0) {
      const [bl, br] = await Promise.all([blocks(), brainState()]);
      $("blkBase").textContent = `#${fmtBlock(bl.base)}`;
      $("blkUni").textContent = `#${fmtBlock(bl.uni)}`;
      $("blkLasna").textContent = `#${fmtBlock(bl.lasna)}`;
      $("runCount").textContent = br.runId;
      const left = Math.max(0, Math.floor(br.funds / BRAIN.costPerRun));
      $("fuel").textContent = left > 0 ? `enough for about ${left} more fixes` : "empty, waiting for a top-up";
      if (br.funds < BRAIN.costPerRun) notice("Snapback's brain is out of fuel right now, so it can't fix prices. It works again once it's topped up. The demo still works.", "warn");
      if (lastRunSeen === null) lastRunSeen = br.runId;
      else if (br.runId > lastRunSeen && !tracing) {
        const prev = lastRunSeen;
        lastRunSeen = br.runId;
        watchExternal(prev, bl);
      }
    }
  } catch (e) {
    if (!tracing) $("caption").textContent = "Reconnecting to the networks…";
  }
  tick++;
  setTimeout(poll, tracing ? 900 : 1600);
}

// ---------------------------------------------------------------- the four steps
function resetSteps() {
  for (let i = 1; i <= 4; i++) {
    $(`st${i}`).className = "step";
    $(`t${i}`).textContent = "—";
    $(`l${i}`).hidden = true;
  }
  $("win").hidden = true;
  $("clockBox").classList.remove("win");
  $("clockLbl").textContent = "Timer";
  $("clock").textContent = "0.00";
  $("progress").style.width = "0%";
}
function setStep(i, state, time, link) {
  $(`st${i}`).className = `step ${state}`;
  if (time !== undefined) $(`t${i}`).textContent = time;
  if (link) { $(`l${i}`).href = link; $(`l${i}`).hidden = false; }
  const done = [1, 2, 3, 4].filter((n) => $(`st${n}`).classList.contains("done")).length;
  $("progress").style.width = `${done * 25}%`;
}
function startClock(t0) {
  clearInterval(clockTimer);
  clockTimer = setInterval(() => ($("clock").textContent = ((now() - t0) / 1000).toFixed(2)), 50);
}
function stopClock() { clearInterval(clockTimer); }
const secs = (s) => (s <= 0 ? "same sec" : `${Number(s).toFixed(1)}s`);
const coins = (wei) => (Number(wei) / 1e18).toFixed(3);
const dollars = (wei) => (Number(wei) / 1e18).toLocaleString("en-US", { maximumFractionDigits: 1 });

/** Follow one real fix to the end. ctx: { where?, gapBlock?, gapTs?, prevRun, from: {base, uni, lasna}, own } */
async function trace(ctx) {
  tracing = true;
  refreshButtons();
  const deadline = now() + 45_000;
  let ev = null;
  const legs = {};
  while (now() < deadline) {
    try {
      if (!ev) {
        const evs = await gapEvents(ctx.from.lasna);
        ev = evs.find((x) => Number(x.args.runId) > ctx.prevRun) || null;
        if (ev) {
          const gapTs = ctx.gapTs ?? Number(ev.args.gapAt);
          ctx.gapTs = gapTs;
          ctx.cheap = Number(ev.args.cheapVenue) === 0 ? "base" : "uni";
          ctx.dear = ctx.cheap === "base" ? "uni" : "base";
          const lt = await blockTs("lasna", ev.blockNumber);
          const pct = (Number(ev.args.gapBps) / 100).toFixed(2);
          setStep(2, "done", secs(lt - gapTs), txUrl("lasna", ev.transactionHash));
          $("d2").textContent = `It saw the prices ${pct}% apart and decided to move ${coins(ev.args.ethAmount)} coins.`;
          $("c3").textContent = CHAINS[ctx.cheap].name;
          $("c4").textContent = CHAINS[ctx.dear].name;
          setStep(3, "active"); setStep(4, "active");
          $("brain").classList.add("firing");
          $("cpSub").textContent = `Fix #${ev.args.runId} · happening now`;
          $("caption").textContent = "Snapback is on it…";
          guide(`<strong>Spotted it!</strong> The prices are ${pct}% apart. Buying in the cheaper shop and selling in the pricier one…`);
          if (ctx.where) spark("sparkA", ctx.where, "brain");
          setTimeout(() => { spark("sparkA", "brain", ctx.cheap); spark("sparkB", "brain", ctx.dear); }, 500);
        }
      }
      if (ev) {
        for (const k of ["base", "uni"]) {
          if (legs[k]) continue;
          const l = await findLeg(k, ev.args.runId, ctx.from[k]);
          if (!l) continue;
          legs[k] = l;
          const ts = await blockTs(k, l.blockNumber);
          const s = k === ctx.where && ctx.gapBlock ? (Number(l.blockNumber) - ctx.gapBlock) * CHAINS[k].blockTime : ts - ctx.gapTs;
          l.seconds = s;
          const step = k === ctx.cheap ? 3 : 4;
          const ok = l.eventName === "LegExecuted";
          setStep(step, ok ? "done" : "active", ok ? secs(s) : "skipped", txUrl(k, l.transactionHash));
          if (!ok) $(`d${step}`).textContent = "Skipped: the price had already moved, so it didn't trade at a loss.";
          else $(`d${step}`).textContent = step === 3
            ? `Bought ${coins(l.args.amountOut)} coins in the ${CHAINS[k].short} shop.`
            : `Sold ${coins(l.args.amountIn)} coins in the ${CHAINS[k].short} shop.`;
        }
        if (legs.base && legs.uni) break;
      }
    } catch (e) {
      /* brief network errors: keep polling */
    }
    await sleep(700);
  }
  stopClock();
  $("brain").classList.remove("firing");
  if (ev && legs.base && legs.uni) {
    const buy = legs[ctx.cheap], sell = legs[ctx.dear];
    const both = buy.eventName === "LegExecuted" && sell.eventName === "LegExecuted";
    const loop = Math.max(legs.base.seconds, legs.uni.seconds);
    const profit = (Number(sell.args.amountOut) - Number(buy.args.amountIn)) / 1e18;
    $("win").hidden = false;
    $("winTitle").textContent = both ? `Fixed in ${loop.toFixed(1)} seconds!` : "Partly fixed";
    $("winText").textContent = both
      ? `The prices are back together, and Snapback earned ${profit.toFixed(1)} test dollars. Tap "see proof" on any step to check it on the blockchain.`
      : "One trade was skipped because the price moved first. Snapback never trades at a loss.";
    $("clockBox").classList.add("win");
    if (ctx.own) {
      $("clockLbl").textContent = "Your screen";
    } else {
      // We only noticed this fix partway through, so show the on-chain time instead of a late timer.
      $("clockLbl").textContent = "On-chain";
      $("clock").textContent = loop.toFixed(2);
    }
    $("cpSub").textContent = `Fix #${ev.args.runId} · done`;
    $("caption").textContent = "Back together. Snappy is happy!";
    guide(both ? `<strong>Done in ${loop.toFixed(1)} seconds!</strong> Both shops agree again. Want another go?` : "<strong>Close one!</strong> The price moved before I could finish, so I played it safe.");
    lastRunSeen = Math.max(lastRunSeen ?? 0, Number(ev.args.runId));
  } else if (!ev) {
    $("cpSub").textContent = "No fix this time";
    $("caption").textContent = "Snapback didn't step in this time.";
    guide("<strong>Hmm, I didn't step in.</strong> The difference may have been too small (under 0.8%), or I was still resting after the last fix. Try again in a few seconds with a bigger trade.");
  } else {
    $("cpSub").textContent = `Fix #${ev.args.runId} · still landing, check the proof links`;
  }
  tracing = false;
  refreshButtons();
}

async function watchExternal(prevRun, bl) {
  resetSteps();
  setStep(1, "done", "0.0s");
  $("d1").textContent = "Someone else just made a big trade.";
  $("c1").textContent = "Spotted live";
  $("clockLbl").textContent = "Watching";
  guide("<strong>Ooh, someone else just shook a shop!</strong> Watch me fix it live.");
  startClock(now());
  await trace({ prevRun, from: { base: bl.base - 150n, uni: bl.uni - 40n, lasna: bl.lasna - 40n }, own: false });
}

// ---------------------------------------------------------------- extra animation
const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const stageEl = $("stage");
const pctPos = (k) => k === "brain" ? { x: 50, y: window.innerWidth <= 640 ? 24 : 12 } : { x: k === "base" ? 20 : 80, y: yFor(k === "base" ? mk.base.price : mk.uni.price) };
const px = (k) => { const p = pctPos(k); return { x: (p.x / 100) * stageEl.clientWidth, y: (p.y / 100) * stageEl.clientHeight }; };

/** A little burst of coins flying between two spots on the stage. */
function coinsFly(fromK, toK, n = 6) {
  if (calm || !mk) return;
  const a = px(fromK), b = px(toK);
  for (let i = 0; i < n; i++) {
    const c = document.createElement("i");
    c.className = "coin";
    stageEl.appendChild(c);
    const lift = 40 + Math.random() * 70, jx = (Math.random() - 0.5) * 50;
    const anim = c.animate([
      { transform: `translate(${a.x}px, ${a.y}px) scale(.4)`, opacity: 0 },
      { transform: `translate(${(a.x + b.x) / 2 + jx}px, ${(a.y + b.y) / 2 - lift}px) scale(1.1) rotate(180deg)`, opacity: 1, offset: 0.5 },
      { transform: `translate(${b.x}px, ${b.y}px) scale(.5) rotate(360deg)`, opacity: 0 },
    ], { duration: 650 + Math.random() * 300, delay: i * 70, easing: "ease-in-out", fill: "both" });
    anim.onfinish = () => c.remove();
  }
}
/** The shop wobbles and a ring spreads out from it. */
function bump(k) {
  const el = $(k === "base" ? "puckBase" : "puckUni");
  el.classList.remove("shake"); void el.offsetWidth; el.classList.add("shake");
  setTimeout(() => el.classList.remove("shake"), 650);
  if (calm || !mk) return;
  const p = px(k);
  const r = document.createElement("i");
  r.className = "ring";
  r.style.left = `${p.x}px`; r.style.top = `${p.y + 8}px`;
  stageEl.appendChild(r);
  r.addEventListener("animationend", () => r.remove());
}
function confetti() {
  if (calm) return;
  const colors = ["#B8F236", "#FFD23F", "#3B6BFF", "#FF5FA2", "#FFF4DE"];
  for (let i = 0; i < 34; i++) {
    const c = document.createElement("i");
    c.className = "confetti";
    c.style.background = colors[i % colors.length];
    stageEl.appendChild(c);
    const x = Math.random() * stageEl.clientWidth, drift = (Math.random() - 0.5) * 140;
    c.animate([
      { transform: `translate(${x}px, -20px) rotate(0deg)`, opacity: 1 },
      { transform: `translate(${x + drift}px, ${stageEl.clientHeight + 20}px) rotate(${360 + Math.random() * 540}deg)`, opacity: 1 },
    ], { duration: 1500 + Math.random() * 1300, delay: Math.random() * 350, easing: "cubic-bezier(.3,.6,.6,1)", fill: "both" }).onfinish = () => c.remove();
  }
}
/** Count a price label up or down instead of jumping. */
const shown = { b: null, u: null };
function tweenPrice(key, el, to) {
  const from = shown[key] ?? to;
  shown[key] = to;
  if (calm || Math.abs(from - to) < 1) { el.textContent = Math.round(to).toLocaleString("en-US"); return; }
  const t0 = now();
  const step = () => {
    const t = Math.min(1, (now() - t0) / 600), e = 1 - Math.pow(1 - t, 3);
    el.textContent = Math.round(from + (to - from) * e).toLocaleString("en-US");
    if (t < 1 && shown[key] === to) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function mood(m) { const f = $("face"); f.classList.remove("shocked", "cheer"); if (m) f.classList.add(m); }

// Snappy's eyes: follow the pointer, and roll lazily around when nobody is moving one.
(function eyes() {
  const pupils = [...document.querySelectorAll("#face i")];
  let target = null, lastMove = 0;
  window.addEventListener("pointermove", (e) => { target = { x: e.clientX, y: e.clientY }; lastMove = now(); }, { passive: true });
  function frame() {
    const box = $("face").getBoundingClientRect();
    const cx = box.left + box.width / 2, cy = box.top + box.height / 2;
    let dx, dy;
    if (target && now() - lastMove < 2500) {
      dx = target.x - cx; dy = target.y - cy;
      const n = Math.hypot(dx, dy) || 1, r = Math.min(5, n / 14);
      dx = (dx / n) * r; dy = (dy / n) * r;
    } else {
      const t = now() / 1000;
      dx = Math.cos(t * 2.2) * 4.5; dy = Math.sin(t * 2.2) * 4.5; // rolling
    }
    pupils.forEach((p) => (p.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`));
    if (!calm) requestAnimationFrame(frame);
  }
  if (!calm) requestAnimationFrame(frame);
})();

// ---------------------------------------------------------------- demo (no wallet): replays a random real fix
const SHOP = { base: "Base", uni: "Unichain" };
const REF = 2700; // shops start together at this price; the gap, timings and profit come from the real run
let runsCache = null, lastKey = null, lastId = null;
async function loadRuns() {
  if (runsCache) return runsCache;
  try { runsCache = (await (await fetch("data/stats.json")).json()).filter((r) => r.outcome === "closed"); } catch { runsCache = []; }
  return runsCache;
}
async function pickScenario() {
  const runs = await loadRuns();
  if (!runs.length) return null;
  const key = (r) => `${r.where}-${r.sellEth}`;
  let pool = runs.filter((r) => r.runId !== lastId && key(r) !== lastKey);
  if (!pool.length) pool = runs.filter((r) => r.runId !== lastId);
  const r = pool[Math.floor(Math.random() * pool.length)];
  lastId = r.runId; lastKey = key(r);
  return r;
}
/** Turn one real run (where, direction, gap, timings, profit) into the four stage states and the story. */
function build(r) {
  const W = r.where, O = W === "base" ? "uni" : "base", sell = r.sellEth, g = r.gapBps / 10000;
  const cheapK = sell ? W : O, dearK = sell ? O : W;
  const c = sell ? REF / (1 + g) : REF, p = sell ? REF : REF * (1 + g);
  const mid = Math.sqrt(c * p), tail = Math.pow(p / c, 0.05); // the brain trades 90% of the ideal size, so a sliver of gap is left
  const cF = mid / tail, pF = mid * tail;
  const P = (cheap, dear) => ({ [cheapK === "base" ? "b" : "u"]: cheap, [dearK === "base" ? "b" : "u"]: dear });
  const S = [P(REF, REF), P(c, p), sell ? P(cF, p) : P(c, pF), P(cF, pF)];
  const T1 = r.legs[W].sameChainSeconds, T2 = Math.max(T1, r.chainTs.loop);
  const amount = Number(r.amount) / 1e18;
  const gapTxt = (g * 100).toFixed(2);
  const size = g >= 0.12 ? "big" : g >= 0.09 ? "solid" : g >= 0.07 ? "medium" : "small";
  const title = sell
    ? { big: "The big dump", solid: "A solid sell-off", medium: "A medium sale", small: "A little sell-off" }[size]
    : { big: "The shopping spree", solid: "A solid buy-up", medium: "A medium buy", small: "A little top-up" }[size];
  return {
    r, W, O, sell, cheapK, dearK, S, T1, T2, gapTxt,
    title: `${title} on ${SHOP[W]}`,
    moved: (r.ethAmount).toFixed(3),
    event: sell
      ? `Someone sold ${amount.toLocaleString("en-US", { maximumFractionDigits: 1 })} coins in the ${SHOP[W]} shop, so its price dropped.`
      : `Someone spent ${Math.round(amount).toLocaleString("en-US")} test dollars buying coins in the ${SHOP[W]} shop, so its price shot up.`,
    firstStep: sell ? 3 : 4, // the fix on the chain where the gap opened lands first
  };
}

async function demo() {
  if (tracing) return;
  tracing = true; demoing = true;
  refreshButtons();
  const r = await pickScenario();
  if (!r) { tracing = false; demoing = false; refreshButtons(); notice("Couldn't load the demo data. Try again in a moment.", "warn"); return; }
  const sc = build(r);
  watchStage();
  resetSteps();
  $("demoStory").hidden = false;
  $("demoStory").innerHTML = `<strong>${sc.title}</strong> · the ${SHOP[sc.W]} shop price ${sc.sell ? "drops" : "jumps"} by ${sc.gapTxt}%`;
  $("cpSub").textContent = `Demo · a replay of real fix #${r.runId} from our test runs`;
  const show = (p) => {
    const b = p.b ?? mk?.base.price, u = p.u ?? mk?.uni.price;
    const lo = Math.min(b, u), hi = Math.max(b, u);
    mk = { base: { price: b }, uni: { price: u }, gapPct: ((hi - lo) / lo) * 100 };
    draw(mk);
    tweenPrice("b", $("priceBase"), b); tweenPrice("u", $("priceUni"), u);
    $("gapVal").textContent = `${mk.gapPct.toFixed(2)}%`;
  };
  shown.b = shown.u = null;
  mood(null);
  scale = computeScale({ base: { price: sc.S[1].b }, uni: { price: sc.S[1].u } });
  show(sc.S[0]);
  $("caption").textContent = `Watch the ${SHOP[sc.W]} shop…`;
  guide(`<strong>Watch the ${sc.W === "base" ? "blue Base" : "pink Unichain"} shop.</strong> ${sc.sell ? "Someone is about to sell a lot of coins there…" : "Someone is about to buy a lot of coins there…"}`);
  await sleep(1200);

  const t0 = now();
  startClock(t0);
  show(sc.S[1]);
  bump(sc.W); mood("shocked");
  setStep(1, "done", "0.0s");
  $("c1").textContent = CHAINS[sc.W].name;
  $("d1").textContent = sc.event;
  $("caption").textContent = sc.sell ? `Whoa, ${SHOP[sc.W]} just got a lot cheaper!` : `Whoa, ${SHOP[sc.W]} just got a lot pricier!`;
  guide(`<strong>Uh-oh!</strong> The same coin now costs <strong>${Math.round(mk.base.price).toLocaleString("en-US")}</strong> in the Base shop and <strong>${Math.round(mk.uni.price).toLocaleString("en-US")}</strong> in the Unichain shop. Watch me fix it!`);
  await sleep(450);

  setStep(2, "done", "same sec");
  $("d2").textContent = `It saw the prices ${sc.gapTxt}% apart and decided to move ${sc.moved} coins.`;
  $("c3").textContent = CHAINS[sc.cheapK].name;
  $("c4").textContent = CHAINS[sc.dearK].name;
  setStep(3, "active"); setStep(4, "active");
  $("brain").classList.add("firing");
  $("caption").textContent = "Snapback is on it…";
  spark("sparkA", sc.W, "brain");
  coinsFly(sc.W, "brain", 4);
  setTimeout(() => {
    spark("sparkA", "brain", sc.cheapK); spark("sparkB", "brain", sc.dearK);
    coinsFly("brain", sc.cheapK, 5); coinsFly("brain", sc.dearK, 5);
  }, 450);
  await sleep(Math.max(0, sc.T1 * 1000 - (now() - t0)));

  const finalText = (k) => k === sc.cheapK
    ? `Bought ${sc.moved} coins in the ${SHOP[sc.cheapK]} shop, so its price went back up.`
    : `Sold ${sc.moved} coins in the ${SHOP[sc.dearK]} shop, so its price came down.`;
  const land = (step, k, t) => { setStep(step, "done", `${t.toFixed(1)}s`); $(`d${step}`).textContent = finalText(k); bump(k); mood(null); };
  const firstK = sc.firstStep === 3 ? sc.cheapK : sc.dearK, secondK = firstK === sc.cheapK ? sc.dearK : sc.cheapK;
  const secondStep = sc.firstStep === 3 ? 4 : 3;
  if (sc.T2 > sc.T1) {
    show(sc.S[2]);
    land(sc.firstStep, firstK, sc.T1);
    $("caption").textContent = `${SHOP[firstK]} is fixed, the other shop is next…`;
    await sleep(Math.max(0, sc.T2 * 1000 - (now() - t0)));
    show(sc.S[3]);
    land(secondStep, secondK, sc.T2);
  } else {
    show(sc.S[3]);
    land(sc.firstStep, firstK, sc.T1); land(secondStep, secondK, sc.T2);
  }
  stopClock();
  $("clock").textContent = sc.T2.toFixed(2);
  $("clockBox").classList.add("win");
  $("clockLbl").textContent = "Fixed in";
  $("brain").classList.remove("firing");
  $("win").hidden = false;
  $("winTitle").textContent = `Fixed in ${sc.T2} seconds!`;
  $("winText").textContent = `The prices are back together, and Snapback earned ${r.realisedProfitUsd.toFixed(1)} test dollars. This was a replay of real fix #${r.runId}.`;
  $("caption").textContent = "Back together. Snappy is happy!";
  mood("cheer"); confetti();
  guide(`<strong>Ta-da! Fixed in ${sc.T2} seconds.</strong> Press <strong>Play it again</strong> for a different one, or open <strong>Do it for real</strong> to make your own.`);
  $("demoBtn").textContent = "Play it again (new one)";
  await sleep(3500);
  mood(null);
  demoing = false; tracing = false;
  refreshButtons();
}

// ---------------------------------------------------------------- wallet
const eth = () => window.ethereum;

async function connect() {
  if (!eth()) {
    notice('No browser wallet found. Install <a href="https://metamask.io/download/" target="_blank" rel="noopener">MetaMask</a>, then reload this page. You can still watch the demo without one.', "warn", true);
    return;
  }
  try {
    const accts = await eth().request({ method: "eth_requestAccounts" });
    setAccount(accts[0]);
  } catch (e) {
    notice(e.code === 4001 ? "You cancelled the connection in your wallet." : `Couldn't connect: ${e.message || e}`, "err");
  }
}
function setAccount(a) {
  account = a || null;
  $("acct").hidden = !account;
  $("acct").textContent = account ? `Connected ${account.slice(0, 6)}…${account.slice(-4)}` : "";
  $("connectBtn").hidden = !!account;
  if (account) notice("");
  refreshButtons();
  window.snapWallet?.show(account);
}
window.addEventListener("snapback:account", (e) => setAccount(e.detail));
// Never touch the wallet on page load (some wallets, like Phantom, pop up when asked).
// Show the address remembered from the last connect; the wallet is only asked on a click.
try { const saved = localStorage.getItem("snapbackWallet"); if (saved) setAccount(saved); } catch {}

async function ensureChain(k) {
  const want = CHAINS[k].hex;
  const cur = await eth().request({ method: "eth_chainId" });
  if (String(cur).toLowerCase() === want) return;
  try {
    await eth().request({ method: "wallet_switchEthereumChain", params: [{ chainId: want }] });
  } catch (e) {
    const code = e.code ?? e?.data?.originalError?.code;
    if (code !== 4902) throw e;
    await eth().request({
      method: "wallet_addEthereumChain",
      params: [{ chainId: want, chainName: CHAINS[k].name, rpcUrls: [CHAINS[k].rpc], nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 }, blockExplorerUrls: [CHAINS[k].explorer] }],
    });
  }
}

async function go() {
  if (tracing || !mk || !account) return;
  const k = sel.chain;
  const sellEth = sel.dir === "down";
  const pool = mk[k];
  // Stay under the GapMaker's 20% cap.
  const amt = sellEth ? Math.min(sel.size, pool.eth * 0.19) : Math.min(sel.size * pool.price, pool.usd * 0.19);
  notice("");
  try {
    if (!eth()) { notice('No browser wallet found. Install <a href="https://metamask.io/download/" target="_blank" rel="noopener">MetaMask</a>, then reload this page.', "warn", true); return; }
    // Re-confirm the account now that the user has clicked (the shown one may be remembered from before).
    const accts = await eth().request({ method: "eth_requestAccounts" });
    setAccount(accts[0]);
    if (!account) return;
    await ensureChain(k);
    const bal = await pub[k].getBalance({ address: account });
    if (bal < 20_000_000_000_000n) {
      notice(`Your wallet needs a little free test ETH on ${CHAINS[k].name} first. <a href="judges.html#gas">Get test ETH</a>.`, "warn", true);
      return;
    }
    const [br, bl] = await Promise.all([brainState(), blocks()]);
    resetSteps();
    tracing = true;
    refreshButtons();
    scale = computeScale({ base: { price: mk.base.price }, uni: { price: mk.uni.price } });
    $("caption").textContent = "Confirm the trade in your wallet…";
    $("cpSub").textContent = "Waiting for your wallet";
    guide("<strong>Check your wallet</strong> and confirm the trade. It only costs a tiny bit of test ETH.");
    $("c1").textContent = CHAINS[k].name;
    const wallet = createWalletClient({ account, chain: viemChain(k), transport: custom(eth()) });
    watchStage();
    const t0 = now();
    const hash = await wallet.writeContract({ address: ADDR[k].gapMaker, abi: ABI.gap, functionName: "open", args: [sellEth, parseEther(amt.toFixed(6))] });
    startClock(t0);
    setStep(1, "active", "…", txUrl(k, hash));
    $("caption").textContent = `Sending your trade to the ${CHAINS[k].short} shop…`;
    guide("<strong>Sent!</strong> Your trade is on its way. Watch the shops…");
    const rc = await pub[k].waitForTransactionReceipt({ hash, pollingInterval: 250 });
    if (rc.status !== "success") throw new Error("Your trade didn't go through on the blockchain.");
    const gapTs = await blockTs(k, rc.blockNumber);
    setStep(1, "done", "0.0s");
    $("d1").textContent = `You ${sellEth ? "sold" : "bought"} ${sellEth ? amt.toFixed(1) + " coins" : "coins worth " + Math.round(amt).toLocaleString("en-US") + " test dollars"} in the ${CHAINS[k].short} shop.`;
    setStep(2, "active");
    $("caption").textContent = `Whoa, ${CHAINS[k].short} just got ${sellEth ? "cheaper" : "pricier"}!`;
    guide(`<strong>You did it!</strong> The ${CHAINS[k].short} shop's price moved. Now watch me fix it…`);
    mk = await market().catch(() => mk);
    draw(mk);
    await trace({ where: k, gapBlock: Number(rc.blockNumber), gapTs, prevRun: br.runId, from: bl, own: true });
  } catch (e) {
    tracing = false;
    refreshButtons();
    stopClock();
    const msg = e.code === 4001 || /rejected|denied/i.test(e.shortMessage || e.message || "") ? "You cancelled in your wallet. No problem, nothing was sent." : `Something went wrong: ${e.shortMessage || e.message || e}`;
    notice(msg, "err");
    $("caption").textContent = "Nothing was sent. Try again whenever you like.";
  }
}

$("demoBtn").addEventListener("click", demo);
$("connectBtn").addEventListener("click", connect);
$("goBtn").addEventListener("click", go);
refreshButtons();
poll();
