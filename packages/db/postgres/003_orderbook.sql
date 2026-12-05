-- Order book (programs/vouch_exchange). Orders are signed off chain and rest here; the matcher
-- settles each match on chain. Shares and mUSDC are micro-units (6 decimals).

-- A take's exchange market, as the keeper opened it.
CREATE TABLE book_markets (
  take_id        bigint PRIMARY KEY,
  market         text NOT NULL,            -- exchange Market PDA
  min_total      integer NOT NULL,         -- mUSDC the opening auction must match to go live
  auction_end_ts bigint NOT NULL,
  trading_end_ts bigint NOT NULL,
  phase          text NOT NULL DEFAULT 'auction', -- auction, live, refunded, closed
  clearing_bps   integer,                  -- opening auction Yes price
  auction_pairs  bigint,                   -- pairs matched in the opening auction
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE orders (
  owner       text NOT NULL,
  nonce       numeric(20) NOT NULL,
  take_id     bigint NOT NULL,
  market      text NOT NULL,
  side        text NOT NULL,               -- buy, sell
  outcome     text NOT NULL,               -- yes, no
  price_bps   integer NOT NULL,            -- limit for the order's own outcome
  size        bigint NOT NULL,
  filled      bigint NOT NULL DEFAULT 0,
  expiry      bigint NOT NULL,
  signature   text NOT NULL,               -- base64 ed25519 over the order text
  status      text NOT NULL DEFAULT 'open', -- open, filled, cancelled, expired, failed
  seq         bigserial,                   -- time priority
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner, nonce)
);
CREATE INDEX orders_open ON orders (take_id) WHERE status = 'open';
CREATE INDEX orders_owner ON orders (owner, created_at DESC);

-- Every match, from the moment the matcher makes it until it is settled on chain.
CREATE TABLE fills (
  id            bigserial PRIMARY KEY,
  take_id       bigint NOT NULL,
  taker         text NOT NULL,
  taker_nonce   numeric(20) NOT NULL,
  maker         text NOT NULL,
  maker_nonce   numeric(20) NOT NULL,
  kind          text NOT NULL,             -- normal, mint, merge
  size          bigint NOT NULL,
  yes_price_bps integer NOT NULL,
  auction       boolean NOT NULL DEFAULT false,
  status        text NOT NULL DEFAULT 'pending', -- pending, settled, failed
  tx            text,
  error         text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  settled_at    timestamptz
);
CREATE INDEX fills_pending ON fills (id) WHERE status = 'pending';
CREATE INDEX fills_take ON fills (take_id, id DESC);

-- Exchange markets have no pm-AMM bet vault; their Market account goes in `exchange`.
ALTER TABLE markets ALTER COLUMN vault DROP NOT NULL;
ALTER TABLE markets ADD COLUMN IF NOT EXISTS exchange jsonb;
