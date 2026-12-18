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
  'บจก',
  'บริษัท',
  'จำกัด',
  'ค่ามัดจำ',
  'ค่ามัดจำถังก๊าซ',
  'ถังก๊าซ',
  'ถัง',
  'ก๊าซ',
  'วาล์วมือหมุน',
  'วาล์ว',
  'มือหมุน',
  'แคมปิ้ง',
  'เปิด',
  'ปิด',
  'ในตัว',
  'กก',
  '4กก',
  '7กก',
  '15กก',
  '48กก',
  '4',
  '7',
  '15',
  '48',
  'thb',
  'ea',
]);

const CYLINDER_NOISE_WORDS = new Set([
  'ค่ามัดจำ',
  'ค่ามัดจำถังก๊าซ',
  'ถังก๊าซ',
  'วาล์วมือหมุน',
  'วาล์ว',
  'มือหมุน',
  'แคมปิ้ง',
  'ในตัว',
  'กก',
]);

function tokenizeSearchText(raw: string): string[] {
  const cleaned = raw
    .replace(/["'*():^|{}\[\]\\/+~<>.,=-]/g, ' ')
    .trim();
  if (!cleaned) return [];
  return cleaned
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
}

/**
 * Returns true when non-empty query text consists strictly of broad stopwords
 * (e.g. "วาล์วมือหมุน", "แคมปิ้ง", "15") that match 40k–180k boilerplate rows.
 */
export function isBroadStopwordQuery(raw?: string): boolean {
  if (!raw?.trim()) return false;
  const tokens = tokenizeSearchText(raw);
  return tokens.length > 0 && tokens.every((t) => FTS_STOPWORDS.has(t.toLowerCase()));
}

/**
 * Converts user search text into a safe SQLite FTS5 MATCH query.
 * Strips FTS5 syntax characters, drops overly common standalone/noise stopwords,
 * and uses prefix matching per token.
 */
export function buildFtsMatchQuery(raw: string): string | null {
  const tokens = tokenizeSearchText(raw);
  if (tokens.length === 0) return null;
  if (tokens.every((t) => FTS_STOPWORDS.has(t.toLowerCase()))) {
    return null;
  }
  // Keep meaningful tokens when paired with high-frequency cylinder boilerplate words
  const narrowed = tokens.filter((t) => !CYLINDER_NOISE_WORDS.has(t.toLowerCase()));
  const finalTokens = narrowed.length > 0 ? narrowed : tokens;
  return finalTokens.map((t) => `"${t}"*`).join(' AND ');
}

/**
 * Returns a safe SQLite GLOB prefix only when the alphanumeric token is >= 6 chars
 * so short SAP prefixes like '400*' or '850*' never scan 130k–180k rows.
 */
export function toSafeGlobPrefix(token: string): string | null {
  if (token.length < 6 || !/^[A-Za-z0-9._-]+$/.test(token)) return null;
  return `${token}*`;
}

/**
 * Converts a >= 6-char alphanumeric SAP code prefix into explicit half-open ASCII
 * bounds [gte, lt) so bound-parameter D1 queries always trigger B-Tree range scans
 * instead of falling back to sequential index scans under ORDER BY + LIMIT.
 */
export function toPrefixRange(token: string): { gte: string; lt: string } | null {
  if (token.length < 6 || !/^[A-Za-z0-9._-]+$/.test(token)) return null;
  const lastCode = token.charCodeAt(token.length - 1);
  const lt = token.slice(0, -1) + String.fromCharCode(lastCode + 1);
  return { gte: token, lt };
}

export function resolveSortClause(
  sortBy?: string,
  sortDir?: string,
  forceWhereFirst = false
): string {
  const col = (sortBy && SORT_COLUMN_MAP[sortBy]) || 'd.posting_date_iso';
  const dir = sortDir === 'asc' ? 'ASC' : 'DESC';
  const primary = forceWhereFirst ? `+${col}` : col;
  if (col === 'd.posting_date_iso') {
    return `${primary} ${dir}, d.id ${dir}`;
  }
  return `${primary} ${dir}, d.posting_date_iso ${dir}, d.id ${dir}`;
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
  if (params.q?.trim() || params.dateFrom?.trim() || params.dateTo?.trim()) {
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
  if (
    !params.onlyReturn &&
    activeSingle.length === 0 &&
    params.openingMode &&
    params.openingMode !== 'all'
  ) {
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

  if (params.openingMode && params.openingMode !== 'all' && activeSingle.length === 0) {
    // Already handled above
  }

  // Single-category 1-row lookup (no openingMode/onlyReturn modifier)
  if (
    !params.onlyReturn &&
    (!params.openingMode || params.openingMode === 'all') &&
    activeSingle.length === 1
  ) {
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

    if (opt && !(opt.row_count > 0 && opt.total_qty === 0 && opt.total_amount === 0)) {
      return {
        count: opt.row_count,
        total_qty: opt.total_qty ?? 0,
        total_amount: opt.total_amount ?? 0,
        opening_count: 0,
      };
    }
  }

  // Multi-filter categorical cube lookup (~10-400 cube rows vs 50k-182k full table scan)
  if (!params.customer?.trim()) {
    const cubeClauses: string[] = [];
    const cubeBindings: unknown[] = [];

    if (params.salesDivision?.trim()) {
      cubeClauses.push('sales_division = ?');
      cubeBindings.push(params.salesDivision.trim());
    }
    if (params.salesArea?.trim()) {
      cubeClauses.push('sales_area = ?');
      cubeBindings.push(params.salesArea.trim());
    }
    if (params.year?.trim()) {
      if (params.year.trim() === '__OPENING__') {
        cubeClauses.push('is_opening_balance = 1');
      } else {
        cubeClauses.push('year = ?');
        cubeBindings.push(params.year.trim());
      }
    }
    if (params.docType?.trim()) {
      cubeClauses.push('doc_type = ?');
      cubeBindings.push(params.docType.trim());
    }
    if (params.material?.trim()) {
      cubeClauses.push('material_code = ?');
      cubeBindings.push(params.material.trim());
    }
    if (params.onlyReturn) {
      cubeClauses.push('has_return = 1');
    }
    if (params.openingMode === 'opening') {
      cubeClauses.push('is_opening_balance = 1');
    } else if (params.openingMode === 'movement') {
      cubeClauses.push('is_opening_balance = 0');
    }

    if (cubeClauses.length > 0) {
      try {
        const cubeRow = await db
          .prepare(
            `SELECT
               COALESCE(SUM(row_count), 0) AS count,
               COALESCE(SUM(total_qty), 0) AS total_qty,
               COALESCE(SUM(total_amount), 0) AS total_amount,
               COALESCE(SUM(CASE WHEN is_opening_balance = 1 THEN row_count ELSE 0 END), 0) AS opening_count
             FROM filter_cube
             WHERE ${cubeClauses.join(' AND ')}`
          )
          .bind(...cubeBindings)
          .first<{
            count: number;
            total_qty: number;
            total_amount: number;
            opening_count: number;
          }>();
        if (cubeRow) {
          return {
            count: Number(cubeRow.count ?? 0),
            total_qty: Number(cubeRow.total_qty ?? 0),
            total_amount: Number(cubeRow.total_amount ?? 0),
            opening_count: Number(cubeRow.opening_count ?? 0),
          };
        }
      } catch {
        // Fallback when filter_cube table is absent
      }
    }
  }

  return null;
}

/**
 * Builds parameterized SQL WHERE clause for deposit search.
 * Uses indexed B-Tree prefix ranges (>= ? AND < ?, never full-table LIKE/bound GLOB scans),
 * 332-row customer Thai substring lookup, and bounded FTS5 full-text matches.
 */
export async function buildWhereClause(
  db: D1Database,
  params: DepositFilterParams
): Promise<{ whereSql: string; bindings: unknown[]; ftsHint?: string }> {
  const clauses: string[] = [];
  const bindings: unknown[] = [];
  let ftsHint: string | undefined;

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
    const hasPinnedCustomer = Boolean(params.customer?.trim());

    // 1. Scan only 332 rows in customers_summary when a customer isn't already pinned
    let matchedCustomerCount = 0;
    let custCodes: string[] = [];
    if (!hasPinnedCustomer) {
      const matchedCustomers = await db
        .prepare(
          'SELECT customer_code FROM customers_summary WHERE customer_name LIKE ? OR customer_code LIKE ? LIMIT 50'
        )
        .bind(likeTerm, likeTerm)
        .all<{ customer_code: string }>();

      custCodes = (matchedCustomers.results ?? []).map((r) => r.customer_code);
      matchedCustomerCount = custCodes.length;
      if (custCodes.length > 0 && custCodes.length <= 25) {
        const placeholders = custCodes.map(() => '?').join(', ');
        orParts.push(`d.customer_code IN (${placeholders})`);
        bindings.push(...custCodes);
      }
    }

    // 2. B-Tree indexed lookup: half-open range (>= AND <) for >= 6-char codes, exact '=' for shorter codes
    const upperToken = rawQ.toUpperCase();
    const isSingleCode = /^[A-Za-z0-9._-]+$/.test(upperToken);
    const prefixRange = toPrefixRange(upperToken);

    if (prefixRange) {
      orParts.push('(d.document_number >= ? AND d.document_number < ?)');
      bindings.push(prefixRange.gte, prefixRange.lt);
      orParts.push('(d.billing_number_new >= ? AND d.billing_number_new < ?)');
      bindings.push(prefixRange.gte, prefixRange.lt);
      orParts.push('(d.sale_order >= ? AND d.sale_order < ?)');
      bindings.push(prefixRange.gte, prefixRange.lt);
      orParts.push('(d.mat_doc_new >= ? AND d.mat_doc_new < ?)');
      bindings.push(prefixRange.gte, prefixRange.lt);
      orParts.push('(d.reference_key_3 >= ? AND d.reference_key_3 < ?)');
      bindings.push(prefixRange.gte, prefixRange.lt);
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

    // 3. FTS5 search with safety cap (<= 3,000 FTS hits) so words like "แก๊ส" / "ค้า" / "ปิโตร"
    // never materialize 13k–182k rowids or scan tens of thousands of deposit rows.
    const isLongNumericCode = /^\d{6,}$/.test(rawQ);
    const ftsQuery = isLongNumericCode ? null : buildFtsMatchQuery(rawQ);
    if (ftsQuery) {
      const FTS_SAFE_CAP = 3000;
      const ftsProbe = await db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM (SELECT 1 FROM deposits_fts WHERE deposits_fts MATCH ? LIMIT ${FTS_SAFE_CAP + 1})`
        )
        .bind(ftsQuery)
        .first<{ cnt: number }>()
        .catch(() => ({ cnt: 1 }));

      const ftsCount = Number(ftsProbe?.cnt ?? 0);
      if (ftsCount > 0 && ftsCount <= FTS_SAFE_CAP) {
        orParts.push(
          'd.id IN (SELECT rowid FROM deposits_fts WHERE deposits_fts MATCH ?)'
        );
        bindings.push(ftsQuery);
      } else if (ftsCount > FTS_SAFE_CAP) {
        if (hasPinnedCustomer) {
          orParts.push('(d.description LIKE ? OR d.remark LIKE ?)');
          bindings.push(likeTerm, likeTerm);
        } else if (matchedCustomerCount > 25) {
          ftsHint = `คำว่า "${rawQ}" พบในผู้แทนฯ และรายการจำนวนมาก กรุณาพิมพ์ชื่อร้านให้เจาะจงขึ้น หรือเลือกผู้แทนฯ จากรายการแนะนำด้านซ้ายเพื่อประหยัดโควตา`;
        } else if (custCodes.length > 0) {
          ftsHint = `คำว่า "${rawQ}" พบในรายละเอียดถังจำนวนมาก ระบบจึงแสดงเฉพาะผู้แทนฯ ${custCodes.length} รายที่ชื่อตรงกันเพื่อประหยัดโควตา`;
        } else {
          ftsHint = `คำว่า "${rawQ}" พบเกิน ${FTS_SAFE_CAP.toLocaleString()} รายการ กรุณาระบุคำค้นให้เจาะจงขึ้น หรือใช้ตัวกรองด้านซ้ายเพื่อประหยัดโควตา`;
        }
      }
    }

    // If query matched no safe conditions, return 0 rows cleanly
    if (orParts.length === 0) {
      clauses.push('1 = 0');
    } else {
      clauses.push(`(${orParts.join(' OR ')})`);
    }
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  return { whereSql, bindings, ftsHint };
}
