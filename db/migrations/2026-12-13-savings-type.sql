-- Savings and time deposits as their own asset type. Safe to run again.
ALTER TABLE asset_items
  DROP CONSTRAINT IF EXISTS asset_items_type_check,
  ADD CONSTRAINT asset_items_type_check CHECK (type IN ('stock', 'real_estate', 'cash', 'bond', 'dividend', 'savings'));
