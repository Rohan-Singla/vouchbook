-- Call radar: creators whose public X posts are scanned for price calls, and the calls found, for a
-- reviewer to turn into markets. Seeded with every creator who already has a market.
CREATE TABLE IF NOT EXISTS radar_creators (
  handle           text PRIMARY KEY,
  added_at         timestamptz NOT NULL DEFAULT now(),
  last_checked_at  timestamptz
);
INSERT INTO radar_creators (handle) SELECT DISTINCT creator_handle FROM markets WHERE creator_handle IS NOT NULL ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS radar_calls (
  post_id     text PRIMARY KEY,
  handle      text NOT NULL,
  url         text NOT NULL,
  text        text NOT NULL,
  posted_at   timestamptz NOT NULL,
  likes       integer NOT NULL DEFAULT 0,
  asset       text NOT NULL,
  coin_id     text,
  target      text NOT NULL,
  price_then  double precision,
  kind        text NOT NULL,             -- hit-high, hit-low, above, below
  horizon     text,                      -- the words that set the time frame, as written
  deadline_ts bigint,                    -- our reading of that time frame, null when none was given
  status      text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'dismissed', 'used')),
  found_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS radar_calls_new ON radar_calls (status, posted_at DESC);
