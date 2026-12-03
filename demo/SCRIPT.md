# Snapback demo video script

Target length: **about 2:45** (the rule is under 3:00). Voiceover is about 390 words, which is a calm 145 words per minute.
Record at 1920×1080 in Chrome with MetaMask. Zoom the browser to 110% and hide the bookmarks bar.

---

## Scene 1 · Hook (0:00–0:15)
**Screen:** Home page. Move the cursor around so Snappy's eyes follow it. Grab the green band, pull it down and let go so it springs back.

**Voice:**
> Same coin, two blockchains, two different prices. That gap is free money for whoever closes it first. Usually that's a bot on a server. Snapback closes it in about a second, with no bot and no server at all.

---

## Scene 2 · The idea (0:15–0:35)
**Screen:** Scroll to "The whole idea, in three steps". Then press **Snap me back** in the hero.

**Voice:**
> Snapback watches a pool on Base Sepolia and a pool on Unichain Sepolia. When a big trade pushes one price away from the other, Snapback buys where the coin is cheap and sells where it's expensive, at the same moment. The prices meet again, and the trade earns a small profit. It's a price-parity keeper that nobody has to run.

---

## Scene 3 · How it works (0:35–1:05)
**Screen:** Open **How it works** and flip to **Show me the tech**. Hover over the four steps one by one, then the Safety rules card.

**Voice:**
> The brain is a reactive contract on Reactive Lasna. It subscribes to the Sync event of both pools. Every swap wakes it up through react(). It updates that pool's reserves, checks the gap is above 0.8 percent, applies an 8-second cooldown and a 10-coin size cap, and works out the best trade size in closed form. Then it requests two callbacks, one to each chain. Each executor already holds inventory, so nothing waits for a bridge. It re-checks the price and skips the trade, instead of reverting, if the price moved too far.

---

## Scene 4 · A live run (1:05–1:50)
**Screen:** Open **Try it**, then **Do it for real**.
1. Press **Connect wallet**. MetaMask is already connected, so it ticks instantly.
2. Pick the **Base shop**. Press **Shake it up!** and confirm in MetaMask.
3. Let the stage play out: the band stretches, sparks fly to the brain, the steps tick green, and the clock stops.
4. Click the four links in order: gap tx → Lasna reactive tx → Base callback → Unichain callback. Show each explorer page for about 2 seconds.

**Voice:**
> Let's do one live. I'll push the Base shop's price down with one transaction. That's the only thing I sign. Watch the steps. Reactive picks up the event, the brain fires, and both callbacks land on Base and Unichain. The gap is closed in about a second on Base. Here's the chain of proof: my transaction on Base, the reactive transaction on Lasna, and the two callback transactions it triggered. All of it is on-chain, and no server of mine touched it.

> **Backup:** if the testnet is slow on the day, use **Watch a demo** → **Show me!** instead. It replays real fix #37 at its real speed. Say "this replays a real run from our tests" and keep the rest of the scene the same.

---

## Scene 5 · Results (1:50–2:20)
**Screen:** Open **Results**. Pause on the four stickers, then the dot plot, then the race scoreboard.

**Voice:**
> We opened 30 gaps on the live testnets. Snapback closed all 30, every one at a profit. When the gap opens on Base, the fix lands a median of 1.2 seconds later, and both chains are fixed in about 2. Then we raced it against an ordinary polling bot, checking prices every one or five seconds. Snapback won all 8 trades. To be fair, that bot ran on a laptop. The point is that Snapback needs no machine at all.

---

## Scene 6 · Code and close (2:20–2:45)
**Screen:** GitHub: open `src/snapback/SnapbackBrain.sol` and scroll to `react()`. Then `forge test` passing in a terminal (11 tests). End on the **For judges** page with the addresses showing.

**Voice:**
> Everything is open source: five contracts, eleven Foundry tests with fuzzing, a one-command deploy, and the scripts that produced every number you just saw. Addresses and proof transactions are on the judges page. Snapback. Prices snapped back, every second, by a contract that never sleeps.

**End card (3 seconds):** the Snapback logo, thesnapback.vercel.app, github.com/OxTEJIRI/snapback

---

## Before you record
- [ ] Wallet has Base Sepolia ETH (about 0.037 now, plenty for a few runs) and is on Base Sepolia.
- [ ] Brain fuel shows "enough for about N more fixes" with N above 5.
- [ ] Do one practice run first, so you know it works that day and the 8-second cooldown has passed.
- [ ] Record each scene as its own clip, then cut them together. Trim any dead waiting.
- [ ] Run `forge test` once beforehand, so the recording shows a clean pass.

## Words to say carefully
- "Reactive Lasna": LAZ-na
- "Unichain": YOO-nee-chain
- "react()": say "react"
- "Sepolia": seh-POH-lee-uh
