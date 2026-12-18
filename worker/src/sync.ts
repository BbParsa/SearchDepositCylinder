import type { Context } from 'hono';
import type { Env, SyncRowPayload } from './types';

const INSERT_COLS = [
  'row_uid',
  'excel_row_num',
  'is_opening_balance',
  'sales_area',
  'customer_code',
  'customer_name',
  'document_number',
  'doc_date',
  'doc_date_iso',
  'posting_date',
  'posting_date_iso',
  'doc_type',
  'sale_order',
  'mat_doc',
  'mat_doc_new',
  'billing_number',
  'billing_number_new',
  'plnt',
  'ba',
  'material_code',
  'description',
  'su',
  'quantity',
  'total_amount',
  'lcurr',
  'clrng_doc',
  'user_name',
  'reference_key_3',
  'remark',
  'sales_division',
  'deposit_unit_value',
  'year',
  'used_flag',
  'return_ref',
  'doc_date_year',
] as const;

const COL_LIST_SQL = INSERT_COLS.join(', ');
const ROW_PLACEHOLDERS = `(${INSERT_COLS.map(() => '?').join(', ')})`;

function rowToParams(r: SyncRowPayload): unknown[] {
  return [
    r.row_uid,
    r.excel_row_num,
    r.is_opening_balance ?? 0,
    r.sales_area ?? null,
    r.customer_code ?? null,
    r.customer_name ?? null,
    r.document_number ?? null,
    r.doc_date ?? null,
    r.doc_date_iso ?? null,
    r.posting_date ?? null,
    r.posting_date_iso ?? null,
    r.doc_type ?? null,
    r.sale_order ?? null,
    r.mat_doc ?? null,
    r.mat_doc_new ?? null,
    r.billing_number ?? null,
    r.billing_number_new ?? null,
    r.plnt ?? null,
    r.ba ?? null,
    r.material_code ?? null,
    r.description ?? null,
    r.su ?? null,
    Number(r.quantity ?? 0),
    Number(r.total_amount ?? 0),
    r.lcurr ?? null,
    r.clrng_doc ?? null,
    r.user_name ?? null,
    r.reference_key_3 ?? null,
    r.remark ?? null,
    r.sales_division ?? null,
    r.deposit_unit_value === null || r.deposit_unit_value === undefined
      ? null
      : Number(r.deposit_unit_value),
    r.year ?? null,
    r.used_flag ?? null,
    r.return_ref ?? null,
    r.doc_date_year ?? null,
  ];
}

