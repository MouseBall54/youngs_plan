-- Cash balances used to be overwritten in place. Rebuild the missing manual changes from the
-- balances saved at the time, so past cash can be derived from today's balance. Run once; it skips itself when a ledger exists.
BEGIN;

CREATE TEMP TABLE cash_adjustments ON COMMIT DROP AS
WITH saved AS (
  SELECT h.asset_id, h.valuation_date AS date, h.current_value AS value,
    LAG(h.valuation_date) OVER w AS previous_date,
    LAG(h.current_value) OVER w AS previous_value
  FROM asset_value_history h
  JOIN asset_items a ON a.id = h.asset_id
  WHERE a.type = 'cash'
  WINDOW w AS (PARTITION BY h.asset_id ORDER BY h.valuation_date)
)
SELECT s.asset_id, s.date,
  s.value - s.previous_value - COALESCE((
    SELECT SUM(CASE WHEN t.transaction_type = 'buy' THEN -l.amount ELSE l.amount END)
    FROM asset_transaction_cash_links l
    JOIN asset_transactions t ON t.id = l.transaction_id
    WHERE l.asset_id = s.asset_id AND t.transaction_date > s.previous_date AND t.transaction_date <= s.date
  ), 0) AS amount
FROM saved s
WHERE s.previous_date IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM asset_transactions WHERE transaction_type = 'deposit');

INSERT INTO asset_transactions (
  id, asset_id, position_key, account_id, transaction_type, transaction_date, amount, currency, fx_rate_to_krw, notes
)
SELECT
  'cash-adjustment-' || c.asset_id || '-' || c.date, a.id,
  a.account_id || ':name:' || a.type || ':' || a.market || ':' || a.currency || ':' || lower(regexp_replace(trim(a.name), '[[:space:]]+', ' ', 'g')),
  a.account_id, 'deposit', c.date, c.amount, a.currency, a.fx_rate_to_krw, '현금 잔액 직접 수정 (저장된 잔액 기록으로 복원)'
FROM cash_adjustments c
JOIN asset_items a ON a.id = c.asset_id
WHERE abs(c.amount) > 0.000001
ON CONFLICT (id) DO NOTHING;

INSERT INTO asset_transaction_cash_links (transaction_id, asset_id, amount)
SELECT 'cash-adjustment-' || c.asset_id || '-' || c.date, c.asset_id, c.amount
FROM cash_adjustments c
WHERE abs(c.amount) > 0.000001
ON CONFLICT (transaction_id, asset_id) DO NOTHING;

-- valuation_date now means "held since".
UPDATE asset_items a
SET valuation_date = LEAST(a.valuation_date, h.first_date)
FROM (SELECT asset_id, MIN(valuation_date) AS first_date FROM asset_value_history GROUP BY asset_id) h
WHERE a.id = h.asset_id AND a.type = 'cash';

-- Daily FX bars were filed one day early during UK summer time, which left weekend rows.
-- Run the history refresh afterwards to store the corrected weekdays.
DELETE FROM fx_rate_history WHERE source = 'yahoo' AND extract(dow FROM rate_date) IN (0, 6);

UPDATE dashboard_snapshots SET synced_at = 'epoch';

COMMIT;
