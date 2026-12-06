# Vouchbook: pm-AMM vs order book

Two versions of the same product exist side by side:

| | **pm-AMM version** | **Order-book version** |
| -- | -- | -- |
| Branch | `master` | `orderbook` |
| Where it runs | Live at backtaker.vercel.app | Locally only (this laptop) |
| How trading works | Every trade is a swap against an on-chain pool | Orders are signed off chain, matched by our server, settled on chain |
| Like | Uniswap for Yes/No shares | Polymarket |

Everything that is not about trading is the same in both: listing a call from X, the review step,
the `take_registry` program that locks the terms on chain, CoinGecko resolution, the scorecards,
and the indexer, projector and Postgres/ClickHouse pipeline behind the pages.

---

## 1. The pm-AMM version (master)

### The idea

There is no other trader on the other side of your trade. You trade with a **pool**: a program
holding Yes and No reserves that quotes a price from a formula. Buy Yes and the pool sells you Yes,
the Yes price goes up. The pool is always there, so you can always trade, at some price.

pm-AMM is an AMM built for prediction markets by another team (program
`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`). Its liquidity shrinks as the deadline approaches,
so prices can move to 0 or 1 near the end. We do not own that program.

### Lifecycle

```
pre-market (bet vault)           launch                 live (pm-AMM market)          resolved
backers and faders deposit  ──>  the vault's money  ──> anyone swaps mUSDC for   ──>  winners claim
into a vault; the split          seeds the pool at      Yes/No tokens; every swap     1 mUSDC per
between sides sets the odds      the opening odds       moves the price               winning token
```

If the pre-market missed the creator's minimum, one side was empty, or the odds fell outside
1% to 99%, everyone was refunded.

### What is where

```
 BROWSER                          OFF CHAIN                        ON CHAIN
 every buy/sell is your  ───────────────────────────────────────>  pm-AMM: pool reserves, prices,
 own transaction                                                    Yes/No as SPL tokens
                                  KEEPER: launch, resolve  ──────>  take_registry + pm-AMM
                                  INDEXER/PROJECTOR <── reads transactions back for the pages
```

**On chain:** all trading, all money, all prices. **Off chain:** only things that make the pages
nice (history, scorecards) and the keeper that opens and resolves markets.

### Pros

- **Nothing to trust for trading.** Every trade is your own transaction against a public program.
  Nobody can delay, skip or front-run you from our side, because we are not in the path.
- **Always a price.** The pool quotes at any moment, even if no one else is around.
- **Shares are real tokens.** Yes and No are SPL tokens in your wallet, visible in Phantom and
  movable like any token.
- **No deposit step.** Connect, buy.
- **Fewer moving parts for us.** No matcher service to keep running; if our servers are down,
  people can still trade directly against the program.
- **Qualifies for the pm-AMM bounty**, which requires pm-AMM.
- **Already deployed and tested by the public** for days.

### Cons

- **Price moves with your order size (slippage).** A big buy pays more for its last share than its
  first. Thin pools make this worse.
- **Heavy on chain.** A swap costs about **530k compute units**. Solana allows about 12M compute
  units of writes to one account per block, and every swap on a market writes that market's pool,
  so one market tops out around **22 trades per block, roughly 55 per second**. Every trader pays a
  network fee per trade.
- **Every action is a wallet transaction**, so a pop-up and a fee for every buy and sell.
- **The pre-market is a pool, not a price.** Early money decides the opening odds by its split, and
  refunds have more edge cases (one-sided, odds outside 1% to 99%).
- **We do not own the trading program.** Features like the creator fee could not be paid on chain:
  it was shown on the page and planned for mainnet.
- **Liquidity is only the pre-market money.** No way for a market maker to post quotes at chosen
  prices.

---

## 2. The order-book version (orderbook)

### The idea

There is always a real person (or bot) on the other side. You say "I will buy 10 Yes at 70 cents"
and that order waits on a book until someone is willing to sell at that price, or you take an order
already waiting. This is how stock exchanges and Polymarket work.

