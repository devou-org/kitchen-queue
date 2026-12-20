-- Add per-restaurant customizable bill footer message
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS bill_footer_message TEXT;