export function verifySyncAuth(c: Context<{ Bindings: Env }>): boolean {
  const expected = c.env.SYNC_API_KEY;
  if (!expected) return false;
  const authHeader = c.req.header('Authorization') ?? '';
  const prefix = 'Bearer ';
  if (!authHeader.startsWith(prefix)) return false;
  const provided = authHeader.slice(prefix.length);
  if (provided.length !== expected.length) return false;

  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Inserts rows into `deposits` or `deposits_staging` using 2 rows per statement
 * (70 bound parameters < D1's 100-parameter SQLite limit).
 */
async function insertRowsBatched(
  db: D1Database,
  table: 'deposits' | 'deposits_staging',
  rows: SyncRowPayload[]
): Promise<void> {
  const ROWS_PER_STMT = 2;
  const STMTS_PER_BATCH = 100;

  const statements: D1PreparedStatement[] = [];
  for (let i = 0; i < rows.length; i += ROWS_PER_STMT) {
    const slice = rows.slice(i, i + ROWS_PER_STMT);
    const valuesSql = slice.map(() => ROW_PLACEHOLDERS).join(', ');
    const sql = `INSERT OR REPLACE INTO ${table} (${COL_LIST_SQL}) VALUES ${valuesSql}`;
    const params: unknown[] = [];
    for (const r of slice) {
      params.push(...rowToParams(r));
    }
    statements.push(db.prepare(sql).bind(...params));
  }

  for (let i = 0; i < statements.length; i += STMTS_PER_BATCH) {
    await db.batch(statements.slice(i, i + STMTS_PER_BATCH));
  }
}

export async function rebuildCustomersSummary(db: D1Database): Promise<void> {
  await db.batch([
    db.prepare('DELETE FROM customers_summary'),
    db.prepare(`
      INSERT INTO customers_summary (
        customer_code, customer_name, sales_area, sales_division,
        opening_qty, opening_amount, movement_qty, movement_amount,
        net_qty, net_amount, tx_count, return_count, latest_posting_date
      )
      SELECT
        COALESCE(customer_code, 'UNKNOWN') AS customer_code,
        MAX(COALESCE(customer_name, '-')) AS customer_name,
        MAX(sales_area) AS sales_area,
        MAX(sales_division) AS sales_division,
        SUM(CASE WHEN is_opening_balance = 1 THEN quantity ELSE 0 END) AS opening_qty,
        SUM(CASE WHEN is_opening_balance = 1 THEN total_amount ELSE 0 END) AS opening_amount,
        SUM(CASE WHEN is_opening_balance = 0 THEN quantity ELSE 0 END) AS movement_qty,
        SUM(CASE WHEN is_opening_balance = 0 THEN total_amount ELSE 0 END) AS movement_amount,
        SUM(quantity) AS net_qty,
        SUM(total_amount) AS net_amount,
        COUNT(*) AS tx_count,
        SUM(CASE WHEN return_ref IS NOT NULL AND return_ref != '' THEN 1 ELSE 0 END) AS return_count,
        MAX(posting_date_iso) AS latest_posting_date
      FROM deposits
      WHERE customer_code IS NOT NULL AND customer_code != ''
      GROUP BY customer_code
    `),
  ]);
}

export async function rebuildFilterOptionsAndMeta(
  db: D1Database,
  metadata?: { reportAsOf?: string; sourceHash?: string }
): Promise<{ totalRows: number; totalQty: number; totalAmount: number }> {
  await db.batch([
    db.prepare('DELETE FROM filter_options'),
    db.prepare(`
      INSERT INTO filter_options (option_type, option_value, option_label, row_count, total_qty, total_amount)
      SELECT 'sales_division', sales_division, sales_division, COUNT(*), COALESCE(SUM(quantity), 0), COALESCE(SUM(total_amount), 0)
      FROM deposits WHERE sales_division IS NOT NULL AND sales_division != ''
      GROUP BY sales_division
    `),
    db.prepare(`
      INSERT INTO filter_options (option_type, option_value, option_label, row_count, total_qty, total_amount)
      SELECT 'sales_area', sales_area, sales_area, COUNT(*), COALESCE(SUM(quantity), 0), COALESCE(SUM(total_amount), 0)
      FROM deposits WHERE sales_area IS NOT NULL AND sales_area != ''
      GROUP BY sales_area
    `),
    db.prepare(`
      INSERT INTO filter_options (option_type, option_value, option_label, row_count, total_qty, total_amount)
      SELECT 'year', year, year, COUNT(*), COALESCE(SUM(quantity), 0), COALESCE(SUM(total_amount), 0)
      FROM deposits WHERE year IS NOT NULL AND year != ''
      GROUP BY year
    `),
    db.prepare(`
      INSERT INTO filter_options (option_type, option_value, option_label, row_count, total_qty, total_amount)
      SELECT 'doc_type', doc_type, doc_type, COUNT(*), COALESCE(SUM(quantity), 0), COALESCE(SUM(total_amount), 0)
      FROM deposits WHERE doc_type IS NOT NULL AND doc_type != ''
      GROUP BY doc_type
    `),
    db.prepare(`
      INSERT INTO filter_options (option_type, option_value, option_label, row_count, total_qty, total_amount)
      SELECT 'material', material_code, COALESCE(MAX(description), material_code), COUNT(*), COALESCE(SUM(quantity), 0), COALESCE(SUM(total_amount), 0)
      FROM deposits WHERE material_code IS NOT NULL AND material_code != ''
      GROUP BY material_code
    `),
    db.prepare('DELETE FROM filter_cube'),
    db.prepare(`
      INSERT INTO filter_cube (
        sales_division, sales_area, year, doc_type, material_code,
        is_opening_balance, has_return, row_count, total_qty, total_amount
      )
      SELECT
        COALESCE(sales_division, ''),
        COALESCE(sales_area, ''),
        COALESCE(year, ''),
        COALESCE(doc_type, ''),
        COALESCE(material_code, ''),
        COALESCE(is_opening_balance, 0),
        CASE WHEN return_ref IS NOT NULL AND return_ref != '' THEN 1 ELSE 0 END,
        COUNT(*),
        COALESCE(SUM(quantity), 0),
        COALESCE(SUM(total_amount), 0)
      FROM deposits
      GROUP BY 1, 2, 3, 4, 5, 6, 7
    `),
  ]);

  const stats = await db
    .prepare(`
      SELECT
        COUNT(*) AS total_rows,
        COALESCE(SUM(quantity), 0) AS total_qty,
        COALESCE(SUM(total_amount), 0) AS total_amount,
        SUM(CASE WHEN is_opening_balance = 1 THEN 1 ELSE 0 END) AS opening_count,
        COALESCE(SUM(CASE WHEN is_opening_balance = 1 THEN quantity ELSE 0 END), 0) AS opening_qty,
        COALESCE(SUM(CASE WHEN is_opening_balance = 1 THEN total_amount ELSE 0 END), 0) AS opening_amount,
        SUM(CASE WHEN return_ref IS NOT NULL AND return_ref != '' THEN 1 ELSE 0 END) AS return_count
      FROM deposits
    `)
    .first<{
      total_rows: number;
      total_qty: number;
      total_amount: number;
      opening_count: number;
      opening_qty: number;
      opening_amount: number;
      return_count: number;
    }>();

  const totalRows = stats?.total_rows ?? 0;
  const totalQty = stats?.total_qty ?? 0;
  const totalAmount = stats?.total_amount ?? 0;

  const metaPairs: Array<[string, string]> = [
    ['total_rows', String(totalRows)],
    ['total_qty', String(totalQty)],
    ['total_amount', String(totalAmount)],
    ['opening_count', String(stats?.opening_count ?? 0)],
    ['opening_qty', String(stats?.opening_qty ?? 0)],
    ['opening_amount', String(stats?.opening_amount ?? 0)],
    ['return_count', String(stats?.return_count ?? 0)],
    ['last_synced_at', new Date().toISOString()],
  ];

  if (metadata?.reportAsOf) {
    metaPairs.push(['report_as_of', metadata.reportAsOf]);
  }
  if (metadata?.sourceHash) {
    metaPairs.push(['source_hash', metadata.sourceHash]);
  }

  await db.batch(
    metaPairs.map(([k, v]) =>
      db.prepare('INSERT OR REPLACE INTO sync_metadata (key, value) VALUES (?, ?)').bind(k, v)
    )
  );

  return { totalRows, totalQty, totalAmount };
}

export async function rebuildSummaryTables(
  db: D1Database,
  metadata?: { reportAsOf?: string; sourceHash?: string }
): Promise<{ totalRows: number; totalQty: number; totalAmount: number }> {
  await rebuildCustomersSummary(db);
  return rebuildFilterOptionsAndMeta(db, metadata);
}

export async function rebuildFtsIndex(db: D1Database): Promise<void> {
  await db.prepare("INSERT INTO deposits_fts(deposits_fts) VALUES('rebuild')").run();
}

export async function handleStagingBegin(c: Context<{ Bindings: Env }>) {
  await c.env.DB.prepare('DELETE FROM deposits_staging').run();
  return c.json({ ok: true });
}

export async function handleStagingChunk(c: Context<{ Bindings: Env }>) {
  const body = await c.req.json<{ rows: SyncRowPayload[] }>();
  if (!Array.isArray(body.rows)) {
    return c.json({ error: 'rows must be an array' }, 400);
  }
  if (body.rows.length > 0) {
    await insertRowsBatched(c.env.DB, 'deposits_staging', body.rows);
  }
  return c.json({ ok: true, inserted: body.rows.length });
}

export async function handleSwapStart(c: Context<{ Bindings: Env }>) {
  const stagingInfo = await c.env.DB.prepare(
    'SELECT COUNT(*) AS cnt, COALESCE(MIN(id), 0) AS minId, COALESCE(MAX(id), 0) AS maxId FROM deposits_staging'
  ).first<{ cnt: number; minId: number; maxId: number }>();

  const cnt = stagingInfo?.cnt ?? 0;
  if (cnt === 0) {
    return c.json({ error: 'deposits_staging is empty; refusing to clear deposits' }, 409);
  }

  await c.env.DB.prepare('DELETE FROM deposits').run();
  return c.json({
    ok: true,
    cnt,
    minId: stagingInfo?.minId ?? 0,
    maxId: stagingInfo?.maxId ?? 0,
  });
}

export async function handleSwapRange(c: Context<{ Bindings: Env }>) {
  const body = await c.req.json<{ startId: number; endId: number }>();
  const res = await c.env.DB.prepare(
    `INSERT OR IGNORE INTO deposits (${COL_LIST_SQL})
     SELECT ${COL_LIST_SQL} FROM deposits_staging WHERE id >= ? AND id <= ?`
  )
    .bind(body.startId, body.endId)
    .run();
  return c.json({ ok: true, changes: res.meta.changes ?? 0 });
}

export async function handleSwapFinish(c: Context<{ Bindings: Env }>) {
  const body = await c.req
    .json<{ reportAsOf?: string; sourceHash?: string }>()
    .catch(() => ({} as { reportAsOf?: string; sourceHash?: string }));

  await c.env.DB.prepare('DELETE FROM deposits_staging').run();
  const countRow = await c.env.DB.prepare('SELECT COUNT(*) AS cnt FROM deposits').first<{ cnt: number }>();
  const totalRows = countRow?.cnt ?? 0;

  await c.env.DB.prepare(
    `INSERT INTO sync_logs (sync_type, status, report_as_of, source_hash, total_rows, inserted_rows, deleted_rows, duration_ms, message)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      'full_staging',
      'success',
      body.reportAsOf ?? null,
      body.sourceHash ?? null,
      totalRows,
      totalRows,
      0,
      0,
      'Chunked staging swap completed'
    )
    .run();

  return c.json({ ok: true, totalRows });
}

export async function handleStagingCommit(c: Context<{ Bindings: Env }>) {
  const start = Date.now();
  const body = await c.req
    .json<{ reportAsOf?: string; sourceHash?: string; skipFts?: boolean }>()
    .catch(() => ({} as { reportAsOf?: string; sourceHash?: string; skipFts?: boolean }));

  const stagingInfo = await c.env.DB.prepare('SELECT COUNT(*) AS cnt FROM deposits_staging').first<{
    cnt: number;
  }>();
  if ((stagingInfo?.cnt ?? 0) === 0) {
    return c.json({ error: 'deposits_staging is empty; refusing to overwrite deposits' }, 409);
  }

  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM deposits'),
    c.env.DB.prepare(`INSERT INTO deposits (${COL_LIST_SQL}) SELECT ${COL_LIST_SQL} FROM deposits_staging`),
    c.env.DB.prepare('DELETE FROM deposits_staging'),
  ]);

  const summary = await rebuildSummaryTables(c.env.DB, {
    reportAsOf: body.reportAsOf,
    sourceHash: body.sourceHash,
  });

  if (!body.skipFts) {
    await rebuildFtsIndex(c.env.DB);
  }

  const durationMs = Date.now() - start;
  await c.env.DB.prepare(
    `INSERT INTO sync_logs (sync_type, status, report_as_of, source_hash, total_rows, inserted_rows, deleted_rows, duration_ms, message)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      'full_staging',
      'success',
      body.reportAsOf ?? null,
      body.sourceHash ?? null,
      summary.totalRows,
      summary.totalRows,
      0,
      durationMs,
      'Full staging sync completed'
    )
    .run();

  return c.json({ ok: true, ...summary, durationMs });
}

export async function handleFtsStart(c: Context<{ Bindings: Env }>) {
  await c.env.DB.prepare("INSERT INTO deposits_fts(deposits_fts) VALUES('delete-all')").run();
  const bounds = await c.env.DB.prepare(
    'SELECT COUNT(*) AS cnt, COALESCE(MIN(id), 0) AS minId, COALESCE(MAX(id), 0) AS maxId FROM deposits'
  ).first<{ cnt: number; minId: number; maxId: number }>();

  return c.json({
    ok: true,
    cnt: bounds?.cnt ?? 0,
    minId: bounds?.minId ?? 0,
    maxId: bounds?.maxId ?? 0,
  });
}

export async function handleFtsRange(c: Context<{ Bindings: Env }>) {
  const body = await c.req.json<{ startId: number; endId: number }>();
  const res = await c.env.DB.prepare(
    `INSERT INTO deposits_fts (
       rowid, customer_code, customer_name, document_number, sale_order,
       mat_doc_new, billing_number_new, reference_key_3, clrng_doc,
       description, remark, sales_area, return_ref, year
     )
     SELECT id, customer_code, customer_name, document_number, sale_order,
            mat_doc_new, billing_number_new, reference_key_3, clrng_doc,
            description, remark, sales_area, return_ref, year
     FROM deposits WHERE id >= ? AND id <= ?`
  )
    .bind(body.startId, body.endId)
    .run();

  return c.json({ ok: true, changes: res.meta.changes ?? 0 });
}

export async function handleRebuildIndex(c: Context<{ Bindings: Env }>) {
  const start = Date.now();
  const body = await c.req
    .json<{
      reportAsOf?: string;
      sourceHash?: string;
      mode?: 'all' | 'summary' | 'customers' | 'options' | 'fts';
    }>()
    .catch(
      () =>
        ({} as {
          reportAsOf?: string;
          sourceHash?: string;
          mode?: 'all' | 'summary' | 'customers' | 'options' | 'fts';
        })
    );

  const mode = body.mode ?? 'all';
  let summary: { totalRows: number; totalQty: number; totalAmount: number } | undefined;

  if (mode === 'all' || mode === 'summary') {
    summary = await rebuildSummaryTables(c.env.DB, {
      reportAsOf: body.reportAsOf,
      sourceHash: body.sourceHash,
    });
  } else if (mode === 'customers') {
    await rebuildCustomersSummary(c.env.DB);
  } else if (mode === 'options') {
    summary = await rebuildFilterOptionsAndMeta(c.env.DB, {
      reportAsOf: body.reportAsOf,
      sourceHash: body.sourceHash,
    });
  }

  if (mode === 'all' || mode === 'fts') {
    await rebuildFtsIndex(c.env.DB);
  }

  return c.json({ ok: true, mode, summary, durationMs: Date.now() - start });
}

interface DiffSummaryRow {
  id: number;
  customer_code: string | null;
  customer_name: string | null;
  document_number: string | null;
  sale_order: string | null;
  mat_doc_new: string | null;
  billing_number_new: string | null;
  reference_key_3: string | null;
  clrng_doc: string | null;
  description: string | null;
  remark: string | null;
  sales_area: string | null;
  sales_division: string | null;
  doc_type: string | null;
  material_code: string | null;
  quantity: number;
  total_amount: number;
  is_opening_balance: number;
  return_ref: string | null;
  year: string | null;
}

async function fetchExistingRowsByUids(db: D1Database, uids: string[]): Promise<DiffSummaryRow[]> {
  const results: DiffSummaryRow[] = [];
  const CHUNK = 50;
  for (let i = 0; i < uids.length; i += CHUNK) {
    const slice = uids.slice(i, i + CHUNK);
    const placeholders = slice.map(() => '?').join(', ');
    const res = await db
      .prepare(
        `SELECT id, customer_code, customer_name, document_number, sale_order, mat_doc_new,
                billing_number_new, reference_key_3, clrng_doc, description, remark,
                sales_area, sales_division, doc_type, material_code, quantity,
                total_amount, is_opening_balance, return_ref, year
         FROM deposits WHERE row_uid IN (${placeholders})`
      )
      .bind(...slice)
      .all<DiffSummaryRow>();
    results.push(...(res.results ?? []));
  }
  return results;
}

async function deleteFtsRows(db: D1Database, rows: DiffSummaryRow[]): Promise<void> {
  const CHUNK = 50;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const slice = rows.slice(i, i + CHUNK);
    const stmts = slice.map((r) =>
      db
        .prepare(
          `INSERT INTO deposits_fts(
             deposits_fts, rowid, customer_code, customer_name, document_number,
             sale_order, mat_doc_new, billing_number_new, reference_key_3,
             clrng_doc, description, remark, sales_area, return_ref, year
           ) VALUES ('delete', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          r.id,
          r.customer_code,
          r.customer_name,
          r.document_number,
          r.sale_order,
          r.mat_doc_new,
          r.billing_number_new,
          r.reference_key_3,
          r.clrng_doc,
          r.description,
          r.remark,
          r.sales_area,
          r.return_ref,
          r.year
        )
    );
    await db.batch(stmts);
  }
}

async function insertFtsEntriesForUids(db: D1Database, uids: string[]): Promise<void> {
  const CHUNK = 50;
  for (let i = 0; i < uids.length; i += CHUNK) {
    const slice = uids.slice(i, i + CHUNK);
    const placeholders = slice.map(() => '?').join(', ');
    await db
      .prepare(
        `INSERT INTO deposits_fts (
           rowid, customer_code, customer_name, document_number, sale_order,
           mat_doc_new, billing_number_new, reference_key_3, clrng_doc,
           description, remark, sales_area, return_ref, year
         )
         SELECT id, customer_code, customer_name, document_number, sale_order,
                mat_doc_new, billing_number_new, reference_key_3, clrng_doc,
                description, remark, sales_area, return_ref, year
         FROM deposits WHERE row_uid IN (${placeholders})`
      )
      .bind(...slice)
      .run();
  }
}

async function applyIncrementalSummaries(
  db: D1Database,
  removedRows: DiffSummaryRow[],
  addedRows: SyncRowPayload[],
  metadata?: { reportAsOf?: string; sourceHash?: string; finalize?: boolean }
): Promise<{ totalRows: number; totalQty: number; totalAmount: number }> {
  // 1. Recompute customers_summary ONLY for affected customer_codes (uses idx_deposits_customer)
  const custSet = new Set<string>();
  for (const r of removedRows) if (r.customer_code) custSet.add(r.customer_code);
  for (const r of addedRows) if (r.customer_code) custSet.add(r.customer_code);

  const custCodes = Array.from(custSet);
  for (let i = 0; i < custCodes.length; i += 40) {
    const slice = custCodes.slice(i, i + 40);
    const placeholders = slice.map(() => '?').join(', ');
    await db.batch([
      db.prepare(`DELETE FROM customers_summary WHERE customer_code IN (${placeholders})`).bind(...slice),
      db
        .prepare(
          `INSERT INTO customers_summary (
             customer_code, customer_name, sales_area, sales_division,
             opening_qty, opening_amount, movement_qty, movement_amount,
             net_qty, net_amount, tx_count, return_count, latest_posting_date
           )
           SELECT
             COALESCE(customer_code, 'UNKNOWN'),
             MAX(COALESCE(customer_name, '-')),
             MAX(sales_area),
             MAX(sales_division),
             SUM(CASE WHEN is_opening_balance = 1 THEN quantity ELSE 0 END),
             SUM(CASE WHEN is_opening_balance = 1 THEN total_amount ELSE 0 END),
             SUM(CASE WHEN is_opening_balance = 0 THEN quantity ELSE 0 END),
             SUM(CASE WHEN is_opening_balance = 0 THEN total_amount ELSE 0 END),
             SUM(quantity),
             SUM(total_amount),
             COUNT(*),
             SUM(CASE WHEN return_ref IS NOT NULL AND return_ref != '' THEN 1 ELSE 0 END),
             MAX(posting_date_iso)
           FROM deposits
           WHERE customer_code IN (${placeholders})
           GROUP BY customer_code`
        )
        .bind(...slice),
    ]);
  }

  // 2. Apply delta updates to filter_options (0 table scans on deposits)
  const optionDeltas = new Map<
    string,
    { type: string; value: string; label: string; count: number; qty: number; amt: number }
  >();
  const addDelta = (
    type: string,
    value: string | null | undefined,
    label: string | null | undefined,
    sign: 1 | -1,
    qty: number,
    amt: number
  ) => {
    if (!value) return;
    const key = `${type}\x1f${value}`;
    const entry = optionDeltas.get(key) ?? {
      type,
      value,
      label: label || value,
      count: 0,
      qty: 0,
      amt: 0,
    };
    entry.count += sign;
    entry.qty += sign * qty;
    entry.amt += sign * amt;
    optionDeltas.set(key, entry);
  };

  for (const r of removedRows) {
    const q = Number(r.quantity ?? 0);
    const a = Number(r.total_amount ?? 0);
    addDelta('sales_division', r.sales_division, r.sales_division, -1, q, a);
    addDelta('sales_area', r.sales_area, r.sales_area, -1, q, a);
    addDelta('year', r.year, r.year, -1, q, a);
    addDelta('doc_type', r.doc_type, r.doc_type, -1, q, a);
    addDelta('material', r.material_code, r.description, -1, q, a);
  }
  for (const r of addedRows) {
    const q = Number(r.quantity ?? 0);
    const a = Number(r.total_amount ?? 0);
    addDelta('sales_division', r.sales_division, r.sales_division, 1, q, a);
    addDelta('sales_area', r.sales_area, r.sales_area, 1, q, a);
    addDelta('year', r.year, r.year, 1, q, a);
    addDelta('doc_type', r.doc_type, r.doc_type, 1, q, a);
    addDelta('material', r.material_code, r.description, 1, q, a);
  }

  const optStmts: D1PreparedStatement[] = [];
  for (const d of optionDeltas.values()) {
    if (d.count === 0 && d.qty === 0 && d.amt === 0) continue;
    optStmts.push(
      db
        .prepare(
          `INSERT INTO filter_options (option_type, option_value, option_label, row_count, total_qty, total_amount)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(option_type, option_value) DO UPDATE SET
             row_count = MAX(0, filter_options.row_count + excluded.row_count),
             total_qty = filter_options.total_qty + excluded.total_qty,
             total_amount = filter_options.total_amount + excluded.total_amount`
        )
        .bind(d.type, d.value, d.label, d.count, d.qty, d.amt)
    );
  }
  if (optStmts.length > 0) {
    for (let i = 0; i < optStmts.length; i += 50) {
      await db.batch(optStmts.slice(i, i + 50));
    }
    await db.prepare('DELETE FROM filter_options WHERE row_count <= 0').run();
  }

  // 2b. Apply delta updates to filter_cube (0 table scans on deposits)
  const cubeDeltas = new Map<
    string,
    {
      salesDivision: string;
      salesArea: string;
      year: string;
      docType: string;
      materialCode: string;
      isOpening: number;
      hasReturn: number;
      count: number;
      qty: number;
      amt: number;
    }
  >();
  const addCubeDelta = (
    r: {
      sales_division?: string | null;
      sales_area?: string | null;
      year?: string | null;
      doc_type?: string | null;
      material_code?: string | null;
      is_opening_balance?: number | null;
      return_ref?: string | null;
      quantity?: number | null;
      total_amount?: number | null;
    },
    sign: 1 | -1
  ) => {
    const salesDivision = r.sales_division ?? '';
    const salesArea = r.sales_area ?? '';
    const year = r.year ?? '';
    const docType = r.doc_type ?? '';
    const materialCode = r.material_code ?? '';
    const isOpening = r.is_opening_balance ? 1 : 0;
    const hasReturn = r.return_ref ? 1 : 0;
    const key = `${salesDivision}\x1f${salesArea}\x1f${year}\x1f${docType}\x1f${materialCode}\x1f${isOpening}\x1f${hasReturn}`;
    const entry = cubeDeltas.get(key) ?? {
      salesDivision,
      salesArea,
      year,
      docType,
      materialCode,
      isOpening,
      hasReturn,
      count: 0,
      qty: 0,
      amt: 0,
    };
    entry.count += sign;
    entry.qty += sign * Number(r.quantity ?? 0);
    entry.amt += sign * Number(r.total_amount ?? 0);
    cubeDeltas.set(key, entry);
  };

  for (const r of removedRows) addCubeDelta(r, -1);
  for (const r of addedRows) addCubeDelta(r, 1);

  const cubeStmts: D1PreparedStatement[] = [];
  for (const d of cubeDeltas.values()) {
    if (d.count === 0 && d.qty === 0 && d.amt === 0) continue;
    cubeStmts.push(
      db
        .prepare(
          `INSERT INTO filter_cube (
             sales_division, sales_area, year, doc_type, material_code,
             is_opening_balance, has_return, row_count, total_qty, total_amount
           )
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(
             sales_division, sales_area, year, doc_type, material_code, is_opening_balance, has_return
           ) DO UPDATE SET
             row_count = MAX(0, filter_cube.row_count + excluded.row_count),
             total_qty = filter_cube.total_qty + excluded.total_qty,
             total_amount = filter_cube.total_amount + excluded.total_amount`
        )
        .bind(
          d.salesDivision,
          d.salesArea,
          d.year,
          d.docType,
          d.materialCode,
          d.isOpening,
          d.hasReturn,
          d.count,
          d.qty,
          d.amt
        )
    );
  }
  if (cubeStmts.length > 0) {
    for (let i = 0; i < cubeStmts.length; i += 50) {
      await db.batch(cubeStmts.slice(i, i + 50));
    }
    await db.prepare('DELETE FROM filter_cube WHERE row_count <= 0').run();
  }

  // 3. Apply delta updates to global sync_metadata counters (0 table scans)
  const metaRes = await db
    .prepare(
      "SELECT key, value FROM sync_metadata WHERE key IN ('total_rows', 'total_qty', 'total_amount', 'opening_count', 'opening_qty', 'opening_amount', 'return_count')"
    )
    .all<{ key: string; value: string }>();
  const metaMap = new Map((metaRes.results ?? []).map((r) => [r.key, Number(r.value) || 0]));

  let dRows = addedRows.length - removedRows.length;
  let dQty = 0;
  let dAmt = 0;
  let dOpenCnt = 0;
  let dOpenQty = 0;
  let dOpenAmt = 0;
  let dRetCnt = 0;

  for (const r of removedRows) {
    const q = Number(r.quantity ?? 0);
    const a = Number(r.total_amount ?? 0);
    dQty -= q;
    dAmt -= a;
    if (r.is_opening_balance) {
      dOpenCnt -= 1;
      dOpenQty -= q;
      dOpenAmt -= a;
    }
    if (r.return_ref) dRetCnt -= 1;
  }
  for (const r of addedRows) {
    const q = Number(r.quantity ?? 0);
    const a = Number(r.total_amount ?? 0);
    dQty += q;
    dAmt += a;
    if (r.is_opening_balance) {
      dOpenCnt += 1;
      dOpenQty += q;
      dOpenAmt += a;
    }
    if (r.return_ref) dRetCnt += 1;
  }

  const totalRows = Math.max(0, (metaMap.get('total_rows') ?? 0) + dRows);
  const totalQty = (metaMap.get('total_qty') ?? 0) + dQty;
  const totalAmount = (metaMap.get('total_amount') ?? 0) + dAmt;

  const updates: Array<[string, string]> = [
    ['total_rows', String(totalRows)],
    ['total_qty', String(totalQty)],
    ['total_amount', String(totalAmount)],
    ['opening_count', String(Math.max(0, (metaMap.get('opening_count') ?? 0) + dOpenCnt))],
    ['opening_qty', String((metaMap.get('opening_qty') ?? 0) + dOpenQty)],
    ['opening_amount', String((metaMap.get('opening_amount') ?? 0) + dOpenAmt)],
    ['return_count', String(Math.max(0, (metaMap.get('return_count') ?? 0) + dRetCnt))],
  ];

  if (metadata?.finalize !== false) {
    updates.push(['last_synced_at', new Date().toISOString()]);
    if (metadata?.reportAsOf) updates.push(['report_as_of', metadata.reportAsOf]);
    if (metadata?.sourceHash) updates.push(['source_hash', metadata.sourceHash]);
  }

  await db.batch(
    updates.map(([k, v]) =>
      db.prepare('INSERT OR REPLACE INTO sync_metadata (key, value) VALUES (?, ?)').bind(k, v)
    )
  );

  return { totalRows, totalQty, totalAmount };
}

export async function handleDiffSync(c: Context<{ Bindings: Env }>) {
  const start = Date.now();
  const body = await c.req.json<{
    deleteUids?: string[];
    upsertRows?: SyncRowPayload[];
    reportAsOf?: string;
    sourceHash?: string;
    finalize?: boolean;
  }>();

  const deleteUids = body.deleteUids ?? [];
  const upsertRows = body.upsertRows ?? [];

  const affectedUids = [...deleteUids, ...upsertRows.map((r) => r.row_uid)];
  const existingRows =
    affectedUids.length > 0 ? await fetchExistingRowsByUids(c.env.DB, affectedUids) : [];

  if (existingRows.length > 0) {
    await deleteFtsRows(c.env.DB, existingRows);
  }

  for (let i = 0; i < deleteUids.length; i += 50) {
    const slice = deleteUids.slice(i, i + 50);
    const placeholders = slice.map(() => '?').join(', ');
    await c.env.DB.prepare(`DELETE FROM deposits WHERE row_uid IN (${placeholders})`)
      .bind(...slice)
      .run();
  }

  if (upsertRows.length > 0) {
    await insertRowsBatched(c.env.DB, 'deposits', upsertRows);
    await insertFtsEntriesForUids(
      c.env.DB,
      upsertRows.map((r) => r.row_uid)
    );
  }

  const summary = await applyIncrementalSummaries(c.env.DB, existingRows, upsertRows, {
    reportAsOf: body.reportAsOf,
    sourceHash: body.sourceHash,
    finalize: body.finalize,
  });

  if (body.finalize !== false) {
    await c.env.DB.prepare(
      `INSERT INTO sync_logs (sync_type, status, report_as_of, source_hash, total_rows, inserted_rows, deleted_rows, duration_ms, message)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        'incremental_diff',
        'success',
        body.reportAsOf ?? null,
        body.sourceHash ?? null,
        summary.totalRows,
        upsertRows.length,
        deleteUids.length,
        Date.now() - start,
        `Upserted ${upsertRows.length}, deleted ${deleteUids.length}`
      )
      .run();
  }

  return c.json({
    ok: true,
    deleted: deleteUids.length,
    upserted: upsertRows.length,
    summary,
    durationMs: Date.now() - start,
  });
}
