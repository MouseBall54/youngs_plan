-- Commission and tax, in the currency of the trade. Safe to run again.
ALTER TABLE asset_transactions
  ADD COLUMN IF NOT EXISTS fee numeric NOT NULL DEFAULT 0;
