// Live arena: live prices, wallet-driven gap opening, and a live trace of every Snapback run.
import { createWalletClient, custom, parseEther } from "https://cdn.jsdelivr.net/npm/viem@2.21.55/+esm";
import { ADDR, BRAIN, CHAINS, addrUrl, txUrl } from "./config.js";
import { ABI, blockTs, blocks, brainState, findLeg, fmtBlock, fmtPrice, gapEvents, market, pub, viemChain } from "./chain.js";

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => performance.now();

const sel = { chain: "base", dir: "down", size: 7 };
let mk = null; // latest market snapshot
let scale = null; // price range mapped onto the rails
let tracing = false;
let lastRunSeen = null;
let account = null;
let clockTimer = null;

$("brainLink").href = addrUrl("lasna", ADDR.brain);

// ---------------------------------------------------------------- controls
document.querySelectorAll(".choices").forEach((group) => {
  group.addEventListener("click", (e) => {
    const b = e.target.closest(".choice");
    if (!b) return;
    group.querySelectorAll(".choice").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    sel[group.dataset.group] = group.dataset.group === "size" ? Number(b.dataset.value) : b.dataset.value;
  });
});

function notice(text, kind = "", html = false) {
  const n = $("notice");
  if (!text) { n.hidden = true; return; }
  n.hidden = false;
  n.className = `notice ${kind}`;
  if (html) n.innerHTML = text; else n.textContent = text;
}

// ---------------------------------------------------------------- stage drawing
function computeScale(m) {
  const c = (m.base.price + m.uni.price) / 2;
  const half = Math.max(c * 0.12, Math.abs(m.base.price - m.uni.price) * 0.9);
  return { lo: c - half, hi: c + half };
}
// On phones the brain badge sits lower, so keep the pucks below it.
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
  if (!tracing) $("caption").textContent = tense ? "There's a gap. Snapback closes it at the next price update." : "Prices are lined up. Stretch the market to test Snapback.";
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
    mk = await market();
    draw(mk);
    if (tick % 2 === 0) {
      const [bl, br] = await Promise.all([blocks(), brainState()]);
      $("blkBase").textContent = `#${fmtBlock(bl.base)}`;
      $("blkUni").textContent = `#${fmtBlock(bl.uni)}`;
      $("blkLasna").textContent = `#${fmtBlock(bl.lasna)}`;
      $("runCount").textContent = br.runId;
      $("fuel").textContent = `${br.funds.toFixed(2)} lREACT · about ${Math.max(0, Math.floor(br.funds / BRAIN.costPerRun))} runs`;
      if (br.funds < BRAIN.costPerRun) notice("Snapback's brain is out of test REACT right now, so it can't react. Runs resume once it is topped up.", "warn");
      if (lastRunSeen === null) lastRunSeen = br.runId;
      else if (br.runId > lastRunSeen && !tracing) {
        const prev = lastRunSeen;
        lastRunSeen = br.runId;
        watchExternal(prev, bl);
      }
    }
  } catch (e) {
    if (!tracing) $("caption").textContent = "Network hiccup, retrying…";
  }
  tick++;
  setTimeout(poll, tracing ? 900 : 1600);
}

// ---------------------------------------------------------------- trace
function resetSteps() {
  for (let i = 1; i <= 4; i++) {
    $(`st${i}`).className = "step";
    $(`t${i}`).textContent = "—";
    $(`l${i}`).hidden = true;
  }
  $("win").hidden = true;
  $("clockBox").classList.remove("win");
  $("clockLbl").textContent = "Stopwatch";
}
function setStep(i, state, time, link) {
  $(`st${i}`).className = `step ${state}`;
  if (time !== undefined) $(`t${i}`).textContent = time;
  if (link) { $(`l${i}`).href = link; $(`l${i}`).hidden = false; }
}
function startClock(t0) {
  clearInterval(clockTimer);
  clockTimer = setInterval(() => ($("clock").textContent = ((now() - t0) / 1000).toFixed(2)), 50);
}
function stopClock() { clearInterval(clockTimer); }
const secs = (s) => (s <= 0 ? "same sec" : `${Number(s).toFixed(1)}s`);

