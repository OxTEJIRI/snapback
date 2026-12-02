// Shared on every page: the "Connect wallet" button in the header.
(function () {
  var btn = document.getElementById("navWallet");
  if (!btn) return;
  var eth = window.ethereum;
  var account = null;
  var onArena = /arena\.html$/.test(location.pathname) || location.pathname.endsWith("/arena");

  function toast(html) {
    var t = document.getElementById("siteToast");
    if (!t) { t = document.createElement("div"); t.id = "siteToast"; t.className = "toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
    t.innerHTML = html;
    t.classList.add("show");
    clearTimeout(t._h);
    t._h = setTimeout(function () { t.classList.remove("show"); }, 6000);
  }

  function show(a) {
    account = a || null;
    btn.classList.toggle("connected", !!account);
    btn.innerHTML = account ? '<span class="live-dot" aria-hidden="true"></span>' + account.slice(0, 6) + "…" + account.slice(-4) : "Connect wallet";
    btn.title = account ? (onArena ? "Wallet connected" : "Wallet connected. Click to try it.") : "";
  }
  window.snapWallet = { show: show };

  btn.addEventListener("click", function () {
    if (account) { if (!onArena) location.href = "arena.html"; return; }
    if (!eth) {
      toast('No browser wallet found. Install <a href="https://metamask.io/download/" target="_blank" rel="noopener">MetaMask</a>, then reload. You can still watch the demo on the <a href="arena.html">Try it</a> page.');
      return;
    }
    eth.request({ method: "eth_requestAccounts" }).then(function (a) {
      show(a[0]);
      window.dispatchEvent(new CustomEvent("snapback:account", { detail: a[0] }));
      if (!onArena) toast('Connected! Head to <a href="arena.html">Try it</a> to shake up a shop.');
    }).catch(function (e) {
      toast(e && e.code === 4001 ? "You cancelled the connection in your wallet." : "Couldn't connect your wallet.");
    });
  });

  if (eth) {
    eth.request({ method: "eth_accounts" }).then(function (a) { if (a && a[0]) show(a[0]); }).catch(function () {});
    if (eth.on) eth.on("accountsChanged", function (a) { show(a[0]); });
  }
})();
