-- When the house last sent a seed or claim for a market, so retries wait for the last one to land.
ALTER TABLE house_seeds ADD COLUMN IF NOT EXISTS tried_at timestamptz NOT NULL DEFAULT now();

-- The house is liquidity, not trading: the projector no longer counts its orders in a market's
-- volume and trades. Take out what it already counted, from the house's indexed positions.
UPDATE markets m SET
  volume_usdc = greatest(0, m.volume_usdc - (p.premarket_yes + p.premarket_no) / 1e6),
  trades = greatest(0, m.trades - ((p.premarket_yes > 0)::int + (p.premarket_no > 0)::int))
FROM positions p
WHERE p.take_id = m.take_id AND p.wallet = 'DVBbSYxMxaKs6zhyMjQP7RQ5pYmvpAj6or2ktDwhb4cc';
