# Trying Vouchbook yourself

A hands-on checklist for the local setup, with what you should see at each step. Everything is
devnet play money. Run the commands from the repo root unless a step says otherwise.

## 0. Start everything

```bash
bun run infra:up      # Postgres, ClickHouse, Valkey, Redpanda in OrbStack
bun run migrate       # safe to re-run
bun run dev           # api :4000, matcher :4100, indexer, projector, keeper, web :3000
bun --filter @backtake/matcher mm                          # optional: house market maker
```

The market maker trades from `keys/house.json`, which needs mUSDC deposited in the exchange. It
reaches the API at `API_URL` (default `localhost:4000`).

Check it is up:

```bash
curl -s -o /dev/null -w "%{http_code}\n" localhost:3000/          # expect 200
curl -s localhost:4000/api/markets | head -c 200                  # expect {"markets":[{"id":...
tail -2 services/keeper/keeper.log                                # expect "keeper up: curator ..."
curl -s localhost:4000/api/exchange/markets                       # expect {"markets":[...]} from the matcher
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
3. On any market page, open **deposit / withdraw** under the order slip and deposit, say, 100
   mUSDC. Approve the transaction.
   - Expect: the slip shows an exchange balance of 100 mUSDC and your wallet's mUSDC drops by 100.
     This is the only transaction before trading: every order after it is a signed message.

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
  --deadline +15m --challenge-mins 3 --window-secs 60 --min-total 2
```

`--min-total` is the minimum the opening auction must match to go live (default 2 mUSDC). Add
`--creator-wallet <your wallet>` to test the creator fee in step 5.

- Expect: it prints the take id and the timeline: pre-market until about +3 min, trading until
  about +14 min, deadline +15 min (times in UTC).
- Within a few seconds the market shows on http://localhost:3000/markets as **Pre-market** (sort
  by newest). You do not need to refresh: new markets arrive over the live connection within a
  minute at most.

## 3. Pre-market: the opening auction

1. Open the market, choose **Back**, set a price (say 60¢) and a number of shares (say 20), and
   press the button. Your wallet asks you to **sign a message** (the order text), not to approve a
   transaction.
   - Expect: the order rests. Your exchange balance does not move, nothing shows in **Activity**
     yet, and the slip shows how far the auction is from the 2 mUSDC minimum.
2. Put the other side on from a second wallet (another browser profile), for example **Fade** at
   45¢ for 12 shares. The two cross when your Back price plus the Fade price is at least 1.
   - Expect: the slip shows how much would match and "If it ended now: Back at ..., Fade at ...".

Or script it, on a fresh market with no other orders:

```bash
cd services/matcher && bun src/e2e-orderbook.ts <takeId>
```

It deposits for `keys/trader.json`, `keys/fader.json` and `keys/creator.json` if they are short,
places pre-market orders, waits for the auction, then trades live; each check prints PASS or FAIL.

If nothing crosses, or the matched amount is below the minimum, the market is **Refunded** when the
pre-market ends: every order is cancelled and no money moved. That is the other path worth trying
once.

## 4. Live market

About 3 seconds after the pre-market ends, the matcher clears the auction at one price, settles
each match on chain, and opens the market.

1. Expect the status to change to **Live** without a refresh.
   - Expect: **Your position** shows Back shares from the pre-market, bought at the clearing price
     with no fee, and **Activity** shows the auction fills. No new token appears in your wallet:
     shares are balances in the exchange program.
2. Buy **Back** again: press **best** to take the lowest ask, pick a size and sign. If the house
   market maker is running, it is quoting both sides.
   - Expect: it fills at once, the 2% fee is shown before you sign, the chance moves, and the trade
     appears in Activity within a few seconds (after it settles on chain).
   - A price below the best ask rests on the book with no fee; cancel it from your orders.
3. Optional: switch to **Sell** and sell part of your shares. Expect the shares to drop and mUSDC
   to come back to your exchange balance, less the 2% fee if your order took from the book.

