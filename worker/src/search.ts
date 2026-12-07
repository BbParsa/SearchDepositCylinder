import type { DepositFilterParams } from './types';

const SORT_COLUMN_MAP: Record<string, string> = {
  posting_date_iso: 'd.posting_date_iso',
  doc_date_iso: 'd.doc_date_iso',
  customer_code: 'd.customer_code',
  customer_name: 'd.customer_name',
  document_number: 'd.document_number',
  doc_type: 'd.doc_type',
  quantity: 'd.quantity',
  total_amount: 'd.total_amount',
  deposit_unit_value: 'd.deposit_unit_value',
  year: 'd.year',
  excel_row_num: 'd.excel_row_num',
};

/**
 * Converts user search text into a safe SQLite FTS5 MATCH query.
 * Strips FTS5 syntax characters and uses prefix matching per token.
 */
export function buildFtsMatchQuery(raw: string): string | null {
  const cleaned = raw
    .replace(/["'*():^|{}\[\]\\/+~<>.,=-]/g, ' ')
    .trim();
  if (!cleaned) return null;

  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);

  if (tokens.length === 0) return null;
  return tokens.map((t) => `"${t}"*`).join(' AND ');
}

export function resolveSortClause(sortBy?: string, sortDir?: string): string {
  const col = (sortBy && SORT_COLUMN_MAP[sortBy]) || 'd.posting_date_iso';
  const dir = sortDir === 'asc' ? 'ASC' : 'DESC';
  if (col === 'd.posting_date_iso') {
    return `${col} ${dir}, d.id ${dir}`;
  }
  return `${col} ${dir}, d.posting_date_iso DESC, d.id DESC`;
}

export function hasActiveFilters(params: DepositFilterParams): boolean {
  return Boolean(
    params.q?.trim() ||
      params.customer?.trim() ||
      params.salesDivision?.trim() ||
      params.salesArea?.trim() ||
      params.year?.trim() ||
      params.docType?.trim() ||
      params.material?.trim() ||
      params.dateFrom?.trim() ||
      params.dateTo?.trim() ||
      params.onlyReturn ||
      (params.openingMode && params.openingMode !== 'all')
  );
}

/**
 * Builds parameterized SQL WHERE clause for deposit search.
 * Combines indexed B-Tree filters, customer_code matches (for Thai substrings),
 * and FTS5 full-text matches.
 */
export async function buildWhereClause(
  db: D1Database,
  params: DepositFilterParams
): Promise<{ whereSql: string; bindings: unknown[] }> {
  const clauses: string[] = [];
  const bindings: unknown[] = [];

  if (params.customer?.trim()) {
    clauses.push('d.customer_code = ?');
    bindings.push(params.customer.trim());
  }

  if (params.salesDivision?.trim()) {
    clauses.push('d.sales_division = ?');
    bindings.push(params.salesDivision.trim());
  }

  if (params.salesArea?.trim()) {
    clauses.push('d.sales_area = ?');
    bindings.push(params.salesArea.trim());
  }

  if (params.year?.trim()) {
    if (params.year.trim() === '__OPENING__') {
      clauses.push('d.is_opening_balance = 1');
    } else {
      clauses.push('d.year = ?');
      bindings.push(params.year.trim());
    }
  }

  if (params.docType?.trim()) {
    clauses.push('d.doc_type = ?');
    bindings.push(params.docType.trim());
  }

  if (params.material?.trim()) {
    clauses.push('d.material_code = ?');
    bindings.push(params.material.trim());
  }

  if (params.dateFrom?.trim()) {
    clauses.push('d.posting_date_iso >= ?');
    bindings.push(params.dateFrom.trim());
  }

  if (params.dateTo?.trim()) {
    clauses.push('d.posting_date_iso <= ?');
    bindings.push(params.dateTo.trim());
  }

  if (params.onlyReturn) {
    clauses.push("(d.return_ref IS NOT NULL AND d.return_ref != '')");
  }

  if (params.openingMode === 'opening') {
    clauses.push('d.is_opening_balance = 1');
  } else if (params.openingMode === 'movement') {
    clauses.push('d.is_opening_balance = 0');
  }

  const rawQ = params.q?.trim();
  if (rawQ) {
    const orParts: string[] = [];
    const likeTerm = `%${rawQ}%`;
    const prefixTerm = `${rawQ}%`;

    // 1. Scan only 332 rows in customers_summary for accurate Thai substring matches
    const matchedCustomers = await db
      .prepare(
        'SELECT customer_code FROM customers_summary WHERE customer_name LIKE ? OR customer_code LIKE ? LIMIT 50'
      )
      .bind(likeTerm, likeTerm)
      .all<{ customer_code: string }>();

    const custCodes = (matchedCustomers.results ?? []).map((r) => r.customer_code);
    if (custCodes.length > 0 && custCodes.length <= 40) {
      const placeholders = custCodes.map(() => '?').join(', ');
      orParts.push(`d.customer_code IN (${placeholders})`);
      bindings.push(...custCodes);
    }

    // 2. Indexed prefix matches on key SAP reference numbers (single token)
    if (!/\s/.test(rawQ)) {
      orParts.push('d.document_number LIKE ?');
      bindings.push(prefixTerm);
      orParts.push('d.billing_number_new LIKE ?');
      bindings.push(prefixTerm);
      orParts.push('d.sale_order LIKE ?');
      bindings.push(prefixTerm);
      orParts.push('d.mat_doc_new LIKE ?');
      bindings.push(prefixTerm);
      orParts.push('d.reference_key_3 LIKE ?');
      bindings.push(prefixTerm);
      orParts.push('d.clrng_doc LIKE ?');
      bindings.push(prefixTerm);
    }

    // 3. FTS5 search across all indexed text & reference columns
    const ftsQuery = buildFtsMatchQuery(rawQ);
    if (ftsQuery) {
      orParts.push(
        'd.id IN (SELECT rowid FROM deposits_fts WHERE deposits_fts MATCH ?)'
      );
      bindings.push(ftsQuery);
    }

    if (orParts.length > 0) {
      clauses.push(`(${orParts.join(' OR ')})`);
    }
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  return { whereSql, bindings };
}
