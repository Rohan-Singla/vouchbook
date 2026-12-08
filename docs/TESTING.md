# Testing Vouchbook

How to try the whole product yourself, on the live site or on your laptop, with what you should
see at each step. Everything is devnet play money: mUSDC has no value.

- Live site: https://vouchbook.space (web on Vercel)
- Live API: https://api.vouchbook.space (a GCP VM behind a Cloudflare tunnel; runs whether or not
  your laptop is on)

## Where testing stands (2026-12-08)

**Automated**

| What | Where | Count |
| -- | -- | -- |
| API unit tests (`bun test` in `services/api`) | call parsing, listing submissions, trader handles | 32 passing |
| Typecheck (`bunx tsc --noEmit -p .`) | api, indexer, projector, keeper, db, shared, web | clean |
| Web production build (`bun run build` in `apps/web`) | every page prerenders | passing |

There are no browser (end to end) tests, no web component tests and no on-chain program tests in
the repo. Everything on the screen is checked by hand, which is what this guide is for.

**Code review:** six review rounds over everything since 1486c5c ended green on 2026-12-08
(commit 2eb640d). No open findings in trading, funding or sign-in.

**Checked on the live server** (scripts against the VM, not through a browser)

- A trade reaches the live ticker about 2.3 seconds after it confirms.
- A new notification reaches the wallet's open page in about 80 ms.
- Mark-read clears what the bell showed and anything older, and leaves a note that arrived
  afterwards unread.
- The RPC proxy allows the app's own position scan and refuses a full program dump.
- `/api/follows`, `/api/bookmarks`, `/api/notifications` answer; anonymous comments are refused.

**Not yet clicked through in a browser** (do these first, in this order)

1. The bell: toasts, unread count, mark read (section 4).
2. Tail between two wallets, both notifications (section 5).
3. Commenting with a wallet and no X login (section 8).
4. Search, the profile page and saved traders (sections 6 and 7).
5. The "Create a wallet with X" path (section 1).
6. Logged calls and creator scorecards, and fast market presets in create (sections 10 and 11).
7. The house market maker seeding new pre-markets (section 11).

## What you need

- **Two wallets in two browsers** for the social features (tail, follow, bet against you). For
  example Phantom in Chrome as **Wallet A** and Phantom in a second Chrome profile, or a private
  window with Solflare, as **Wallet B**. Both set to Solana **devnet** (in Phantom: Settings,
  Developer settings, Testnet mode; menu names are from memory, unverified).
- **An X account** for listing calls, showing your handle and the admin pages. Admin needs your
  handle in `ADMIN_X_HANDLES` in the API's `.env`.
- For section 3 only: this repo on your laptop with `services/keeper/.env` and the `keys/` folder
  (both already there). The script talks to Solana directly, and the live site picks the market up
  from the chain.

## 1. Wallet and funds

1. Open https://vouchbook.space in browser A and press **Connect wallet** (on a phone the button
   reads **Connect**).
   - Expect: a dialog listing the wallets it detects, and "Create a wallet with X" for people
     with no extension.
2. Connect Phantom.
   - Expect: the wallet funds itself within a few seconds: about 1,000 mUSDC and a little SOL
     for fees.
   - Expect: a toast in the **bottom left**, "+1,000 mUSDC, Test mUSDC from the faucet landed in
     your wallet", and a **1** on the bell next to the wallet button.
3. Open the wallet menu (the button with your balance).
   - Expect: balance, an "i" next to mUSDC explaining it, **Profile** and **Portfolio** tiles,
     **Get test funds**, and Disconnect.
4. Repeat in browser B with Wallet B.
5. Optional: in a third browser with no extension, use **Create a wallet with X**. Expect it to
   sign you in with X and make a funded devnet wallet. (Not yet tested end to end; tell me if it
   breaks.)

## 2. Find your way around

- Header: **Markets, Leaderboard, Create, Docs**, then Search, the bell, Connect X and the wallet.
  The light or dark switch is in the footer.
