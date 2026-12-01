# Full-loop proof: Ping (Reactive Omni)

First end-to-end run of the Reactive loop for Snapback, on Dec 1, 2026.

**Base Sepolia (origin) → Reactive Lasna (reactive contract) → Unichain Sepolia (callback)**

## Contracts

| Role | Chain | Address |
|---|---|---|
| Origin `PingOrigin` | Base Sepolia (84532) | `0x0083BF099D71Aaea96df35971Ba774afFAf37115` |
| Reactive `PingReactive` | Reactive Lasna (5318007) | `0x99cEe6D087284D8B417C686Cc6f715245A7E1262` |
| Callback `PingCallback` | Unichain Sepolia (1301) | `0x99cEe6D087284D8B417C686Cc6f715245A7E1262` |

The reactive and callback contracts share an address because the same deployer used the same nonce on two different chains.

## Transactions (ping #1)

| Step | Chain | Tx hash |
|---|---|---|
| 1. `Ping` event emitted | Base Sepolia | `0x623bd324da413b8b82773bbe992cbef0511424e221802c22252cdfc8beae1a8e` |
| 2. `react()` runs, requests callback | Reactive Lasna | `0xd64f16d19c161334b9a2b2a944a425a4d067b7710f41e9d77878cc74e4809152` |
| 3. `pong()` callback lands, emits `Pong` | Unichain Sepolia | `0x55661fa647886c99eac01ab042ed412e07ed14869c2679962f7983c77a164a27` |

## Measured on-chain

`Pong(nonce=1, originSentAt=1796158156, callbackAt=1796158158, loopSeconds=2)`

The full loop took **2 seconds**, measured from the Base Sepolia block timestamp to the Unichain Sepolia block timestamp. Block timestamps have 1-second resolution, so this is a coarse figure. Finer per-leg timing comes with the Snapback scoreboard.

## Cost of one loop

- Reactive side: about 0.0125 lREACT
- Callback side: about 0.00000014 ETH on Unichain Sepolia

## Note on the legacy library

A first attempt used `reactive-lib` v0.2.0, the pre-Omni library. On Omni, `react()` is called directly by the system contract, so the legacy `vmOnly` guard reverted and no callback was sent. The project now uses `reactive-lib-omni`, with `SYSTEM.requestCallbackV_1_0(...)` on the reactive side and `onlyServiceProvider` / `onlyCallbackSender` on the callback side.
