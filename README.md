# Back the Take

Creators make price calls on X every day. Back the Take turns a call into a market the creator
has to stand behind: the creator backs their own take with a stake, followers back it or fade it,
and the pot becomes a live pm-AMM market until the deadline. A CoinGecko price settles it, and the
take keeps a permanent on-chain receipt: who called it, who took each side, and what happened.

Built on Solana devnet for the Solana Perps and Prediction Markets hackathon and the CoinGecko
Long Tail hackathon.

## How a take works

```
challenge ──────────> live market ──────────> settlement window ──> deadline ──> settled
creator backs,        pot becomes pm-AMM      trading closed;        CoinGecko   winners
followers back/fade   liquidity; anyone       mean of 1-minute       price       claim
(stakes set odds)     trades until window     closes is the price    recorded
```

1. **Terms first.** Before anyone stakes, the take's terms (asset, CoinGecko pool, threshold,
   deadline, settlement rule) and the creator's words are written to the `take_registry` program,
   with a sha256 of the canonical terms. Editing or deleting the post changes nothing.
2. **Challenge.** A pm-AMM **bet vault** collects stakes on both sides. Stakes set the opening
   odds. If nobody takes the other side, everyone is refunded.
3. **Live market.** When the challenge closes, the keeper launches the vault: part of the pot
   becomes AMM liquidity and anyone can trade the creator's odds.
4. **Settlement.** Trading closes when the settlement window opens. After the deadline the
   resolver reads the pool's 1-minute candles from the CoinGecko API, records the price and a hash
   of the raw response on-chain, and the registry program derives YES or NO from them.
5. **Receipt.** The take page becomes a receipt with the settlement price, evidence link and a
   share-to-X button.

## What is on-chain

| Piece | Program | Ours? |
|---|---|---|
| Stakes, odds, live AMM, payouts, refunds, void | pm-AMM `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` (bet vaults) | no, integrated |
| Terms, source post, creator quote, resolution evidence | `take_registry` `6DEH1jQgr5ZN2Wm11E4r99JFEVQsVQPkst5mmHSTbsgb` | yes (Anchor 1.2, sBPF v3) |

## Why CoinGecko

Creators on X mostly call long-tail tokens, not just SOL and BTC. CoinGecko's on-chain DEX data
covers any token with a pool, so a take can be "$TOKEN above X" for tokens no oracle lists. The
settlement rule is a 5-minute mean of a named pool's 1-minute closes, which makes a single trade
at the deadline unable to flip the outcome on a thin pool.

## Trust model, stated plainly

The resolver is a disclosed signing key run by the keeper. It cannot record a price and an
outcome that disagree (the program computes the outcome), and it publishes the evidence hash and
URL, but it is still trusted to report the price honestly. If it never resolves, the bet vault's
void path refunds every stake after a grace period.

## Repo

```
programs/take_registry/   Anchor program (Rust)
services/keeper/          keeper loop, take:new CLI, CoinGecko price adapter (TypeScript)
packages/shared/          program IDs, exact price encoding, canonical terms hash, IDL
apps/web/                 Next.js app (TypeScript): feed, take page, slip, receipts
spikes/bet-vault/         the first end-to-end devnet run of a bet vault
ARCHITECTURE.md           design and the decisions behind it
```

## Run it

```bash
pnpm install

# keeper: needs keys/curator.json (devnet SOL) and COINGECKO_API_KEY in services/keeper/.env
pnpm --filter @backtake/keeper start

# open a take
pnpm --filter @backtake/keeper take:new --handle @someone --post https://x.com/... \
  --quote "SOL closes above 67.5 tomorrow" --asset SOL \
  --pool Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE --above 67.5 \
  --deadline 2026-12-06T00:00Z --challenge-mins 60

# web: COINGECKO_API_KEY and SPONSOR_SECRET in apps/web/.env.local
pnpm --filter @backtake/web dev
```

Building the program needs Anchor 1.2.2 and Agave 4.4.2 (devnet only accepts sBPF v3 for new
deployments): `source scripts/toolchain.sh && anchor build`.

Visitors get a devnet burner wallet funded with play money on first visit, so there is nothing to
install.

Data by CoinGecko API.
