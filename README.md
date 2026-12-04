# Snapback

**Cross-chain price gaps, snapped back in about a second. No bot, no server.**

Snapback keeps one token's price in line across two chains. The same sETH/sUSD market lives on **Base Sepolia** and **Unichain Sepolia**. When the two prices drift apart, a reactive contract on **Reactive Lasna** notices, buys where the token is cheap and sells where it is expensive, and closes the gap, typically within 1 to 2 seconds.

Built for the **Reactive Omni Buildathon**, track **Every Second Counts**.

- **Demo video (2 min):** https://www.youtube.com/watch?v=IpEB3wblM-s
- **Live site:** https://thesnapback.vercel.app (watch a demo or open a gap yourself on the [Try it page](https://thesnapback.vercel.app/arena.html))
- **Results:** [results/STATS.md](results/STATS.md) · [results/RACE.md](results/RACE.md)
- **Proof transactions:** [deployments/RUN_001.md](deployments/RUN_001.md) · [deployments/LOOP_PROOF.md](deployments/LOOP_PROOF.md)

## Results (30 live runs, Dec 2, 2026)

| Measure | Median | p95 | Worst |
|---|---|---|---|
| Gap on Base → Base leg lands (counted in Base blocks, 0.2 s each) | **1.2 s** | 1.6 s | 1.6 s |
| Gap on Unichain → Unichain leg lands (Unichain blocks, 1 s each) | **2 s** | 2 s | 2 s |
| Gap → both legs landed (block timestamps, 1 s resolution) | **2 s** | 3 s | 3 s |

- **30 of 30** runs closed the gap, all profitable (median profit 288 test sUSD).
- **Race against a polling bot:** Snapback won **8 of 8** legs across 4 races (bot polling every 1 s and every 5 s), decided by block number and position in block. The bot ran from a laptop over public RPCs, so a bot on a dedicated server would be faster; Snapback needs no server at all.

How the timing is measured: the most precise numbers count blocks on the chain where the gap opened, so they time the full round trip out to Reactive Lasna and back. Lasna block timestamps are not compared with other chains, because CometBFT stamps each block with the previous block's commit time.

## Built during the event