The trick that makes it fast and cheap: **the order is a message your wallet signs, not a
transaction.** Our matcher collects signed orders, pairs them off chain in milliseconds, and sends
each matched pair to our own Solana program (`vouch_exchange`). The program checks both signatures
before it moves anything, so the matcher can only do what you signed.

### Lifecycle

```
pre-market (opening auction)          live (order book)                     resolved
buy orders collect; when it ends ──>  anyone buys or sells Yes/No at   ──>  resolve_market reads the
one price fills every crossing        any price; Yes and No traders         registry; winners redeem
order (most volume matched)           share one book                        1 mUSDC a share
```

If the auction fills less than the creator's minimum, **no order fills and no money moves**.
A void market pays 0.5 mUSDC per share.

### What is where

```
 BROWSER (wallet)               OFF CHAIN (our servers)                ON CHAIN (Solana)
 deposit mUSDC once  ───────────────────────────────────────────────>  vouch_exchange: vault, your balance
 sign an order ──> API ──> MATCHER: book in memory, checks signature
   (no transaction)        and funds, matches by price then time
                           ──── settle_match (one tx per match) ───>  vouch_exchange: checks both
                                                                       signatures, moves balances/shares
 sees fill instantly <── WebSocket
                           KEEPER: CoinGecko at deadline ──────────>  take_registry, then resolve_market
 redeem / withdraw  ────────────────────────────────────────────────>  vouch_exchange: pays out
                           INDEXER/PROJECTOR <── reads transactions back for the pages
                           HOUSE MARKET MAKER: a bot quoting both sides on devnet
```

**On chain:** every balance, every share, every settlement, signature checks, payouts, fees.
**Off chain:** the order book itself (who is waiting at what price) and the decision of which
orders meet.

On-chain accounts in `vouch_exchange`:

| Account | Holds |
| -- | -- |
| Config | the one mUSDC vault, operator key, fee rate, platform fees |
| Trader (per wallet) | your free mUSDC balance |
| Market (per take) | phase, pairs outstanding, volume, fee pot, creator's cut |
| Position (per wallet per market) | your Yes and No shares |
| Fill (per order) | how much of that order has filled, and a hash of it |

### Pros

- **Better prices.** You trade at a price someone actually offered, with no formula slippage. A
  limit order never fills worse than its price.
- **Placing and cancelling orders is free and instant.** It is a signature, not a transaction.
  With the built-in wallet there is no pop-up at all.
- **Far lighter on chain.** A settlement costs about **60k to 72k compute units**, about a
  seventh of a swap, so the chain can take about **165 settlements per block per market (roughly
  400 a second)**. Settlement only reads the shared config, so **different markets settle in
  parallel** and never queue behind each other.
- **Market makers can work properly.** A bot (or a person) can quote both sides at chosen prices,
  which is how real liquidity arrives.
- **One book for Yes and No.** A Yes buyer can be matched with a No buyer (they mint a pair
  together), so liquidity is not split in two.
- **A fair opening.** The auction gives every pre-market buyer the same price, instead of the
  first money setting the odds.
- **We own the program, so the creator fee is paid on chain:** 0.5% of live volume to the creator
  when the call is right, the rest to pre-market winners.
- **Funds stay safe without trusting us.** The program refuses any order nobody signed, any worse
  price, any overfill. You can always cancel on chain and withdraw your balance yourself.
- **The stronger technical story** for judges: Polymarket-style exchange, built on Solana, with
  signature checks done inside the program.

### Cons

- **You trust us for liveness.** The matcher could be down, slow, or (in theory) skip or reorder
  orders. It cannot steal, but if it stops, nobody can trade until it is back.
- **Only our key can void a market.** If our keys disappeared for good, open positions could not be
  redeemed (free balances could still be withdrawn). With pm-AMM the program could refund without us.
