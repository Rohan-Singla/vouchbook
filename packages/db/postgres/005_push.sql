-- Browser push: one row per subscribed browser, optionally tied to the wallet it trades with, plus
-- the traders that browser follows. A subscription the push service reports gone is deleted.
CREATE TABLE IF NOT EXISTS push_subs (
  endpoint    text PRIMARY KEY,
  p256dh      text NOT NULL,
  auth        text NOT NULL,
  wallet      text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_subs_wallet ON push_subs (wallet);

CREATE TABLE IF NOT EXISTS push_follows (
  endpoint    text NOT NULL REFERENCES push_subs (endpoint) ON DELETE CASCADE,
  wallet      text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (endpoint, wallet)
);
CREATE INDEX IF NOT EXISTS push_follows_wallet ON push_follows (wallet);
