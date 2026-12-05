-- App state. The chain is the truth for terms and money; these tables are our own records plus a
-- projection of chain state that the projector keeps current.

CREATE TABLE users (
  id          text PRIMARY KEY,            -- Privy user id (did:privy:...)
  x_handle    text,
  x_id        text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_x_handle ON users (lower(x_handle)) WHERE x_handle IS NOT NULL;

CREATE TABLE wallets (
  address     text PRIMARY KEY,
  user_id     text REFERENCES users (id) ON DELETE SET NULL,
  kind        text NOT NULL CHECK (kind IN ('privy', 'external')),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wallets_user ON wallets (user_id);

-- The post a market is on, as fetched when it was submitted. Kept so a deleted post still shows.
CREATE TABLE x_posts (
  id          text PRIMARY KEY,            -- X status id
  url         text NOT NULL,
  handle      text NOT NULL,
  text        text NOT NULL,
  data        jsonb NOT NULL,              -- full XPost snapshot (author, media, counts)
  fetched_at  timestamptz NOT NULL DEFAULT now(),
  deleted_at  timestamptz                  -- set when X stops returning it
);

CREATE TABLE submissions (
  id             text PRIMARY KEY,
  created_at     timestamptz NOT NULL DEFAULT now(),
  status         text NOT NULL CHECK (status IN ('pending', 'approved', 'listed', 'rejected', 'failed')),
  submitter      text,                     -- wallet, unsigned: only decides whose list shows it
  submitted_by   text,                     -- verified X handle
  by_creator     boolean NOT NULL DEFAULT false,
  handle         text NOT NULL,
  post           text NOT NULL,
  post_id        text REFERENCES x_posts (id),
  quote          text NOT NULL,
  asset          text NOT NULL,
  network        text NOT NULL,
  pool           text NOT NULL,
  pool_name      text NOT NULL,
  liquidity_usd  double precision NOT NULL,
  kind           text NOT NULL DEFAULT 'above',
  above          text NOT NULL,
  upper          text,
  side           text NOT NULL CHECK (side IN ('yes', 'no')),
  deadline_ts    bigint NOT NULL,
  challenge_secs integer NOT NULL,
  window_secs    integer NOT NULL,
  snapshot       jsonb NOT NULL,
  reviewed_at    timestamptz,
  reviewed_by    text,
  edits          text[] NOT NULL DEFAULT '{}',
  reason         text,
  take_id        bigint,
  error          text
);
CREATE INDEX submissions_status ON submissions (status, created_at);
CREATE INDEX submissions_submitter ON submissions (submitter);
-- One live submission per post; the creator may still claim one someone else listed (app logic).
CREATE INDEX submissions_post ON submissions (post);

-- Current state of every market, projected from chain accounts plus our own flags.
CREATE TABLE markets (
  take_id        bigint PRIMARY KEY,
  take_pda       text NOT NULL,
  bet_vault      text NOT NULL,
  market_pda     text,                     -- set once launched
  kind           text NOT NULL,
  status         text NOT NULL,            -- registry status: open, resolved, refunded, void, cancelled
  creator_handle text NOT NULL,
  creator_side   text NOT NULL,
  asset          text NOT NULL,
  post_url       text NOT NULL,
  commit_end_ts  bigint NOT NULL,
  deadline_ts    bigint NOT NULL,
  terms          jsonb NOT NULL,           -- decoded Take account
  vault          jsonb NOT NULL,           -- decoded bet vault
  market         jsonb,                    -- decoded pm-AMM market
  yes_price      double precision,         -- live Yes price, or pre-market implied odds
  back_total     double precision NOT NULL DEFAULT 0,
  fade_total     double precision NOT NULL DEFAULT 0,
  volume_usdc    double precision NOT NULL DEFAULT 0,
  trades         integer NOT NULL DEFAULT 0,
  resolution     jsonb,
  hidden_reason  text,
  featured       boolean NOT NULL DEFAULT false,
  last_slot      bigint NOT NULL DEFAULT 0,
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX markets_status ON markets (status, deadline_ts);
CREATE INDEX markets_vault ON markets (bet_vault);
CREATE INDEX markets_market ON markets (market_pda);

-- Holdings per wallet per market, summed from chain events (micro-units, 6 decimals).
CREATE TABLE positions (
  wallet         text NOT NULL,
  take_id        bigint NOT NULL,
  premarket_yes  bigint NOT NULL DEFAULT 0,
  premarket_no   bigint NOT NULL DEFAULT 0,
  yes_shares     bigint NOT NULL DEFAULT 0,
  no_shares      bigint NOT NULL DEFAULT 0,
  spent          bigint NOT NULL DEFAULT 0, -- mUSDC paid in (orders, buys)
  received       bigint NOT NULL DEFAULT 0, -- mUSDC paid out (sells, claims, refunds)
  updated_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (wallet, take_id)
);
CREATE INDEX positions_take ON positions (take_id);

-- Projector idempotency: an event id applied once, however often it is replayed.
CREATE TABLE applied_events (
  id          text PRIMARY KEY,            -- signature:ix_index
  slot        bigint NOT NULL,
  applied_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE comments (
  id          text PRIMARY KEY,
  take_id     bigint NOT NULL,
  parent_id   text REFERENCES comments (id),
  reply_to    text,
  handle      text NOT NULL,
  avatar      text,
  text        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  removed_by  text
);
CREATE INDEX comments_take ON comments (take_id, created_at);

CREATE TABLE comment_likes (
  comment_id  text NOT NULL REFERENCES comments (id) ON DELETE CASCADE,
  handle      text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (comment_id, handle)
);

CREATE TABLE hidden_markets (
  take_id     bigint PRIMARY KEY,
  reason      text NOT NULL,
  hidden_by   text NOT NULL,
  hidden_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE featured_markets (
  take_id     bigint PRIMARY KEY,
  featured_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE market_cancels (
  take_id       bigint PRIMARY KEY,
  reason        text NOT NULL,
  requested_by  text NOT NULL,
  requested_at  timestamptz NOT NULL DEFAULT now(),
  status        text NOT NULL CHECK (status IN ('pending', 'done', 'failed')),
  error         text
);

CREATE TABLE feedback (
  id          text PRIMARY KEY,
  created_at  timestamptz NOT NULL DEFAULT now(),
  kind        text NOT NULL,
  message     text NOT NULL,
  contact     text NOT NULL DEFAULT '',
  x_handle    text,
  page        text NOT NULL DEFAULT '',
  done        boolean NOT NULL DEFAULT false
);

CREATE TABLE watchlist (
  user_id     text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  take_id     bigint NOT NULL,
  added_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, take_id)
);

CREATE TABLE user_prefs (
  user_id     text PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  odds_format text NOT NULL DEFAULT 'price'
);

-- Keeper work queue: one row per open market, claimed with FOR UPDATE SKIP LOCKED and a lease.
CREATE TABLE keeper_jobs (
  take_id         bigint PRIMARY KEY,
  next_run_at     timestamptz NOT NULL DEFAULT now(),
  attempts        integer NOT NULL DEFAULT 0,
  last_error      text,
  last_observe_at timestamptz,
  lease_owner     text,
  lease_until     timestamptz,
  done            boolean NOT NULL DEFAULT false
);
CREATE INDEX keeper_jobs_due ON keeper_jobs (next_run_at) WHERE NOT done;

CREATE TABLE keeper_heartbeat (
  id      integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  seen_at timestamptz NOT NULL
);

CREATE TABLE faucet_grants (
  id        bigserial PRIMARY KEY,
  wallet    text NOT NULL,
  ip_hash   text NOT NULL,
  lamports  bigint NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX faucet_wallet ON faucet_grants (wallet, granted_at);
CREATE INDEX faucet_ip ON faucet_grants (ip_hash, granted_at);

-- Where the indexer stopped, per program address it follows.
CREATE TABLE indexer_cursor (
  address        text PRIMARY KEY,
  last_signature text,
  last_slot      bigint NOT NULL DEFAULT 0,
  updated_at     timestamptz NOT NULL DEFAULT now()
);