Trading stops when the resolution window opens (1 minute before the deadline here), so nobody can
trade while part of the price is already known. The matcher then cancels any open orders.

## 5. Resolution and the claim popup

The keeper resolves about 90 seconds after the deadline: it records the CoinGecko price in the
registry, then settles the exchange market from it. Keep the site open with your wallet connected.

- Expect the market to turn into a **receipt**: resolution price, **CALLED IT** or **MISSED**, and an
  evidence link to the CoinGecko candles.
- If your side won, expect a **"You won ... Claim it"** popup at the bottom right, and a green
  **"... mUSDC to claim"** badge in the header.
- Press **Claim** (or **Claim all**). Expect: your exchange balance goes up by 1 mUSDC per winning
  share, plus a pre-market bonus if you won shares in the auction (your part of the trading fees),
  and the badge disappears. Withdraw to move it back to your wallet.
- If you passed `--creator-wallet` with your wallet, the call was right and anyone traded live,
  expect a **Claim your creator fee** button.
- If you used the X wallet, it claims on its own within a minute, so the badge may disappear by
  itself.
- If your side lost, there is no popup, and the shares are worth nothing.

## 6. Scores

After the market resolves (give it up to a minute; scores are cached for 15 seconds):

- http://localhost:3000/leaderboard: @backtake_demo's **Called**, **Hit rate**, **Backers won** and
  **Faders won** change. Backers won and Faders won always sum to about zero (one side's gain is
  the other's loss, less fees).
- http://localhost:3000/creator/backtake_demo: the five tiles change the same way.
- http://localhost:3000/portfolio: the market moves from open to closed positions with its P&L.

## 7. Create and admin (needs X sign-in)

1. http://localhost:3000/create: sign in with X, paste a real post link, pick a token and fill in
   the terms. Expect it to say the request is waiting for review.
2. http://localhost:3000/admin (your X account must be in `ADMIN_X_HANDLES`): the request is in
   **Queue**. Approve it. Expect the keeper to open it on chain within about 15 seconds, and the
   request to move to **Decided**.
3. **Overview** should show "Keeper online". Stop the keeper and it changes to offline after 90
   seconds.

## 8. Behind the scenes (optional)

What the pipeline recorded for a market:

```bash
curl -s "localhost:4000/api/activity?takeId=<id>" | head -c 600          # decoded trades
curl -s "localhost:4000/api/exchange/trades?takeId=<id>" | head -c 600   # the matcher's fills
docker --context orbstack exec vouchbook-postgres-1 psql -U vouch vouchbook \
  -c "select phase, clearing_bps, auction_pairs from book_markets where take_id = <id>"
docker --context orbstack exec vouchbook-postgres-1 psql -U vouch vouchbook \
  -c "select wallet, premarket_yes, premarket_no, yes_shares, no_shares, spent, received from positions where take_id = <id>"
docker --context orbstack exec vouchbook-clickhouse-1 clickhouse-client -d vouchbook \
  -q "select kind, side, usdc/1e6, wallet from market_events final where take_id = <id> order by slot"
```

Expect every fill, buy, sell and claim you made, once each, matching your wallet, and every
matcher fill `settled`. Postgres
stores amounts in millionths of a mUSDC (50000000 is 50 mUSDC); the ClickHouse query divides them.

## If something looks wrong

- Nothing updates live: check the API is running and `NEXT_PUBLIC_API_WS_URL` in
  `apps/web/.env.local` is `ws://localhost:4000/ws`. Pages still refresh every 60 seconds.
- An order is refused with "this market does not trade on the order book", or the pre-market
  never clears: the matcher is not running; check its output in `bun run dev`.
- A trade never appears in Activity: check the matcher's output for a failed settlement, then
  whether the indexer and projector are running.
- The market never resolves: check `services/keeper/keeper.log`.
- Note the time, the market id and what you clicked, and send them to me.