Everything in this repository was written during the buildathon: the first commit is dated Nov 26, 2026 (the event opened Nov 5), and the contracts, tests, scripts and site were all added after that. The only outside code is used as a dependency: [`reactive-lib-omni`](https://github.com/Reactive-Network/reactive-lib-omni) and `forge-std`, pulled in as git submodules.

## How it works

```
 Base Sepolia                Reactive Lasna                Unichain Sepolia
 SnapPool ── Sync ─────────▶ SnapbackBrain ◀───── Sync ──── SnapPool
                              react(): gap ≥ 0.80%?
                              size the trade, then
              ◀── callback ── requestCallbackV_1_0 ── callback ──▶
 SnapExecutor (buy cheap)                              SnapExecutor (sell high)
```

1. Each **SnapPool** (constant product, 0.3% fee) emits `Sync(reserveEth, reserveUsd, timestamp)` after every trade.
2. **SnapbackBrain** subscribes to `Sync` on both chains. In `react()` it updates that venue, checks the gap against the 0.80% threshold, the 8 s cooldown and the 10 sETH cap, works out the trade size that equalises the two prices, and requests two callbacks.
3. **SnapExecutor** on the cheap chain buys sETH. The one on the expensive chain sells the same amount from pre-funded inventory, so no bridge is involved and both legs run at once.
4. Each executor re-quotes the pool when the callback lands and **skips** the leg (emitting `LegSkipped`) if the price has moved past the brain's limit, so it never trades at a loss.

All decision-making happens inside the reactive contract. Nothing off-chain decides anything.

### Safety rules

| Rule | Value |
|---|---|
| Minimum gap to act (beats both pools' fees) | 0.80% |
| Cooldown between runs | 8 s (timestamp-based) |
| Maximum size per run | 10 sETH |
| Slippage tolerance per leg | 0.5% |
| Share of the ideal trade size actually traded | 90% |
| Who can call an executor | only the Reactive callback proxy, on behalf of the brain |
| Who can call `react()` | only the Reactive system contract |

## Deployed contracts

| Contract | Chain | Address |
|---|---|---|
| SnapbackBrain (reactive) | Reactive Lasna (5318007) | `0x8E15835295090716233eEA194824F22f998CF54c` |
| SnapPool | Base Sepolia (84532) | `0x406211bEe4F4DabD844E930cd645ceF725f30726` |
| SnapExecutor | Base Sepolia | `0xabE2762fE2517fD979a09D376AB64FE1066f8F89` |
| GapMaker | Base Sepolia | `0xC01427DC9DCA7089F60293F92e46cEa6790f4c28` |
| sETH / sUSD | Base Sepolia | `0x09c921B94A21584Db581F6e9B40876c54d9d6E3A` / `0x2DB54c7cE2f879e597CBA86D672647d568427433` |
| SnapPool | Unichain Sepolia (1301) | `0xaAcb008b26E5Df7f21a01D40cD0264F0B9968E7d` |
| SnapExecutor | Unichain Sepolia | `0x69E77Fa5eEE4AdDad712A6EBddFA743Ae51Dc646` |
| GapMaker | Unichain Sepolia | `0x09c921B94A21584Db581F6e9B40876c54d9d6E3A` |
| sETH / sUSD | Unichain Sepolia | `0xA6add0c588e2aD8Dab61d7d34196e3A6ED211c19` / `0x46403446365b4E56451D7e05f049e89d411b30EC` |

Machine-readable copy: [deployments/snapback.env](deployments/snapback.env).

### Proof: run #1, origin event to callbacks

| Step | Chain | Transaction |
|---|---|---|
| Gap opened (`GapMaker.open`) | Base Sepolia | [`0x3cc32bc9…9a3317`](https://base-sepolia.blockscout.com/tx/0x3cc32bc9a132bb31cd515640fe6c7618ccee20fc8a98aa3d3368e041eb9a3317) |
| `react()` → `GapDetected`, two callbacks requested | Reactive Lasna | [`0xe4d590b2…228a4a`](https://lasna.reactscan.net/tx/0xe4d590b2b0b7944c4d051b33a4b45a3d8f46b77860d4d1bcba342f4d76228a4a) |
| Buy leg (`LegExecuted`) | Base Sepolia | [`0x245e7c17…d0ab26`](https://base-sepolia.blockscout.com/tx/0x245e7c176f0bfc162dfcc69461b6df1f5f33377ba4a81cb8b811bd02f4d0ab26) |
| Sell leg (`LegExecuted`) | Unichain Sepolia | [`0x235d4ee9…cf7a0`](https://sepolia.uniscan.xyz/tx/0x235d4ee92007a7ca873eaab043501a35cd600e4f95ea4e2f2a0fcc5f8a8cf7a0) |

A 20.96% gap closed to 1.92% in 3 seconds for about 1,210 test sUSD of profit. All 30 stats runs, with every hash, are in [results/stats.json](results/stats.json) and on the [Results page](https://thesnapback.vercel.app/results.html).

## Run it yourself

```bash
git clone --recursive https://github.com/OxTEJIRI/snapback
cd snapback
forge test                      # 11 tests, including 256 fuzz runs; no wallet needed
```

Deploy your own copy (needs a testnet-only key with Base Sepolia ETH, Unichain Sepolia ETH and Lasna lREACT):

```bash
cp .env.example .env            # add PRIVATE_KEY
bash script/deploy.sh           # writes deployments/snapback.env
```

Measure it:

```bash
cd scripts && npm install
node stats.mjs --runs 5         # writes results/stats.json + STATS.md
node race.mjs --intervals 1000 --per 2
```

## Repo layout

| Path | What's there |
|---|---|
| `src/snapback/` | `SnapbackBrain`, `SnapExecutor`, `SnapPool`, `GapMaker`, `MockToken` |
| `src/loop/` | The first Ping loop used to prove the Omni plumbing |
| `test/Snapback.t.sol` | Foundry tests with a mock of the Reactive system contract |
| `script/deploy.sh` | One-command deploy across all three chains |
| `scripts/` | Latency tracer, stats runner and polling-bot race (Node + viem) |
| `results/` | Raw and summarised measurements |
| `deployments/` | Addresses and proof write-ups |
| `docs/` | The website (static HTML, live data from public RPCs) |

## Notes for builders on Reactive Omni

- Use [`reactive-lib-omni`](https://github.com/Reactive-Network/reactive-lib-omni). The demos repo still uses the legacy library, whose `vmOnly` guard reverts on Omni because `react()` is now called directly by the system contract.
- Request callbacks with `SYSTEM.requestCallbackV_1_0(...)` and a gas limit of at least 100,000. Reactive overwrites the first payload argument with the reactive contract's address, which the destination checks with `onlyCallbackSender`.
- Don't use `revert` to filter logs in `react()`: reverts are still billed.
- Public Base Sepolia RPCs can silently return empty results for wide `eth_getLogs` ranges. Query in small windows.

## Limitations

- Everything runs on testnets. The pools, tokens and liquidity are mocks we deploy, and profits are in test tokens.
- Inventory is pre-funded on both chains. Over many runs in one direction it drifts; gaps in both directions even it out, and the executors' owner can rebalance.
- Each run costs about 0.05 lREACT on Lasna (three `react()` calls plus two callback requests).

## License

MIT
