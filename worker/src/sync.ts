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
      INSERT INTO filter_options (option_type, option_value, option_label, row_count)
      SELECT 'sales_division', sales_division, sales_division, COUNT(*)
      FROM deposits WHERE sales_division IS NOT NULL AND sales_division != ''
      GROUP BY sales_division
    `),
    db.prepare(`
      INSERT INTO filter_options (option_type, option_value, option_label, row_count)
      SELECT 'sales_area', sales_area, sales_area, COUNT(*)
      FROM deposits WHERE sales_area IS NOT NULL AND sales_area != ''
      GROUP BY sales_area
    `),
    db.prepare(`
      INSERT INTO filter_options (option_type, option_value, option_label, row_count)
      SELECT 'year', year, year, COUNT(*)
      FROM deposits WHERE year IS NOT NULL AND year != ''
      GROUP BY year
    `),
    db.prepare(`
      INSERT INTO filter_options (option_type, option_value, option_label, row_count)
      SELECT 'doc_type', doc_type, doc_type, COUNT(*)
      FROM deposits WHERE doc_type IS NOT NULL AND doc_type != ''
      GROUP BY doc_type
    `),
    db.prepare(`
      INSERT INTO filter_options (option_type, option_value, option_label, row_count)
      SELECT 'material', material_code, COALESCE(MAX(description), material_code), COUNT(*)
      FROM deposits WHERE material_code IS NOT NULL AND material_code != ''
      GROUP BY material_code
    `),
  ]);

  const stats = await db
    .prepare(`
      SELECT
        COUNT(*) AS total_rows,
        COALESCE(SUM(quantity), 0) AS total_qty,
        COALESCE(SUM(total_amount), 0) AS total_amount,
        SUM(CASE WHEN is_opening_balance = 1 THEN 1 ELSE 0 END) AS opening_count,
        SUM(CASE WHEN return_ref IS NOT NULL AND return_ref != '' THEN 1 ELSE 0 END) AS return_count
      FROM deposits
    `)
    .first<{
      total_rows: number;
      total_qty: number;
      total_amount: number;
      opening_count: number;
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

async function deleteFtsEntriesForUids(db: D1Database, uids: string[]): Promise<void> {
  const CHUNK = 50;
  for (let i = 0; i < uids.length; i += CHUNK) {
    const slice = uids.slice(i, i + CHUNK);
    const placeholders = slice.map(() => '?').join(', ');
    const existing = await db
      .prepare(
        `SELECT id, customer_code, customer_name, document_number, sale_order, mat_doc_new,
                billing_number_new, reference_key_3, clrng_doc, description, remark,
                sales_area, return_ref, year
         FROM deposits WHERE row_uid IN (${placeholders})`
      )
      .bind(...slice)
      .all<Record<string, unknown>>();

    const rows = existing.results ?? [];
    if (rows.length === 0) continue;

    const stmts = rows.map((r) =>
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

  const affectedUidsToDeleteFts = [
    ...deleteUids,
    ...upsertRows.map((r) => r.row_uid),
  ];

  if (affectedUidsToDeleteFts.length > 0) {
    await deleteFtsEntriesForUids(c.env.DB, affectedUidsToDeleteFts);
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

  let summary: { totalRows: number; totalQty: number; totalAmount: number } | undefined;
  if (body.finalize !== false) {
    summary = await rebuildSummaryTables(c.env.DB, {
      reportAsOf: body.reportAsOf,
      sourceHash: body.sourceHash,
    });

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
