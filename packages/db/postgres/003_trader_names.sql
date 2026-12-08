-- Traders who chose to show their X handle on their trades instead of a wallet address. A row is the
-- opt-in: deleting it hides the handle again. Written only after the wallet was proven to be theirs.
CREATE TABLE IF NOT EXISTS trader_names (
  wallet      text PRIMARY KEY,
  x_handle    text NOT NULL,
  x_id        text NOT NULL,
  avatar      text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS trader_names_x_id ON trader_names (x_id);
