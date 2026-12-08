-- How far a touch call's candles have been read without a hit, so the scorer only reads newer ones.
ALTER TABLE calls ADD COLUMN IF NOT EXISTS checked_to bigint;
