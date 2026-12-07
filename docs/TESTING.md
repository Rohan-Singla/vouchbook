# Trying Vouchbook yourself

A hands-on checklist for the local setup, with what you should see at each step. Everything is
devnet play money. Run the commands from the repo root unless a step says otherwise.

## 0. Start everything

```bash
bun run infra:up      # Postgres, ClickHouse, Valkey, Redpanda in OrbStack
bun run migrate       # safe to re-run
bun run dev           # api :4000, indexer, projector, keeper, web :3000
```

Check it is up:

```bash
curl -s -o /dev/null -w "%{http_code}\n" localhost:3000/          # expect 200
curl -s localhost:4000/api/markets | head -c 200                  # expect {"markets":[{"id":...
tail -2 services/keeper/keeper.log                                # expect "keeper up: curator ..."
```

## 1. Wallet

You need a wallet to trade. Either works:

- **Phantom, Solflare or Backpack** switched to Solana **devnet** (in Phantom this is under
  Settings, Developer settings, Testnet mode; menu names are from memory, unverified).
- **Create a wallet with X** in the Connect wallet dialog, if you have no extension. Privy signs you
  in with X and makes a devnet wallet. (This path has not been tested end to end yet; tell me if it
  breaks.)

Steps:

1. Open http://localhost:3000 and press **Connect wallet** in the header.
   - Expect: a dialog listing the wallets it detects, install links for the others, and
     "Create a wallet with X" under "no wallet?".
2. Connect, then open the wallet menu (the header chip) and press **Get test funds**.
   - Expect: "Sent test mUSDC and fee SOL", and the menu shows about 1,000 mUSDC and a little SOL
     a few seconds later. Pressing it again soon after is refused (rate limit), which is correct.

## 2. Make a short market to play with

Existing markets run for hours. This one runs about 15 minutes, so you can see every phase. First
read the current SOL price:

```bash
curl -s "localhost:4000/api/pool?network=solana&pool=Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE" | grep -o '"priceUsd":[0-9.]*'
```

Then create the market. Pick the line (`--above`) to suit the test:

- **Line well below the price** (say $10 under): Yes almost certainly wins. Use this to test the
  winning and claiming path.
- **Line near the price**: a real coin flip.

```bash
cd services/keeper && bun run take:new \
  --handle @backtake_demo --post https://x.com/backtake_demo/status/1 \
  --quote "SOL stays above 45 for the next 15 minutes" \
  --asset SOL --pool Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE --above 45 \
  --deadline +15m --challenge-mins 3 --window-secs 60
```

- Expect: it prints the take id and the timeline: pre-market until about +3 min, trading until
  about +14 min, deadline +15 min (times in UTC).
- Within a few seconds the market shows on http://localhost:3000/markets as **Pre-market** (sort
  by newest). You do not need to refresh: new markets arrive over the live connection within a
  minute at most.

## 3. Pre-market: Back or Fade

1. Open the market and **Back** it with, say, 20 mUSDC. Approve in your wallet.
   - Expect: the order shows in the **Activity** tab and **Pre-market orders** within a few
     seconds, the volume goes up, and your wallet's mUSDC goes down by 20.
   - Expect **no new token** in your wallet. A pre-market order is a position inside the bet vault,
     not a token.
2. The market needs orders on **both** sides to go live. Put the other side on from a test wallet:

   ```bash
   cd services/keeper && bun run dev:commit <takeId> fader no 10
   ```

   - Expect: a Fade order from another address appears in Activity, and the odds move.

If the pre-market misses its minimum to go live, or one side has no orders, the keeper marks the
market **Refunded** and everyone gets their order back. The market page shows progress toward the
minimum during the pre-market. That is the other path worth trying once.

## 4. Live market: real Yes and No tokens

About 15 seconds after the pre-market ends, the keeper launches it.