/**
 * Follow one run to the end. ctx: { where?, gapBlock?, gapTs?, prevRun, from: {base, uni, lasna}, own }
 */
async function trace(ctx) {
  tracing = true;
  $("goBtn").disabled = true;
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
          setStep(2, "done", secs(lt - gapTs), txUrl("lasna", ev.transactionHash));
          $("d2").textContent = `It saw a ${(Number(ev.args.gapBps) / 100).toFixed(2)}% gap and ordered two trades of ${(Number(ev.args.ethAmount) / 1e18).toFixed(3)} coins.`;
          $("c3").textContent = CHAINS[ctx.cheap].name;
          $("c4").textContent = CHAINS[ctx.dear].name;
          setStep(3, "active"); setStep(4, "active");
          $("brain").classList.add("firing");
          $("cpSub").textContent = `Run #${ev.args.runId} · happening now`;
          $("caption").textContent = "Snapback is on it…";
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
            ? `Bought ${(Number(l.args.amountOut) / 1e18).toFixed(3)} coins for ${(Number(l.args.amountIn) / 1e18).toFixed(1)} sUSD.`
            : `Sold ${(Number(l.args.amountIn) / 1e18).toFixed(3)} coins for ${(Number(l.args.amountOut) / 1e18).toFixed(1)} sUSD.`;
        }
        if (legs.base && legs.uni) break;
      }
    } catch (e) {
      /* transient RPC errors: keep polling */
    }
    await sleep(700);
  }
  stopClock();
  $("brain").classList.remove("firing");
  if (ev && legs.base && legs.uni) {
    const buy = legs[ctx.cheap], sell = legs[ctx.dear];
    const both = buy.eventName === "LegExecuted" && sell.eventName === "LegExecuted";
    const loop = Math.max(legs.base.seconds, legs.uni.seconds);
    $("win").hidden = false;
    $("winTitle").textContent = both ? `Snapped back in ${loop.toFixed(1)} seconds!` : "Partly closed";
    $("winText").textContent = both
      ? `Bought ${(Number(buy.args.amountOut) / 1e18).toFixed(3)} coins on ${CHAINS[ctx.cheap].short}, sold on ${CHAINS[ctx.dear].short} · profit ${((Number(sell.args.amountOut) - Number(buy.args.amountIn)) / 1e18).toFixed(1)} sUSD`
      : "One leg was skipped because the price moved first. Snapback never trades at a loss.";
    $("clockBox").classList.add("win");
    if (ctx.own) {
      $("clockLbl").textContent = "Your screen";
    } else {
      // We only noticed this run partway through, so show the on-chain time instead of our late stopwatch.
      $("clockLbl").textContent = "On-chain";
      $("clock").textContent = loop.toFixed(2);
    }
    $("cpSub").textContent = `Run #${ev.args.runId} · done`;
    $("caption").textContent = "Back together. Snappy is happy.";
    lastRunSeen = Math.max(lastRunSeen ?? 0, Number(ev.args.runId));
  } else if (!ev) {
    $("cpSub").textContent = "No run this time";
    $("caption").textContent = "Snapback didn't fire. The gap may have been under 0.8%, or it was still cooling down from the last run.";
  } else {
    $("cpSub").textContent = `Run #${ev.args.runId} · still landing, check the links`;
  }
  tracing = false;
  $("goBtn").disabled = false;
}

async function watchExternal(prevRun, bl) {
  resetSteps();
  setStep(1, "done", "0.0s");
  $("d1").textContent = "Someone opened a gap.";
  $("c1").textContent = "Spotted live";
  $("clockLbl").textContent = "Watching";
  startClock(now());
  await trace({ prevRun, from: { base: bl.base - 150n, uni: bl.uni - 40n, lasna: bl.lasna - 40n }, own: false });
}

