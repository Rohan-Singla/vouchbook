-- Minimum pre-market total (mUSDC) the creator chose: below it the market does not launch and every
-- order is refunded. Older submissions keep the fixed 2 mUSDC they were opened with.
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS min_total integer NOT NULL DEFAULT 2;