1. Expect the status to change to **Live** without a refresh.
2. Buy **Back** again with 5 mUSDC. On a live market this buys shares.
   - Expect: **a new token in your wallet**, the creator's side share (named by pm-AMM, e.g. a Yes
     token for this market). Phantom may list it as an unknown token on devnet.
   - Expect: the chance moves, the trade appears in Activity, and **Your position** shows the
     shares with a **Sell** button.
3. Optional: **Sell** part of it. Expect the token balance to drop and mUSDC to come back, less the
   2% fee.

Trading stops when the resolution window opens (1 minute before the deadline here), so nobody can
trade while part of the price is already known.

## 5. Resolution and the claim popup

The keeper resolves about 90 seconds after the deadline. Keep the site open with your wallet
connected.

- Expect the market to turn into a **receipt**: resolution price, **CALLED IT** or **MISSED**, and an
  evidence link to the CoinGecko candles.
- If your side won, expect a **"You won ... Claim it"** popup at the bottom right, and a green
  **"... mUSDC to claim"** badge in the header.
- Press **Claim** (or **Claim all**). Expect: your mUSDC goes up, the badge disappears, and the
  share token is gone from your wallet (claiming burns it). Each winning share paid 1 mUSDC; your
  pre-market order paid its share of the vault's payout pool.
- If you used the X wallet, it claims on its own within a minute, so the badge may disappear by
  itself.
- If your side lost, there is no popup, and the shares are worth nothing.

## 6. Scores

After the market resolves (give it up to a minute; scores are cached for 15 seconds):

- http://localhost:3000/leaderboard: @backtake_demo's **Called**, **Hit rate**, **Backers won** and
  **Faders won** change. Backers won and Faders won always sum to about zero (one side's gain is
  the other's loss, less fees left in the vault).
- http://localhost:3000/creator/backtake_demo: the five tiles change the same way.
- http://localhost:3000/portfolio: the market moves from open to closed positions with its P&L.

## 7. Create and admin (needs X sign-in)

1. http://localhost:3000/create: sign in with X, paste a real post link (yours or anyone's), pick a
   token and fill in the terms. Expect it to say the request is waiting for review. On someone
   else's post the form says you are listing it and the creator has not confirmed it; at `/admin`
   the request shows a "Community" badge and the reviewer prompt.
2. First trade in a fresh browser: the trade slip shows the Terms of Use checkbox and Back or Fade
   stays disabled until it is ticked. After one trade it no longer shows.
3. http://localhost:3000/admin (your X account must be in `ADMIN_X_HANDLES`): the request is in
   **Queue**. Approve it. Expect the keeper to open it on chain within about 15 seconds, and the
   request to move to **Decided**.
4. **Overview** should show "Keeper online". Stop the keeper and it changes to offline after 90
   seconds.

## 8. Behind the scenes (optional)

What the pipeline recorded for a market:

```bash
curl -s "localhost:4000/api/activity?takeId=<id>" | head -c 600          # decoded trades
docker --context orbstack exec vouchbook-postgres-1 psql -U vouch vouchbook \
  -c "select wallet, premarket_yes, premarket_no, yes_shares, no_shares, spent, received from positions where take_id = <id>"
docker --context orbstack exec vouchbook-clickhouse-1 clickhouse-client -d vouchbook \
  -q "select kind, side, usdc/1e6, wallet from market_events final where take_id = <id> order by slot"
```

Expect every order, buy, sell and claim you made, once each, matching your wallet. Postgres
stores amounts in millionths of a mUSDC (50000000 is 50 mUSDC); the ClickHouse query divides them.

## If something looks wrong

- Nothing updates live: check the API is running and `NEXT_PUBLIC_API_WS_URL` in
  `apps/web/.env.local` is `ws://localhost:4000/ws`. Pages still refresh every 60 seconds.
- A trade never appears in Activity: the indexer or projector is not running.
- The market never goes live or never resolves: check `services/keeper/keeper.log`.
- Note the time, the market id and what you clicked, and send them to me.
