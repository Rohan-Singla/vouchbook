-- The house's pre-market seed per market: one row per market it seeded, written before the
-- transaction so two keepers never both seed, and closed once its money is claimed back.
CREATE TABLE IF NOT EXISTS house_seeds (
  take_id     bigint PRIMARY KEY,
  yes_usdc    double precision NOT NULL,
  no_usdc     double precision NOT NULL,
  p_yes       double precision NOT NULL,   -- the house's estimate the market resolves Yes
  sig         text,
  error       text,
  attempts    integer NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  settled_at  timestamptz
);
