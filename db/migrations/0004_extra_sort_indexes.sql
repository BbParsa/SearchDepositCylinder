-- Migration 0004: Add covering sort indexes for all sortable UI columns,
-- openingMode filter, and partial return_ref sort index.

DROP INDEX IF EXISTS idx_deposits_opening;
DROP INDEX IF EXISTS idx_deposits_return;
DROP INDEX IF EXISTS idx_deposits_docnum;

CREATE INDEX IF NOT EXISTS idx_deposits_opening_sort ON deposits(is_opening_balance, posting_date_iso DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_deposits_return_sort ON deposits(posting_date_iso DESC, id DESC) WHERE return_ref IS NOT NULL AND return_ref != '';
CREATE INDEX IF NOT EXISTS idx_deposits_docnum_sort ON deposits(document_number DESC, posting_date_iso DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_deposits_amount_sort ON deposits(total_amount DESC, posting_date_iso DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_deposits_qty_sort ON deposits(quantity DESC, posting_date_iso DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_deposits_unitval_sort ON deposits(deposit_unit_value DESC, posting_date_iso DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_deposits_custname_sort ON deposits(customer_name ASC, posting_date_iso ASC, id ASC);
