-- Traders a wallet saved to come back to. Unlike a follow, a bookmark sends no notifications.
CREATE TABLE IF NOT EXISTS bookmarks (
  owner       text NOT NULL,
  wallet      text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner, wallet)
);
