# Snapback latency stats (stats)

Generated 2026-12-02T08:41:12.195Z from 30 live runs on Base Sepolia, Reactive Lasna and Unichain Sepolia.

Outcomes: closed 30

| Measure | Runs | Median | p95 | Worst |
|---|---|---|---|---|
| Gap on Base → Base leg lands (Base blocks × 0.2 s) | 15 | 1.20s | 1.60s | 1.60s |
| Gap on Unichain → Unichain leg lands (Unichain blocks × 1 s) | 15 | 2.00s | 2.00s | 2.00s |
| Gap → leg on the other chain (block timestamps, 1 s resolution) | 30 | 1.00s | 3.00s | 3.00s |
| Gap → both legs landed (block timestamps, 1 s resolution) | 30 | 2.00s | 3.00s | 3.00s |
| Gap tx sent → both legs seen by watcher (includes watcher RPC lag) | 30 | 8.68s | 11.91s | 12.40s |
| Realised profit per run (sUSD) | 30 | 287.8 | 632.5 | 647.9 |

**How to read this.** The most precise rows count blocks on the chain where the gap opened (Base makes a block every 0.2 s, Unichain every 1 s, both measured over 3,000 blocks), so they time the full trip out to Reactive Lasna and back. Rows using block timestamps compare two different chains' clocks, which only have 1-second resolution. The watcher row is wall-clock time on the machine running this script, so it includes that machine's RPC round trips and overstates latency. Lasna block timestamps are left out of the table because CometBFT stamps each block with the previous block's commit time; they are kept in the raw JSON.

## Every run

| # | Gap opened | Gap | Same-chain leg (s) | Other-chain leg (s) | Both legs (s) | Watcher (s) | Profit sUSD | Outcome |
|---|---|---|---|---|---|---|---|---|
| 1 | base sell | 6.86% | 1.2 | 2 | 2 | 6.37 | 129.4 | closed |
| 2 | uni sell | 6.98% | 2 | 1 | 2 | 8.97 | 131.9 | closed |
| 3 | base buy | 10.19% | 1 | 2 | 2 | 5.32 | 294.9 | closed |
| 4 | uni buy | 10.62% | 2 | 0 | 2 | 8.63 | 330.0 | closed |
| 5 | base sell | 15.19% | 1.4 | 2 | 2 | 5.41 | 647.9 | closed |
| 6 | uni sell | 14.04% | 2 | 1 | 2 | 8.60 | 535.5 | closed |
| 7 | base buy | 6.88% | 0.6 | 2 | 2 | 10.74 | 127.1 | closed |
| 8 | uni buy | 6.78% | 2 | 1 | 2 | 8.69 | 125.1 | closed |
| 9 | base sell | 10.27% | 0.6 | 2 | 2 | 7.42 | 289.5 | closed |
| 10 | uni sell | 10.20% | 2 | 1 | 2 | 9.86 | 278.3 | closed |
| 11 | base buy | 13.90% | 0.8 | 2 | 2 | 8.71 | 530.8 | closed |
| 12 | uni buy | 13.75% | 2 | 1 | 2 | 8.68 | 538.0 | closed |
| 13 | base sell | 7.12% | 1.2 | 3 | 3 | 8.14 | 139.0 | closed |
| 14 | uni sell | 6.89% | 2 | 1 | 2 | 11.91 | 127.4 | closed |
| 15 | base buy | 10.10% | 1.2 | 3 | 3 | 6.40 | 287.8 | closed |
| 16 | uni buy | 10.53% | 2 | 1 | 2 | 9.20 | 321.9 | closed |
| 17 | base sell | 15.06% | 1 | 2 | 2 | 11.14 | 632.5 | closed |
| 18 | uni sell | 13.92% | 2 | 1 | 2 | 9.27 | 523.1 | closed |
| 19 | base buy | 6.83% | 1.4 | 2 | 2 | 8.23 | 124.1 | closed |
| 20 | uni buy | 6.72% | 2 | 1 | 2 | 9.10 | 122.1 | closed |
| 21 | base sell | 10.18% | 1.4 | 3 | 3 | 8.54 | 282.7 | closed |
| 22 | uni sell | 10.12% | 2 | 1 | 2 | 8.77 | 271.9 | closed |
| 23 | base buy | 13.79% | 1.6 | 3 | 3 | 8.27 | 519.0 | closed |
| 24 | uni buy | 13.63% | 2 | 1 | 2 | 10.45 | 525.5 | closed |
| 25 | base sell | 7.06% | 0.8 | 2 | 2 | 6.38 | 135.7 | closed |
| 26 | uni sell | 6.83% | 2 | 1 | 2 | 12.40 | 124.3 | closed |
| 27 | base buy | 10.01% | 1.2 | 2 | 2 | 6.33 | 281.1 | closed |
| 28 | uni buy | 10.44% | 2 | 1 | 2 | 9.60 | 314.3 | closed |
| 29 | base sell | 14.93% | 1.2 | 2 | 2 | 7.36 | 617.7 | closed |
| 30 | uni sell | 13.80% | 2 | 1 | 2 | 9.60 | 511.2 | closed |
