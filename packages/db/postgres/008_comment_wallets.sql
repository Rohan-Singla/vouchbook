-- Comments and likes without an X login: a browser wallet proves itself with a signed message.
-- For those comments `handle` holds the wallet address too, so likes and replies key on it as before.
ALTER TABLE comments ADD COLUMN IF NOT EXISTS wallet text;