// ---------------------------------------------------------------- wallet
const eth = () => window.ethereum;

async function connect() {
  if (!eth()) {
    notice('No browser wallet found. Install <a href="https://metamask.io/download/" target="_blank" rel="noopener">MetaMask</a>, then reload this page. You can still watch runs here without one.', "warn", true);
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
  $("goBtn").hidden = !account;
  if (account) notice("");
}
if (eth()) {
  eth().request({ method: "eth_accounts" }).then((a) => a && a[0] && setAccount(a[0])).catch(() => {});
  eth().on?.("accountsChanged", (a) => setAccount(a[0]));
}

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
  if (tracing || !mk) return;
  const k = sel.chain;
  const sellEth = sel.dir === "down";
  const pool = mk[k];
  // Stay under the GapMaker's 20% cap.
  const amt = sellEth ? Math.min(sel.size, pool.eth * 0.19) : Math.min(sel.size * pool.price, pool.usd * 0.19);
  notice("");
  try {
    await ensureChain(k);
    const bal = await pub[k].getBalance({ address: account });
    if (bal < 20_000_000_000_000n) {
      notice(`Your wallet needs a little test ETH on ${CHAINS[k].name} to pay for gas. <a href="judges.html#gas">Where to get it</a>.`, "warn", true);
      return;
    }
    const [br, bl] = await Promise.all([brainState(), blocks()]);
    resetSteps();
    tracing = true;
    $("goBtn").disabled = true;
    scale = computeScale({ base: { price: mk.base.price }, uni: { price: mk.uni.price } });
    $("caption").textContent = "Confirm the trade in your wallet…";
    $("cpSub").textContent = "Waiting for your wallet";
    $("c1").textContent = CHAINS[k].name;
    const wallet = createWalletClient({ account, chain: viemChain(k), transport: custom(eth()) });
    const t0 = now();
    const hash = await wallet.writeContract({ address: ADDR[k].gapMaker, abi: ABI.gap, functionName: "open", args: [sellEth, parseEther(amt.toFixed(6))] });
    startClock(t0);
    setStep(1, "active", "…", txUrl(k, hash));
    $("caption").textContent = `Sending your ${sellEth ? "sale" : "purchase"} to the ${CHAINS[k].short} shop…`;
    const rc = await pub[k].waitForTransactionReceipt({ hash, pollingInterval: 250 });
    if (rc.status !== "success") throw new Error("The gap transaction reverted.");
    const gapTs = await blockTs(k, rc.blockNumber);
    setStep(1, "done", "0.0s");
    $("d1").textContent = `You ${sellEth ? "sold" : "bought"} ${sellEth ? amt.toFixed(1) + " coins" : Math.round(amt).toLocaleString("en-US") + " sUSD of coins"} in the ${CHAINS[k].short} shop.`;
    setStep(2, "active");
    $("caption").textContent = `Whoa, ${CHAINS[k].short} just got ${sellEth ? "cheaper" : "pricier"}!`;
    mk = await market().catch(() => mk);
    draw(mk);
    await trace({ where: k, gapBlock: Number(rc.blockNumber), gapTs, prevRun: br.runId, from: bl, own: true });
  } catch (e) {
    tracing = false;
    $("goBtn").disabled = false;
    stopClock();
    const msg = e.code === 4001 || /rejected|denied/i.test(e.shortMessage || e.message || "") ? "You cancelled in your wallet." : `Something went wrong: ${e.shortMessage || e.message || e}`;
    notice(msg, "err");
    $("caption").textContent = "Nothing was sent. Try again whenever you like.";
  }
}

$("connectBtn").addEventListener("click", connect);
$("goBtn").addEventListener("click", go);
poll();
