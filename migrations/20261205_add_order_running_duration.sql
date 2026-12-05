-- Persist total running duration (in seconds) on each order when closed
ALTER TABLE orders
ADD COLUMN IF NOT EXISTS running_duration_seconds INTEGER;

