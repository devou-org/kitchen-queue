-- Migration: Add bill_header_display column to restaurants table
-- Controls whether the ESC/POS bill top header displays BOTH logo & name, only NAME, or only LOGO.
ALTER TABLE restaurants
ADD COLUMN IF NOT EXISTS bill_header_display VARCHAR(20) DEFAULT 'BOTH';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'chk_restaurants_bill_header_display'
    ) THEN
        ALTER TABLE restaurants
        ADD CONSTRAINT chk_restaurants_bill_header_display
        CHECK (bill_header_display IN ('BOTH', 'NAME', 'LOGO'));
    END IF;
END $$;

