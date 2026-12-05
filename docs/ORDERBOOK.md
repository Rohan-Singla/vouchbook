# Order book: design (branch `orderbook`)

Replaces pm-AMM with a Polymarket-style hybrid exchange: an operator matches signed orders off
chain, and our `vouch_exchange` program settles every match on chain. The operator can choose which
orders to match and in what order, but it cannot trade for anyone or at a worse price than they
signed. This is the model of Polymarket's CTF Exchange (`Polymarket/ctf-exchange`, docs/Overview.md).

## Money

- **Deposit once.** A trader deposits mUSDC into the exchange program. Orders are then signed
  messages, not transactions, so placing and cancelling orders costs no fee and needs no
  confirmation beyond the signature. Withdraw any time.
- **Balances live in the program**, not in our database: a `User` account (free mUSDC) and one
  `Position` per market (Yes and No shares). The program holds all mUSDC in one vault; our
  services cannot move it except by settling orders users signed.
- **1 Yes + 1 No = 1 mUSDC**, always. Every outstanding pair is backed by 1 mUSDC in the vault.

## Matching (the three Polymarket cases)

| Case | Orders | What moves |
| -- | -- | -- |
| Normal | a buy and a sell of the same outcome | shares one way, mUSDC the other |
| Mint | a buy of Yes and a buy of No | both pay (Yes price + No price = 1), a new pair is created |
| Merge | a sell of Yes and a sell of No | the pair is destroyed, both are paid |

The operator picks the execution price; the program checks it is within both orders' limits.

## Orders

An order is text the wallet shows and signs, for example:

```
Vouchbook order
market 9xQ...
buy 10.000000 yes at 0.6200
nonce 1796500000123 expires 1796503600
```

`settle` carries the two orders, the transaction carries one Ed25519 signature check per order,
and the program rebuilds each text from the order fields and requires a matching verified
signature. Fills are tracked per order (`["order", owner, nonce]`), so an order can fill in parts
and never more than its size. Cancelling is free off chain (the matcher drops it) or final on chain
(`cancel_order`).

## Lifecycle

1. **Listed.** The keeper creates the exchange `Market` and registers the take. The registry now
   accepts a market owned by `vouch_exchange` as well as a pm-AMM bet vault.
2. **Pre-market = opening auction.** Backers buy the creator's side, faders buy the other. Orders
   only rest. When the pre-market ends, the matcher finds the one price that matches the most, and
   if the matched amount reaches the creator's minimum to go live, settles every match at that
   price (all Mint) and opens the market. Otherwise nothing is settled: there is nothing to refund
   because no money moved, and the take is marked Refunded.
3. **Live.** A normal order book. A house market-maker bot quotes both sides on devnet.
4. **Trading ends** at `deadline - resolution window`, as today.
5. **Resolved.** The keeper records the CoinGecko result in the registry as today; anyone can then
   call `resolve_market`, and holders `redeem`: 1 mUSDC per winning share. A void market pays 0.5
   per share.

## Fees

Live trades pay **2%** of the taker's notional. Auction fills pay nothing (a reason to join the
pre-market).

| Share | Goes to |
| -- | -- |
| 1% | Vouchbook (platform; referrals come out of this later) |
| 0.5% | the creator if the call is right, else pre-market winners |
| 0.5% | pre-market winners |

Pre-market winners split their part pro-rata to the winning shares they bought in the auction.
The creator claims with the wallet linked to the take on chain.