- Homepage: the live ticker under the hero, then **On the floor** (every trade as it lands, with
  Tail), **Sharpest traders** and **Settles within a day**.
- Hover or tap any small **i** for a one or two line explanation: market phases, Back and Fade,
  the fee, The room, Resolution, leaderboard columns.
- Footer: Telegram group link. Also on the homepage and the feedback page.

## 3. Make a short market to play with

Listed markets run for hours. This one runs about 15 minutes so you can see every phase. Read the
SOL price first:

```bash
curl -s "https://api.vouchbook.space/api/pool?network=solana&pool=Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE" | grep -o '"priceUsd":[0-9.]*'
```

Then open the market from the repo (set `--above` about $10 under the price for a near-certain
Yes, or near the price for a coin flip):

```bash
cd services/keeper && bun run take:new \
  --handle @backtake_demo --post https://x.com/backtake_demo/status/1 \
  --quote "SOL stays above 45 for the next 15 minutes" \
  --asset SOL --pool Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE --above 45 \
  --deadline +15m --challenge-mins 3 --window-secs 60
```

- Expect: it prints the market id and its timeline: pre-market to about +3 min, trading to about
  +14 min, deadline +15 min (UTC).
- Within a minute it shows on https://vouchbook.space/markets as **Pre-market**, with no refresh.
- It is public on the live site. When you are done, hide it in **Admin, Markets** (it stays on
  chain and still resolves).

## 4. Pre-market, notifications and The room

1. **Wallet A:** open the market and **Back** it with 20 mUSDC.
   - Expect: the order in the market's **Activity** tab within about 2 seconds, and on the
     homepage ticker and **On the floor**.
   - Expect: Wallet A under **Backing** in **The room**, below the post.
   - Expect no new token in the wallet: a pre-market order lives inside the market, not as a
     token.
2. **Wallet B:** on the same market, **Fade** it with 10 mUSDC.
   - Expect in **browser A**, within a couple of seconds and without a refresh: a toast in the
     bottom left, "Someone bet against you", and the bell count goes up.
   - Expect: Wallet B under **Fading** in The room.
