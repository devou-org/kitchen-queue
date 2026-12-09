-- Add sort_order column to products table for custom menu item ordering
ALTER TABLE products
ADD COLUMN IF NOT EXISTS sort_order INTEGER DEFAULT 0;

