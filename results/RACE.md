# Snapback vs a polling bot

Generated 2026-12-02T08:43:50.865Z. Each race opens one price gap; Snapback (Reactive) and a polling bot both try to close it. Each race has two legs (Base and Unichain), and each leg is won by whichever trade lands first on that chain.

| Bot polling interval | Races | Legs won by Snapback | Legs won by bot | Neither |
|---|---|---|---|---|
| 1000 ms | 2 | 4 | 0 | 0 |
| 5000 ms | 2 | 4 | 0 | 0 |

**Fairness notes.** The bot runs on an ordinary laptop over public RPC endpoints, where each read and each transaction round trip adds noticeable delay. A bot on a dedicated server next to an RPC node would be faster. Snapback needs no server at all: detection, decision and both trades run on-chain through Reactive.

| Race | Bot interval | Gap opened | Bot saw gap (s) | Base winner | Unichain winner |
|---|---|---|---|---|---|
| 1 | 1000 ms | base | 4.12 | snapback | snapback |
| 2 | 1000 ms | uni | 6.89 | snapback | snapback |
| 3 | 5000 ms | base | 5.25 | snapback | snapback |
| 4 | 5000 ms | uni | 8.92 | snapback | snapback |
## Verification of each race

Each leg's winner is decided by block number, then by position inside the block. The bot sent both of its trades in every race:

| Race | Base: Snapback block / bot block (bot result) | Unichain: Snapback block / bot block (bot result) |
|---|---|---|
| 1 | 66395509 / 66395511 (reverted) | 69348543 / 69348543, same block, Snapback earlier (reverted) |
| 2 | 66395602 / 66395614 (succeeded later, on the leftover gap) | 69348562 / 69348563 (succeeded later) |
| 3 | 66395680 / 66395687 (reverted) | 69348577 / 69348579 (reverted) |
| 4 | 66395772 / 66395794 (succeeded later) | 69348596 / 69348600 (reverted) |

"Reverted" means the bot's trade failed its slippage check because Snapback had already moved the price. "Succeeded later" means it landed after Snapback and traded only the small gap Snapback deliberately leaves (Snapback trades 90% of the ideal size per run).

Note that the bot saw each gap 4 to 9 seconds after the gap transaction was sent. About 2.5 seconds of that is this laptop waiting for the gap transaction's own receipt; the rest is the poll interval plus RPC round trips. That's typical for a bot run from a normal machine, and it's exactly the infrastructure Snapback doesn't need.
