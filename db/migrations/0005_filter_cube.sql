-- Migration 0005: Pre-aggregated 7-dimension summary cube for instant multi-filter KPIs
-- Reduces multi-filter KPI queries (e.g. salesDivision + year + material + return)
-- from scanning 50,000-182,000 rows down to ~10-400 cube rows.

CREATE TABLE IF NOT EXISTS filter_cube (
  sales_division TEXT NOT NULL DEFAULT '',
  sales_area TEXT NOT NULL DEFAULT '',
  year TEXT NOT NULL DEFAULT '',
  doc_type TEXT NOT NULL DEFAULT '',
  material_code TEXT NOT NULL DEFAULT '',
  is_opening_balance INTEGER NOT NULL DEFAULT 0,
  has_return INTEGER NOT NULL DEFAULT 0,
  row_count INTEGER NOT NULL DEFAULT 0,
  total_qty INTEGER NOT NULL DEFAULT 0,
  total_amount REAL NOT NULL DEFAULT 0,
  PRIMARY KEY (
    sales_division,
    sales_area,
    year,
    doc_type,
    material_code,
    is_opening_balance,
    has_return
  )
);

CREATE INDEX IF NOT EXISTS idx_filter_cube_year_div
  ON filter_cube(year, sales_division);

CREATE INDEX IF NOT EXISTS idx_filter_cube_area_year
  ON filter_cube(sales_area, year);

CREATE INDEX IF NOT EXISTS idx_filter_cube_mat_div
  ON filter_cube(material_code, sales_division);

DELETE FROM filter_cube;

INSERT INTO filter_cube (
  sales_division,
  sales_area,
  year,
  doc_type,
  material_code,
  is_opening_balance,
  has_return,
  row_count,
  total_qty,
  total_amount
)
SELECT
  COALESCE(sales_division, '') AS sales_division,
  COALESCE(sales_area, '') AS sales_area,
  COALESCE(year, '') AS year,
  COALESCE(doc_type, '') AS doc_type,
  COALESCE(material_code, '') AS material_code,
  COALESCE(is_opening_balance, 0) AS is_opening_balance,
  CASE WHEN return_ref IS NOT NULL AND return_ref != '' THEN 1 ELSE 0 END AS has_return,
  COUNT(*) AS row_count,
  COALESCE(SUM(quantity), 0) AS total_qty,
  COALESCE(SUM(total_amount), 0) AS total_amount
FROM deposits
GROUP BY 1, 2, 3, 4, 5, 6, 7;