- **Real throughput today is far below the on-chain ceiling.** The matcher sends one market's
  settlements one at a time and waits for each confirmation, about **1.6 seconds apart**, so a
  busy market settles about **0.6 trades a second**. You still see your fill instantly, but the
  chain lags behind in a burst. Sending several at once ("in-flight" settlement) fixes this; it is
  not built yet.
- **A deposit step** before the first trade.
- **Shares are not tokens.** They live in your Position account inside the exchange, so they do not
  show in your wallet and cannot be sent elsewhere.
- **A fill can be undone.** If settlement fails (for example someone withdrew in those few seconds),
  the fill shown on screen is reversed.
- **Thin without a market maker.** A quiet market has an empty book. On devnet our house bot quotes
  every live market; on mainnet someone has to provide that liquidity.
- **We pay every settlement's network fee.** Free on devnet; a real cost on mainnet that grows
  with volume.
- **The 2% fee is not inside the signed order.** The admin can change it (up to 10%). The page shows
  it before you sign.
- **New and unaudited.** About 800 lines of program written in a day, tested on devnet only.
- **Not deployed.** It runs on this laptop; going public needs the matcher hosted.
- **Not eligible for the pm-AMM bounty.**

---

## 3. Side by side

| | pm-AMM (master) | Order book (orderbook) |
| -- | -- | -- |
| Who is on the other side | A pool (formula) | Another trader or the house bot |
| Price you get | Moves with your size | The price on the book, or better |
| Placing an order | A transaction, a fee, a pop-up | A signed message, free, no pop-up (built-in wallet) |
| Matching | On chain, inside the swap | Off chain, our matcher, milliseconds |
| Settlement | Same transaction | Our matcher sends `settle_match`, about a second later |
| Compute per trade | about 530k | about 60k to 72k |
| On-chain ceiling per market | about 55 trades a second | about 400 a second |
| Real throughput today | about 55 a second (users send in parallel) | about 0.6 a second (sequential settlement, fixable) |
| Markets interfere with each other | No | No (fixed today: settlement no longer writes shared state) |
| Your shares | SPL tokens in your wallet | Balances inside the exchange |
| Funds | Your wallet, swap by swap | Deposited once into the exchange vault |
| Can we stop your trading | No | Yes (we cannot take funds; you can cancel and withdraw) |
| Pre-market | A pool; the money split sets the odds | An auction; one price for everyone |
| Creator fee | Shown, not paid | Paid on chain |
| Market makers | Cannot post quotes | Can quote at any price |
| Who owns the trading program | Another team | Us |
| Pieces we run | API, keeper, indexer, projector | Same, plus the matcher and house market maker |
| Status | Live, deployed | Local, devnet program upgraded and tested |

---

## 4. Which to submit

**For the pm-AMM bounty:** only master qualifies.

**For the main track and CoinGecko:** the order book is the more impressive build and matches how
the leading prediction market works, but it is newer and only runs locally. The suggestion was to
submit it only if it passes three checks by Monday 7 Dec evening:

1. A real trade works in the browser (deposit, buy, sell, cancel).
2. In-flight settlement is built and a devnet burst test shows the throughput.
3. It is deployed publicly with the matcher hosted.

If any of those slips, submit master, which is live and proven. Whether one team may submit
different branches to different tracks is **unverified**: check the hackathon rules.

---

## 5. Words used above

- **AMM (automated market maker):** a program that always quotes a price from a formula and trades
  against its own reserves.
- **Order book:** a list of waiting buy and sell orders at chosen prices.
- **Matcher / operator:** our server that pairs orders and submits the pairs on chain.
- **Settlement:** the on-chain transaction that actually moves money and shares for a matched pair.
- **Slippage:** paying a worse average price because your own order moved the price.
- **Compute units (CU):** Solana's measure of how much work a transaction does; each account can
  absorb only so much per block (about 12M), which caps how fast one market can trade.
- **Mint / merge:** a Yes buyer and a No buyer together create a Yes+No pair from 1 mUSDC; a Yes
  seller and a No seller together destroy one and get 1 mUSDC back.
- **Opening auction:** collect orders, then fill them all at the single price that matches the most.
