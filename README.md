# Snapback

Keeperless cross-chain arbitrage on **Reactive Omni**. When the same token trades at different prices on Base Sepolia and Unichain Sepolia, a reactive contract on Lasna closes the gap in about a second. There is no bot and no server.

Built for the **Reactive Omni Buildathon**, track **Every Second Counts**.

> Status: work in progress. Started Nov 26, 2026. Everything in this repo is built during the event.

## How it works

1. A mock pool on each chain (Base Sepolia and Unichain Sepolia) emits an event whenever its price moves.
2. A reactive contract on Lasna subscribes to both pools and tracks the latest price on each side.
3. When the gap beats fees and slippage, it sends a callback to each chain: buy on the cheap side, sell on the expensive side. Inventory is pre-funded on both chains, so no bridge is involved.
4. A latency scoreboard timestamps every leg: price change, reactive run, callback landed.

The pools and price gaps are staged on testnet. The pools are mocks that we deploy and control.

## Planned features

- Live race against a conventional polling bot on the same gap
- Latency table over 50+ automated runs (median, p95, worst case)
- Dashboard button that opens a price gap on demand, with explorer links
- Profit-aware trade sizing, cooldown (timestamp-based) and exposure cap
- Framing as a price-parity keeper for a token that lives on two chains

## Repo layout

Contracts, scripts and dashboard will be added as they are built.

## License

MIT
