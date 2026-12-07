-- Migration 0001: Initial schema for SearchDepositCylinder (Cloudflare D1)

CREATE TABLE IF NOT EXISTS deposits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  row_uid TEXT NOT NULL UNIQUE,
  excel_row_num INTEGER NOT NULL,
  is_opening_balance INTEGER NOT NULL DEFAULT 0,
  sales_area TEXT,
  customer_code TEXT,
  customer_name TEXT,
  document_number TEXT,
  doc_date TEXT,
  doc_date_iso TEXT,
  posting_date TEXT,
  posting_date_iso TEXT,
  doc_type TEXT,
  sale_order TEXT,
  mat_doc TEXT,
  mat_doc_new TEXT,
  billing_number TEXT,
  billing_number_new TEXT,
  plnt TEXT,
  ba TEXT,
  material_code TEXT,
  description TEXT,
  su TEXT,
  quantity REAL NOT NULL DEFAULT 0,
  total_amount REAL NOT NULL DEFAULT 0,
  lcurr TEXT,
  clrng_doc TEXT,
  user_name TEXT,
  reference_key_3 TEXT,
  remark TEXT,
  sales_division TEXT,
  deposit_unit_value REAL,
  year TEXT,
  used_flag TEXT,
  return_ref TEXT,
  doc_date_year TEXT
);

-- Indexes for fast filtered queries & exact/prefix document lookups
CREATE INDEX IF NOT EXISTS idx_deposits_customer ON deposits(customer_code);
CREATE INDEX IF NOT EXISTS idx_deposits_docnum ON deposits(document_number);
CREATE INDEX IF NOT EXISTS idx_deposits_billing_new ON deposits(billing_number_new);
CREATE INDEX IF NOT EXISTS idx_deposits_sale_order ON deposits(sale_order);
CREATE INDEX IF NOT EXISTS idx_deposits_mat_doc_new ON deposits(mat_doc_new);
CREATE INDEX IF NOT EXISTS idx_deposits_ref3 ON deposits(reference_key_3);
CREATE INDEX IF NOT EXISTS idx_deposits_posting_iso ON deposits(posting_date_iso DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_deposits_div_year ON deposits(sales_division, year);
CREATE INDEX IF NOT EXISTS idx_deposits_area ON deposits(sales_area);
CREATE INDEX IF NOT EXISTS idx_deposits_doctype ON deposits(doc_type);
CREATE INDEX IF NOT EXISTS idx_deposits_material ON deposits(material_code);
CREATE INDEX IF NOT EXISTS idx_deposits_opening ON deposits(is_opening_balance);
CREATE INDEX IF NOT EXISTS idx_deposits_return ON deposits(return_ref) WHERE return_ref IS NOT NULL AND return_ref != '';

-- FTS5 virtual table for fast keyword search across text & SAP reference fields
CREATE VIRTUAL TABLE IF NOT EXISTS deposits_fts USING fts5(
  customer_code,
  customer_name,
  document_number,
  sale_order,
  mat_doc_new,
  billing_number_new,
  reference_key_3,
  clrng_doc,
  description,
  remark,
  sales_area,
  return_ref,
  year,
  content='deposits',
  content_rowid='id',
  tokenize='unicode61'
);

-- Staging table for atomic bulk replacement during full sync
CREATE TABLE IF NOT EXISTS deposits_staging (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  row_uid TEXT NOT NULL UNIQUE,
  excel_row_num INTEGER NOT NULL,
  is_opening_balance INTEGER NOT NULL DEFAULT 0,
  sales_area TEXT,
  customer_code TEXT,
  customer_name TEXT,
  document_number TEXT,
  doc_date TEXT,
  doc_date_iso TEXT,
  posting_date TEXT,
  posting_date_iso TEXT,
  doc_type TEXT,
  sale_order TEXT,
  mat_doc TEXT,
  mat_doc_new TEXT,
  billing_number TEXT,
  billing_number_new TEXT,
  plnt TEXT,
  ba TEXT,
  material_code TEXT,
  description TEXT,
  su TEXT,
  quantity REAL NOT NULL DEFAULT 0,
  total_amount REAL NOT NULL DEFAULT 0,
  lcurr TEXT,
  clrng_doc TEXT,
  user_name TEXT,
  reference_key_3 TEXT,
  remark TEXT,
  sales_division TEXT,
  deposit_unit_value REAL,
  year TEXT,
  used_flag TEXT,
  return_ref TEXT,
  doc_date_year TEXT
);

-- Pre-aggregated dealer summary table (~332 rows) for instant autocomplete & dealer view
CREATE TABLE IF NOT EXISTS customers_summary (
  customer_code TEXT PRIMARY KEY,
  customer_name TEXT NOT NULL,
  sales_area TEXT,
  sales_division TEXT,
  opening_qty REAL NOT NULL DEFAULT 0,
  opening_amount REAL NOT NULL DEFAULT 0,
  movement_qty REAL NOT NULL DEFAULT 0,
  movement_amount REAL NOT NULL DEFAULT 0,
  net_qty REAL NOT NULL DEFAULT 0,
  net_amount REAL NOT NULL DEFAULT 0,
  tx_count INTEGER NOT NULL DEFAULT 0,
  return_count INTEGER NOT NULL DEFAULT 0,
  latest_posting_date TEXT
);

-- Pre-aggregated filter metadata & overall KPI stats (single-row / small-table reads)
CREATE TABLE IF NOT EXISTS filter_options (
  option_type TEXT NOT NULL,
  option_value TEXT NOT NULL,
  option_label TEXT,
  row_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (option_type, option_value)
);

CREATE TABLE IF NOT EXISTS sync_metadata (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS sync_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sync_type TEXT NOT NULL,
  status TEXT NOT NULL,
  report_as_of TEXT,
  source_hash TEXT,
  total_rows INTEGER NOT NULL DEFAULT 0,
  inserted_rows INTEGER NOT NULL DEFAULT 0,
  deleted_rows INTEGER NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  message TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
