-- The radar is gone: calls are now logged by people (paste a post, an admin approves).
DROP TABLE IF EXISTS radar_calls;
DROP TABLE IF EXISTS radar_creators;

-- Price calls creators made on X, logged by anyone and approved by an admin, then scored against
-- CoinGecko once the deadline passes. They feed each creator's public scorecard; no market needed.
CREATE TABLE IF NOT EXISTS calls (
  id          bigserial PRIMARY KEY,
  post_id     text NOT NULL UNIQUE,
  handle      text NOT NULL,
  url         text NOT NULL,
  text        text NOT NULL,
  posted_at   bigint NOT NULL,
  asset       text NOT NULL,
  coin_id     text NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('hit-high', 'hit-low', 'above', 'below')),
  target      double precision NOT NULL CHECK (target > 0),
  deadline_ts bigint NOT NULL,
  price_then  double precision,
  -- 'joke' calls stay on the record but out of the hit rate: a shitpost is not a forecast.
  tone        text NOT NULL DEFAULT 'serious' CHECK (tone IN ('serious', 'joke')),
  logged_by   text NOT NULL,
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewed_by text,
  result      text CHECK (result IN ('hit', 'miss')),
  -- The price that settled it: the high or low that touched, else the close at the deadline.
  price_end   double precision,
  scored_at   timestamptz,
  score_error text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS calls_handle ON calls (lower(handle), posted_at DESC);
CREATE INDEX IF NOT EXISTS calls_unscored ON calls (deadline_ts) WHERE status = 'approved' AND result IS NULL;
