-- Migration 0003: Composite sort indexes so single-filter queries read only 50 rows instead of scanning & sorting 100k+ rows.

DROP INDEX IF EXISTS idx_deposits_div_year;
DROP INDEX IF EXISTS idx_deposits_area;
DROP INDEX IF EXISTS idx_deposits_doctype;
DROP INDEX IF EXISTS idx_deposits_material;
DROP INDEX IF EXISTS idx_deposits_customer;

CREATE INDEX IF NOT EXISTS idx_deposits_div_sort ON deposits(sales_division, posting_date_iso DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_deposits_area_sort ON deposits(sales_area, posting_date_iso DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_deposits_year_sort ON deposits(year, posting_date_iso DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_deposits_doctype_sort ON deposits(doc_type, posting_date_iso DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_deposits_material_sort ON deposits(material_code, posting_date_iso DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_deposits_customer_sort ON deposits(customer_code, posting_date_iso DESC, id DESC);
