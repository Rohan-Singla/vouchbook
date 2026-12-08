-- In-app notifications replace browser push: the push tables go, and each wallet gets a feed of
-- what happened to it, written by the projector from chain events.
DROP TABLE IF EXISTS push_follows;
DROP TABLE IF EXISTS push_subs;

CREATE TABLE IF NOT EXISTS notifications (
  id          bigserial PRIMARY KEY,
  wallet      text NOT NULL,             -- who it is for
  kind        text NOT NULL,             -- received, resolved, tailed, you-tailed, follow-bet, against
  title       text NOT NULL,
  body        text NOT NULL,
  url         text NOT NULL,
  actor       text,                      -- the other trader's wallet, for their face
  take_id     bigint,
  event_id    text,                      -- the chain event behind it, so a replay writes nothing twice
  created_at  timestamptz NOT NULL DEFAULT now(),
  read_at     timestamptz
);
CREATE INDEX IF NOT EXISTS notifications_wallet ON notifications (wallet, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS notifications_once ON notifications (wallet, kind, event_id) WHERE event_id IS NOT NULL;

-- Who follows whom, by wallet.
CREATE TABLE IF NOT EXISTS follows (
  follower    text NOT NULL,
  wallet      text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (follower, wallet)
);
CREATE INDEX IF NOT EXISTS follows_wallet ON follows (wallet);

-- A trade placed from a Tail link, matched to its chain event by signature and signer.
CREATE TABLE IF NOT EXISTS tails (
  sig         text PRIMARY KEY,
  wallet      text NOT NULL,
  tailed      text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
