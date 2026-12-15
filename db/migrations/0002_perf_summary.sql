-- Migration 0002: Store aggregated quantity and amount in filter_options
-- to eliminate 100k+ row scans when single dropdown/chip filters are selected.

ALTER TABLE filter_options ADD COLUMN total_qty REAL NOT NULL DEFAULT 0;
ALTER TABLE filter_options ADD COLUMN total_amount REAL NOT NULL DEFAULT 0;
