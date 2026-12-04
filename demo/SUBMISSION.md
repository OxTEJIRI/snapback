# DoraHacks submission: copy and paste

Hackathon page: https://dorahacks.io/hackathon/reactive-omni-buildathon/detail
Deadline: Dec 5, 2026 21:00 (UTC+1)

## Project name
Snapback

## Track
Every Second Counts

## One-line tagline
Cross-chain price gaps, snapped back in about a second. No bot, no server.

## Links
- GitHub: https://github.com/OxTEJIRI/snapback
- Live site (replay without a wallet): https://thesnapback.vercel.app
- Demo video: https://www.youtube.com/watch?v=IpEB3wblM-s (also on X: https://x.com/0xTEJIRI/status/2128424651999121421)

## Description

**Snapback keeps one token's price in line across two chains, with no bot and no server.**

The same sETH/sUSD market lives on Base Sepolia and Unichain Sepolia. When a big trade pulls the two prices apart, a reactive contract on Reactive Lasna hears both pools' Sync events, sizes the trade itself (closed-form, 90% of the ideal size, capped at 10 coins, 0.80% minimum gap, 8-second cooldown), and sends two callbacks at once: buy where the token is cheap, sell where it is expensive. Each executor holds inventory, so nothing waits for a bridge, and it re-checks the price and skips (instead of reverting) if the price moved.

**Measured across the full loop (30 live runs, Dec 2, 2026):**
- 30 of 30 gaps closed, every one at a profit (median profit 288 test sUSD)
- Gap opened on Base: fix lands in a median of 1.2 s (p95 1.6 s), counted in Base blocks
- Both chains fixed: median 2 s, worst 3 s
- Race against a polling bot (1 s and 5 s intervals, run from a laptop): Snapback won 8 of 8 trades. A bot on a dedicated server would be faster; Snapback needs no machine at all.

**Why it fits the judging criteria**
- Execution: live reactive transactions and the callbacks they trigger on Base Sepolia and Unichain Sepolia, 30 runs with tx hashes on the Results page.
- Integration: detection, sizing, threshold and cooldown all run inside `react()`. Take Reactive away and nothing trades.
- Usefulness: any token on several chains needs its prices kept in line. This is a keeper that nobody has to host.
- Craft: 11 Foundry tests (with fuzzing), one-command deploy script, measurement scripts, documented results, and a beginner-friendly site with a no-wallet replay.

Built during the event (first commit Nov 26, 2026). Uses `reactive-lib-omni` and `forge-std` as dependencies. All coins are test coins.

## Deployed contract addresses

Reactive Lasna (chain 5318007)
- SnapbackBrain: 0x8E15835295090716233eEA194824F22f998CF54c

Base Sepolia (84532)
- SnapPool: 0x406211bEe4F4DabD844E930cd645ceF725f30726
- SnapExecutor: 0xabE2762fE2517fD979a09D376AB64FE1066f8F89
- GapMaker: 0xC01427DC9DCA7089F60293F92e46cEa6790f4c28
- sETH: 0x09c921B94A21584Db581F6e9B40876c54d9d6E3A
- sUSD: 0x2DB54c7cE2f879e597CBA86D672647d568427433

Unichain Sepolia (1301)
- SnapPool: 0xaAcb008b26E5Df7f21a01D40cD0264F0B9968E7d
- SnapExecutor: 0x69E77Fa5eEE4AdDad712A6EBddFA743Ae51Dc646
- GapMaker: 0x09c921B94A21584Db581F6e9B40876c54d9d6E3A
- sETH: 0xA6add0c588e2aD8Dab61d7d34196e3A6ED211c19
- sUSD: 0x46403446365b4E56451D7e05f049e89d411b30EC

## Transactions: origin event to callbacks (run #1)
1. Gap opened (GapMaker.open), Base Sepolia: 0x3cc32bc9a132bb31cd515640fe6c7618ccee20fc8a98aa3d3368e041eb9a3317
2. react() and two callbacks requested, Reactive Lasna: 0xe4d590b2b0b7944c4d051b33a4b45a3d8f46b77860d4d1bcba342f4d76228a4a
3. Buy leg executed, Base Sepolia: 0x245e7c176f0bfc162dfcc69461b6df1f5f33377ba4a81cb8b811bd02f4d0ab26
4. Sell leg executed, Unichain Sepolia: 0x235d4ee92007a7ca873eaab043501a35cd600e4f95ea4e2f2a0fcc5f8a8cf7a0

More: all 30 runs are on https://thesnapback.vercel.app/results.html and in `results/STATS.md`.

## Tags (if asked)
Reactive Network, DeFi, Cross-chain, Arbitrage, Base, Unichain, Solidity, Automation

## Before you press Submit
- [ ] Open https://thesnapback.vercel.app/arena.html and check the Fuel chip says "enough for about N more fixes" (N above 5).
- [ ] Open the home page on your phone once. Check the embedded video and the header.
- [ ] Repo is public (open the GitHub link in a private window).
- [ ] Video link plays when logged out (YouTube: Public or Unlisted).
