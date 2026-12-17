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

const FTS_STOPWORDS = new Set([
  'บจ',
  'หจก',
  'บริษัท',
  'จำกัด',
  'ค่ามัดจำ',
  'ถังก๊าซ',
  'thb',
  'ea',
]);

/**
 * Converts user search text into a safe SQLite FTS5 MATCH query.
 * Strips FTS5 syntax characters, drops overly common standalone stopwords,
 * and uses prefix matching per token.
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
  if (tokens.length === 1 && FTS_STOPWORDS.has(tokens[0].toLowerCase())) {
    return null;
  }
  return tokens.map((t) => `"${t}"*`).join(' AND ');
}

/**
 * Returns a safe SQLite GLOB prefix only when the alphanumeric token is >= 6 chars
 * so short SAP prefixes like '400*' or '850*' never scan 130k–180k rows.
 */
export function toSafeGlobPrefix(token: string): string | null {
  if (token.length < 6 || !/^[A-Za-z0-9._-]+$/.test(token)) return null;
  return `${token}*`;
}

export function resolveSortClause(sortBy?: string, sortDir?: string): string {
  const col = (sortBy && SORT_COLUMN_MAP[sortBy]) || 'd.posting_date_iso';
  const dir = sortDir === 'asc' ? 'ASC' : 'DESC';
  if (col === 'd.posting_date_iso') {
    return `${col} ${dir}, d.id ${dir}`;
  }
  return `${col} ${dir}, d.posting_date_iso ${dir}, d.id ${dir}`;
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
 * Fast 1-row KPI lookup when exactly one indexed category or customer is filtered.
 * Avoids scanning 50k–110k rows just to render KPI summary totals.
 */
export async function tryFastSummaryLookup(
  db: D1Database,
  params: DepositFilterParams
): Promise<{
  count: number;
  total_qty: number;
  total_amount: number;
  opening_count: number;
} | null> {
  if (
    params.q?.trim() ||
    params.dateFrom?.trim() ||
    params.dateTo?.trim() ||
    params.onlyReturn
  ) {
    return null;
  }

  const activeSingle: Array<[string, string]> = [];
  if (params.customer?.trim()) activeSingle.push(['customer', params.customer.trim()]);
  if (params.salesDivision?.trim()) activeSingle.push(['sales_division', params.salesDivision.trim()]);
  if (params.salesArea?.trim()) activeSingle.push(['sales_area', params.salesArea.trim()]);
  if (params.year?.trim()) activeSingle.push(['year', params.year.trim()]);
  if (params.docType?.trim()) activeSingle.push(['doc_type', params.docType.trim()]);
  if (params.material?.trim()) activeSingle.push(['material', params.material.trim()]);

  // Fast path for openingMode=opening or openingMode=movement with no other filters
  if (activeSingle.length === 0 && params.openingMode && params.openingMode !== 'all') {
    const meta = await db
      .prepare(
        "SELECT key, value FROM sync_metadata WHERE key IN ('total_rows', 'total_qty', 'total_amount', 'opening_count', 'opening_qty', 'opening_amount')"
      )
      .all<{ key: string; value: string }>();
    const map = new Map((meta.results ?? []).map((r) => [r.key, Number(r.value) || 0]));
    if (!map.has('opening_qty')) return null;

    const openCnt = map.get('opening_count') ?? 0;
    const openQty = map.get('opening_qty') ?? 0;
    const openAmt = map.get('opening_amount') ?? 0;

    if (params.openingMode === 'opening') {
      return {
        count: openCnt,
        total_qty: openQty,
        total_amount: openAmt,
        opening_count: openCnt,
      };
    }
    return {
      count: Math.max(0, (map.get('total_rows') ?? 0) - openCnt),
      total_qty: (map.get('total_qty') ?? 0) - openQty,
      total_amount: (map.get('total_amount') ?? 0) - openAmt,
      opening_count: 0,
    };
  }

  if (params.openingMode && params.openingMode !== 'all') return null;
  if (activeSingle.length !== 1) return null;
  const [kind, val] = activeSingle[0];

  if (kind === 'customer') {
    const row = await db
      .prepare('SELECT tx_count, net_qty, net_amount FROM customers_summary WHERE customer_code = ?')
      .bind(val)
      .first<{ tx_count: number; net_qty: number; net_amount: number }>();
    if (!row) return { count: 0, total_qty: 0, total_amount: 0, opening_count: 0 };
    return {
      count: row.tx_count,
      total_qty: row.net_qty,
      total_amount: row.net_amount,
      opening_count: 0,
    };
  }

  if (kind === 'year' && val === '__OPENING__') {
    const meta = await db
      .prepare(
        "SELECT key, value FROM sync_metadata WHERE key IN ('opening_count', 'opening_qty', 'opening_amount')"
      )
      .all<{ key: string; value: string }>();
    const map = new Map((meta.results ?? []).map((r) => [r.key, Number(r.value) || 0]));
    if (!map.has('opening_qty')) return null;
    return {
      count: map.get('opening_count') ?? 0,
      total_qty: map.get('opening_qty') ?? 0,
      total_amount: map.get('opening_amount') ?? 0,
      opening_count: map.get('opening_count') ?? 0,
    };
  }

  const opt = await db
    .prepare(
      'SELECT row_count, total_qty, total_amount FROM filter_options WHERE option_type = ? AND option_value = ?'
    )
    .bind(kind, val)
    .first<{ row_count: number; total_qty?: number; total_amount?: number }>()
    .catch(() => null);

  if (!opt || (opt.row_count > 0 && opt.total_qty === 0 && opt.total_amount === 0)) {
    return null;
  }

  return {
    count: opt.row_count,
    total_qty: opt.total_qty ?? 0,
    total_amount: opt.total_amount ?? 0,
    opening_count: 0,
  };
}

/**
 * Builds parameterized SQL WHERE clause for deposit search.
 * Uses indexed B-Tree GLOB prefix scans (never full-table LIKE scans),
 * 332-row customer Thai substring lookup, and FTS5 full-text matches.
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

    // 2. B-Tree indexed lookup: GLOB prefix only for >= 6-char codes, exact '=' for shorter codes
    const upperToken = rawQ.toUpperCase();
    const isSingleCode = /^[A-Za-z0-9._-]+$/.test(upperToken);
    const globPrefix = toSafeGlobPrefix(upperToken);

    if (globPrefix) {
      orParts.push('d.document_number GLOB ?');
      bindings.push(globPrefix);
      orParts.push('d.billing_number_new GLOB ?');
      bindings.push(globPrefix);
      orParts.push('d.sale_order GLOB ?');
      bindings.push(globPrefix);
      orParts.push('d.mat_doc_new GLOB ?');
      bindings.push(globPrefix);
      orParts.push('d.reference_key_3 GLOB ?');
      bindings.push(globPrefix);
    } else if (isSingleCode) {
      orParts.push('d.document_number = ?');
      bindings.push(upperToken);
      orParts.push('d.billing_number_new = ?');
      bindings.push(upperToken);
      orParts.push('d.sale_order = ?');
      bindings.push(upperToken);
      orParts.push('d.mat_doc_new = ?');
      bindings.push(upperToken);
      orParts.push('d.reference_key_3 = ?');
      bindings.push(upperToken);
    }

    // 3. FTS5 search only when not already a pure >= 6-digit numeric SAP code
    const isLongNumericCode = /^\d{6,}$/.test(rawQ);
    const ftsQuery = isLongNumericCode ? null : buildFtsMatchQuery(rawQ);
    if (ftsQuery) {
      orParts.push(
        'd.id IN (SELECT rowid FROM deposits_fts WHERE deposits_fts MATCH ?)'
      );
      bindings.push(ftsQuery);
    }

    // If query was purely a broad stopword with no matching conditions, return 0 rows cleanly
    if (orParts.length === 0) {
      clauses.push('1 = 0');
    } else {
      clauses.push(`(${orParts.join(' OR ')})`);
    }
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  return { whereSql, bindings };
}