3. **Wallet A:** open the bell.
   - Expect: the note at the top with a dot, the count clears, and a reload keeps it cleared.
   - Expect: a second bet from Wallet B within 30 minutes does **not** notify again (one "bet
     against you" per market per half hour).

If you skip step 2, the market is **Refunded** at the end of the pre-market (one side empty), and
the bell says so. That path is worth trying once. A second side can also come from the repo:
`cd services/keeper && bun run dev:commit <marketId> fader no 10`.

## 5. Tail

1. **Wallet B:** on the homepage floor, the ticker, or the market's Activity tab, find Wallet A's
   bet and press **Tail**.
   - Expect: the market opens with the trade panel on the same side and amount, and a note
     "Tailing <Wallet A>". Nothing is placed until you press the button.
   - Expect: no Tail button on your own bets.
2. Change the amount if you like, then place it.
   - Expect in **browser B**: "You tailed <Wallet A>" in the bell.
   - Expect in **browser A**: a toast "<Wallet B> tailed your bet".
3. Place a second trade from the same panel. Expect **no** second tail notification: only the
   first trade from a Tail link counts.

## 6. Handles, trader pages, follow and save

1. **Browser A:** press **Connect X** in the header and sign in. Open the wallet menu and turn on
   **Show @yourhandle on my trades** (a browser wallet asks you to sign a message; no
   transaction).
   - Expect: within a few seconds your trades on the floor, ticker and Activity show your
     handle and X photo instead of the address.
2. Click your name anywhere (floor, leaderboard, Activity) to open your **trader page**
   (`/trader/@yourhandle`).
   - Expect: P&L, win rate, markets, rank, coins you trade with live CoinGecko prices, finished
     markets and recent activity.
   - Expect: clicking the address copies it; **Solscan** is a separate link. Nothing on the
     leaderboard sends you to Solscan.
3. **Browser B:** open Wallet A's trader page. Press **Follow**, and the **bookmark** icon next to
   it.
   - Expect: "Their bets show up in your bell" under the buttons.
4. **Wallet A:** place any bet.
   - Expect in **browser B**: "<Wallet A> backed SOL" in the bell. Clicking it opens the market
     with a Tail already set up.

## 7. Profile and search

1. **Browser B:** wallet menu, **Profile** (or go to `/me`).
   - Expect: your balance, P&L, rank, **Following** with Wallet A, **Saved traders** with
     Wallet A, and **Recently** with your notifications.
   - Expect: Unfollow and Remove work, and the page does not flash back to "Loading" when a new
     notification arrives.
2. Press **Cmd+K** (Ctrl+K on Windows), or the search box in the header.
   - Try `SOL`, a creator's handle, `#<marketId>`, a trader's handle, and a pasted wallet
     address.
   - Expect: Markets, Traders and Creators groups. Arrow keys move, Enter opens what is
     highlighted. A pasted wallet opens its trader page. Hidden markets never show.

## 8. Comments

1. **Browser B, not signed in with X:** on the market's **Comments** tab.
   - Expect: "Log in with X" and "Connect wallet" choices. With the wallet already connected,
     "Posting as <Wallet B>".
2. Post a comment. Expect the wallet to ask you to sign a message once (no transaction), then the
   comment appears under Wallet B's name or handle, linking to its trader page.
3. Like it and reply. Expect no further signature for an hour.
4. **Browser A, signed in with X:** comment. Expect it to post as your X handle with no wallet
   prompt.

## 9. Live trading, resolution and claims

About 15 seconds after the pre-market ends, the keeper opens the live market.

1. Expect the status to change to **Live** with no refresh, and a "A market you hold is live" note
   in both bells.
2. **Wallet A:** Back with 5 mUSDC. On a live market this buys shares.
   - Expect: a new token in the wallet (Phantom may list it as unknown), the chance moves, and
     **Your position** shows the shares with a **Sell** button.
3. Sell part of it. Expect mUSDC back, less the 2% fee, and a "+x mUSDC, Shares sold" note.
4. After the deadline (trading stops a minute before it), the keeper resolves within about 90
   seconds.
   - Expect: the page turns into a **receipt**: resolution price, **CALLED IT** or **MISSED**, and
     the CoinGecko evidence link. A "Resolved Yes" or "Resolved No" note in both bells.
   - Expect for the winner: a "You won ... Claim it" popup bottom right and a green "... mUSDC to
     claim" badge in the header. Press **Claim**. Expect mUSDC up, the badge gone, and a
     "+x mUSDC, Winnings claimed" note.
   - An X wallet claims on its own within a minute.
5. Scores, within a minute: the leaderboard, the creator page `/creator/backtake_demo`, both
   trader pages and `/portfolio` all reflect the result. Backers won and Faders won on the
   creator row sum to about zero.

## 10. Create a market from an X post

1. **Create** (sign in with X): paste a post link.
   - Expect: the creator's words filled in with a byte counter (the limit is 280 bytes; emoji
     count as up to 4). A post with emoji over the limit is trimmed with "…", not refused.
2. Pick a token and fill in the terms. Next to **Deadline**, try a fast preset (**2h**, **4h**,
   **12h**, **24h**).
   - Expect: deadline set that far ahead, pre-market 10 minutes, minimum to go live 10 mUSDC.
   - Expect: clicking the "Deadline" caption focuses the date box and does not press a preset.
3. Submit. Expect "waiting for review". On someone else's post, the form says you are listing it
   and the creator has not confirmed it.
4. After it is approved and opens, a fast market shows a **Fast** label on its card and under the
   **Fast** filter on Markets, and in **Settles within a day** on the homepage.

## 11. Admin

At https://vouchbook.space/admin (your X handle must be in `ADMIN_X_HANDLES`):

1. **Queue:** approve the request from section 10. Expect the keeper to open it on chain within
   about 15 seconds, and the request to move to **Decided**.
