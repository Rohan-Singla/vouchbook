-- When a logged call was approved or rejected, for the admin's "decided lately" list.
ALTER TABLE calls ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;