2. **Overview:** "Keeper online".
3. **Markets:** hide your test market from section 3 with a reason. Expect it gone from Markets,
   the homepage, search and the leaderboard, while its page still opens with "Removed from
   listings".
4. **Logged calls:**
   - Go to https://vouchbook.space/log and paste a post with a price call, for example
     `https://x.com/alicharts/status/2086496309767237941` ("SOLANA BREAKOUT. TARGET $100").
     Expect the post to show and the form to fill in SOL, "hits", 100 and the price when posted.
   - Pick a deadline (a past one is fine) and press **Log this call**. Sign the message if you are
     on a wallet.
   - In admin, **Logged calls** shows it. Approve it (or **Approve as a joke**).
   - Expect it on https://vouchbook.space/creator/alicharts under **Called on X** within 30
     seconds, scored within about 2 minutes if the deadline has passed or the price already got
     there. The hit rate appears from 3 scored calls, with a **Share scorecard** link.
5. **House market maker:** create or approve a new market. Expect, within about 15 seconds of it
   opening, a pre-market order on each side from a wallet shown as **House** (20 to 60 mUSDC split
   by the house's odds). It is not on the leaderboard, the trade ticker or anyone's notifications,
   and has no Tail button.

## 12. Uptime alert (optional)

GCP checks `https://api.vouchbook.space/health` and the website every few minutes and emails
you when either fails. To see one fire, stop the API on the VM for 10 minutes
(`sudo systemctl stop vouchbook-api`), wait for the email, then start it again. This takes the
live site's data down for everyone, so only do it when nobody is using it.

## Running everything on your laptop instead

```bash
bun run infra:up      # Postgres, ClickHouse, Valkey, Redpanda in OrbStack
bun run migrate       # safe to re-run
bun run dev           # api :4000, indexer, projector, web :3000
bun run dev:keeper    # the keeper, only if no deployed keeper is running
```

Check it is up:

```bash
curl -s -o /dev/null -w "%{http_code}\n" localhost:3000/          # expect 200
curl -s localhost:4000/api/markets | head -c 200                  # expect {"markets":[{"id":...
tail -2 services/keeper/keeper.log                                # expect "keeper up: curator ..."
```

Then follow sections 1 to 11 on http://localhost:3000, and read prices from `localhost:4000`
instead of `api.vouchbook.space`. Live updates need `NEXT_PUBLIC_API_WS_URL` in
`apps/web/.env.local` set to `ws://localhost:4000/ws`. Note that the VM's keeper also runs
against the same devnet programs, so a market you open locally may be launched or resolved by
either keeper.

## Behind the scenes (optional)

What the pipeline recorded for a market, on the VM (`ssh` in, then):

```bash
curl -s "localhost:4000/api/activity?takeId=<id>" | head -c 600
P=$(sudo docker ps -qf name=postgres)
sudo docker exec $P psql -U vouch -d vouchbook -c \
  "select wallet, premarket_yes, premarket_no, yes_shares, no_shares from positions where take_id = <id>"
sudo docker exec $P psql -U vouch -d vouchbook -c \
  "select wallet, kind, title, read_at is not null as read from notifications order by id desc limit 10"
```

Expect every order, buy, sell and claim you made, once each. Postgres stores amounts in millionths
of a mUSDC (50000000 is 50 mUSDC).

## If something looks wrong

- **Nothing updates live:** reload once. If it still does not, check https://api.vouchbook.space/health.
- **A trade never appears:** the indexer or projector is down (`systemctl status vouchbook-indexer
  vouchbook-projector` on the VM).
- **The market never goes live or resolves:** `journalctl -u vouchbook-keeper -n 50` on the VM.
- **No notification:** check the wallet you are looking at is the one that traded, and that the
  market is not hidden (hidden markets send no notes).
- **Slow:** trades and balances read Solana through Helius in the US, about half a second per
  call, so a trade takes a few seconds end to end. Pages that only read our API should feel
  quick.
- Note the time, the market id, the wallet and what you clicked, and send them to me.
