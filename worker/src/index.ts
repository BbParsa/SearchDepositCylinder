import { Hono } from 'hono';
import {
  buildWhereClause,
  hasActiveFilters,
  isBroadStopwordQuery,
  resolveSortClause,
  tryFastSummaryLookup,
} from './search';
import {
  handleDiffSync,
  handleFtsRange,
  handleFtsStart,
  handleRebuildIndex,
  handleStagingBegin,
  handleStagingChunk,
  handleStagingCommit,
  handleSwapFinish,
  handleSwapRange,
  handleSwapStart,
  verifySyncAuth,
} from './sync';
import type { DepositFilterParams, DepositRow, Env } from './types';

const app = new Hono<{ Bindings: Env }>();

app.onError((err, c) => {
  const msg = err instanceof Error ? err.message : String(err);
  if (
    msg.includes('daily row read limit') ||
    msg.includes('daily row write limit') ||
    msg.includes('free tier')
  ) {
    return c.json(
      {
        error: 'D1_QUOTA_EXCEEDED',
        message:
          'วันนี้ฐานข้อมูล Cloudflare D1 Free Tier ใช้งานครบโควตารายวันแล้ว (รีเซ็ตอัตโนมัติเวลา 07:00 น. หรือใช้งานต่อได้ทันทีเมื่ออัปเกรด Workers Paid)',
      },
      429
    );
  }
  return c.json({ error: 'INTERNAL_ERROR', message: msg }, 500);
});

function parseFilterParams(c: { req: { query: (k: string) => string | undefined } }): DepositFilterParams {
  const page = Math.max(1, Number.parseInt(c.req.query('page') ?? '1', 10) || 1);
  const rawLimit = Number.parseInt(c.req.query('limit') ?? '50', 10) || 50;
  const limit = Math.min(200, Math.max(10, rawLimit));

  const openingParam = c.req.query('openingMode');
  const openingMode =
    openingParam === 'opening' || openingParam === 'movement' ? openingParam : 'all';

  return {
    q: c.req.query('q'),
    customer: c.req.query('customer'),
    salesDivision: c.req.query('salesDivision'),
    salesArea: c.req.query('salesArea'),
    year: c.req.query('year'),
    docType: c.req.query('docType'),
    material: c.req.query('material'),
    dateFrom: c.req.query('dateFrom'),
    dateTo: c.req.query('dateTo'),
    onlyReturn: c.req.query('onlyReturn') === '1' || c.req.query('onlyReturn') === 'true',
    openingMode,
    sortBy: c.req.query('sortBy'),
    sortDir: c.req.query('sortDir') === 'asc' ? 'asc' : 'desc',
    page,
    limit,
  };
}

app.get('/api/health', (c) => c.json({ ok: true, service: 'search-deposit-cylinder' }));

app.get('/api/meta', async (c) => {
  const [optionsRes, metaRes, logsRes] = await c.env.DB.batch([
    c.env.DB.prepare(
      'SELECT option_type, option_value, option_label, row_count, total_qty, total_amount FROM filter_options ORDER BY option_type, row_count DESC'
    ),
    c.env.DB.prepare('SELECT key, value FROM sync_metadata'),
    c.env.DB.prepare(
      'SELECT id, sync_type, status, report_as_of, total_rows, inserted_rows, deleted_rows, duration_ms, message, created_at FROM sync_logs ORDER BY id DESC LIMIT 10'
    ),
  ]);

  const options: Record<
    string,
    Array<{ value: string; label: string; count: number; totalQty: number; totalAmount: number }>
  > = {
    sales_division: [],
    sales_area: [],
    year: [],
    doc_type: [],
    material: [],
  };

  for (const row of (optionsRes.results ?? []) as Array<{
    option_type: string;
    option_value: string;
    option_label: string | null;
    row_count: number;
    total_qty?: number;
    total_amount?: number;
  }>) {
    if (!options[row.option_type]) options[row.option_type] = [];
    options[row.option_type].push({
      value: row.option_value,
      label: row.option_label ?? row.option_value,
      count: row.row_count,
      totalQty: Number(row.total_qty ?? 0),
      totalAmount: Number(row.total_amount ?? 0),
    });
  }

  options.year.sort((a, b) => b.value.localeCompare(a.value));

  const metadata: Record<string, string> = {};
  for (const row of (metaRes.results ?? []) as Array<{ key: string; value: string }>) {
    metadata[row.key] = row.value;
  }

  return c.json(
    {
      options,
      metadata,
      recentLogs: logsRes.results ?? [],
    },
    200,
    { 'Cache-Control': 'public, max-age=30' }
  );
});

app.get('/api/customers', async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  const salesDivision = (c.req.query('salesDivision') ?? '').trim();
  const salesArea = (c.req.query('salesArea') ?? '').trim();
  const sortBy = c.req.query('sortBy') ?? 'net_amount';
  const sortDir = c.req.query('sortDir') === 'asc' ? 'ASC' : 'DESC';

  const allowedSort: Record<string, string> = {
    net_amount: 'net_amount',
    net_qty: 'net_qty',
    opening_amount: 'opening_amount',
    movement_amount: 'movement_amount',
    tx_count: 'tx_count',
    customer_code: 'customer_code',
    customer_name: 'customer_name',
  };
  const orderCol = allowedSort[sortBy] ?? 'net_amount';

  const clauses: string[] = [];
  const bindings: unknown[] = [];

  if (q) {
    clauses.push('(customer_code LIKE ? OR customer_name LIKE ?)');
    bindings.push(`%${q}%`, `%${q}%`);
  }
  if (salesDivision) {
    clauses.push('sales_division = ?');
    bindings.push(salesDivision);
  }
  if (salesArea) {
    clauses.push('sales_area = ?');
    bindings.push(salesArea);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const limit = Math.min(500, Math.max(10, Number.parseInt(c.req.query('limit') ?? '350', 10) || 350));

  const res = await c.env.DB.prepare(
    `SELECT customer_code, customer_name, sales_area, sales_division,
            opening_qty, opening_amount, movement_qty, movement_amount,
            net_qty, net_amount, tx_count, return_count, latest_posting_date
     FROM customers_summary
     ${whereSql}
     ORDER BY ${orderCol} ${sortDir}
     LIMIT ?`
  )
    .bind(...bindings, limit)
    .all();

  return c.json(
    { customers: res.results ?? [] },
    200,
    { 'Cache-Control': 'public, max-age=30' }
  );
});

app.get('/api/deposits', async (c) => {
  const params = parseFilterParams(c);
  const skipSummary =
    c.req.query('skipSummary') === '1' || c.req.query('skipSummary') === 'true';
  const exactSummary =
    c.req.query('exactSummary') === '1' || c.req.query('exactSummary') === 'true';

  const { whereSql, bindings, ftsHint } = await buildWhereClause(c.env.DB, params);
  const forceWhereFirst = Boolean(params.q?.trim());
  const orderSql = resolveSortClause(params.sortBy, params.sortDir, forceWhereFirst);
  const page = params.page ?? 1;
  const limit = params.limit ?? 50;
  const offset = (page - 1) * limit;

  const broadHint =
    ftsHint ??
    (isBroadStopwordQuery(params.q)
      ? 'คำค้นหานี้เป็นคำทั่วไปที่พบในรายการส่วนใหญ่ ระบบจึงไม่สแกนตารางทั้งหมดเพื่อประหยัดโควตา — กรุณาเลือก "ชนิดถัง (Material)" ที่แถบซ้าย หรือระบุชื่อร้าน/เลขเอกสารเพิ่มเติม'
      : undefined);

  // Short-circuit 0-row broad stopword / capped-FTS query without touching deposits table
  if (whereSql === 'WHERE 1 = 0' || whereSql.includes(' AND 1 = 0') || whereSql.includes('(1 = 0)')) {
    const emptySummary = { count: 0, total_qty: 0, total_amount: 0, opening_count: 0 };
    return c.json({
      rows: [],
      pagination: { page, limit, total: 0, totalPages: 1 },
      summary: emptySummary,
      summaryExact: true,
      summaryTruncated: false,
      hint: broadHint,
    });
  }

  const runRowsQuery = () =>
    c.env.DB.prepare(
      `SELECT d.*
       FROM deposits d
       ${whereSql}
       ORDER BY ${orderSql}
       LIMIT ? OFFSET ?`
    )
      .bind(...bindings, limit, offset)
      .all<DepositRow>();

  let totals: {
    count: number;
    total_qty: number;
    total_amount: number;
    opening_count: number;
  };

  if (!hasActiveFilters(params)) {
    const [rowsRes, metaRes] = await Promise.all([
      runRowsQuery(),
      c.env.DB.prepare(
        "SELECT key, value FROM sync_metadata WHERE key IN ('total_rows', 'total_qty', 'total_amount', 'opening_count')"
      ).all<{ key: string; value: string }>(),
    ]);
    const metaMap = new Map((metaRes.results ?? []).map((r) => [r.key, Number(r.value) || 0]));
    totals = {
      count: metaMap.get('total_rows') ?? 0,
      total_qty: metaMap.get('total_qty') ?? 0,
      total_amount: metaMap.get('total_amount') ?? 0,
      opening_count: metaMap.get('opening_count') ?? 0,
    };

    return c.json({
      rows: rowsRes.results ?? [],
      pagination: {
        page,
        limit,
        total: totals.count,
        totalPages: Math.max(1, Math.ceil(totals.count / limit)),
      },
      summary: totals,
      summaryExact: true,
      summaryTruncated: false,
    });
  }

  const fastSummary = await tryFastSummaryLookup(c.env.DB, params);
  if (fastSummary) {
    if (fastSummary.count === 0) {
      return c.json({
        rows: [],
        pagination: { page, limit, total: 0, totalPages: 1 },
        summary: fastSummary,
        summaryExact: true,
        summaryTruncated: false,
      });
    }
    const rowsRes = await runRowsQuery();
    return c.json({
      rows: rowsRes.results ?? [],
      pagination: {
        page,
        limit,
        total: fastSummary.count,
        totalPages: Math.max(1, Math.ceil(fastSummary.count / limit)),
      },
      summary: fastSummary,
      summaryExact: true,
      summaryTruncated: false,
    });
  }

  if (skipSummary) {
    const rowsRes = await runRowsQuery();
    return c.json({
      rows: rowsRes.results ?? [],
      pagination: null,
      summary: null,
      summarySkipped: true,
      hint: ftsHint ?? (broadHint && (rowsRes.results?.length ?? 0) === 0 ? broadHint : undefined),
    });
  }

  const SUMMARY_PROBE_LIMIT = 2000;
  const aggSql = exactSummary
    ? `SELECT
         COUNT(*) AS count,
         COALESCE(SUM(d.quantity), 0) AS total_qty,
         COALESCE(SUM(d.total_amount), 0) AS total_amount,
         SUM(CASE WHEN d.is_opening_balance = 1 THEN 1 ELSE 0 END) AS opening_count
       FROM deposits d
       ${whereSql}`
    : `SELECT
         COUNT(*) AS count,
         COALESCE(SUM(quantity), 0) AS total_qty,
         COALESCE(SUM(total_amount), 0) AS total_amount,
         SUM(CASE WHEN is_opening_balance = 1 THEN 1 ELSE 0 END) AS opening_count
       FROM (
         SELECT d.quantity, d.total_amount, d.is_opening_balance
         FROM deposits d
         ${whereSql}
         LIMIT ${SUMMARY_PROBE_LIMIT + 1}
       )`;

  const [rowsRes, aggRes] = await Promise.all([
    runRowsQuery(),
    c.env.DB.prepare(aggSql)
      .bind(...bindings)
      .first<{
        count: number;
        total_qty: number;
        total_amount: number;
        opening_count: number;
      }>(),
  ]);

  const rows = rowsRes.results ?? [];
  const rawCount = Number(aggRes?.count ?? 0);
  const summaryTruncated = !exactSummary && rawCount > SUMMARY_PROBE_LIMIT;

  if (summaryTruncated) {
    totals = {
      count: SUMMARY_PROBE_LIMIT,
      total_qty: 0,
      total_amount: 0,
      opening_count: 0,
    };
  } else {
    totals = {
      count: rawCount,
      total_qty: Number(aggRes?.total_qty ?? 0),
      total_amount: Number(aggRes?.total_amount ?? 0),
      opening_count: Number(aggRes?.opening_count ?? 0),
    };
  }

  const totalForPaging = summaryTruncated
    ? rows.length === limit
      ? Math.max(SUMMARY_PROBE_LIMIT + 1, offset + rows.length + 1)
      : offset + rows.length
    : totals.count;

  return c.json({
    rows,
    pagination: {
      page,
      limit,
      total: totalForPaging,
      totalPages: Math.max(1, Math.ceil(totalForPaging / limit)),
    },
    summary: totals,
    summaryExact: !summaryTruncated,
    summaryTruncated,
    hint: ftsHint ?? (broadHint && rows.length === 0 ? broadHint : undefined),
  });
});

function escapeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

app.get('/api/deposits/export', async (c) => {
  const params = parseFilterParams(c);
  const { whereSql, bindings } = await buildWhereClause(c.env.DB, params);
  const orderSql = resolveSortClause(params.sortBy, params.sortDir, Boolean(params.q?.trim()));

  const MAX_EXPORT = 25000;
  const rowsRes = await c.env.DB.prepare(
    `SELECT d.*
     FROM deposits d
     ${whereSql}
     ORDER BY ${orderSql}
     LIMIT ?`
  )
    .bind(...bindings, MAX_EXPORT)
    .all<DepositRow>();

  const rows = rowsRes.results ?? [];
  const headers = [
    'เขตการขาย',
    'Customer',
    'Customer name',
    'DocumentNumber',
    'Doc.Date',
    'Posting Date',
    'Doc. Type',
    'Sale Order',
    'Mat. Doc.',
    'Mat.Doc_New',
    'Billing Number',
    'Billing Number_New',
    'Plnt',
    'BA',
    'Material',
    'Description',
    'SU',
    'Quantity',
    'Total Amount',
    'LCurr',
    'Clrng doc.',
    'User name',
    'Reference Key 3',
    'หมายเหตุ',
    'ส่วนขาย',
    'มูลค่ามัดจำ',
    'Year',
    'Used',
    'Return',
    'DocDateYear',
  ];

  const lines: string[] = [headers.map(escapeCsvCell).join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.sales_area,
        r.customer_code,
        r.customer_name,
        r.document_number,
        r.doc_date,
        r.posting_date,
        r.doc_type,
        r.sale_order,
        r.mat_doc,
        r.mat_doc_new,
        r.billing_number,
        r.billing_number_new,
        r.plnt,
        r.ba,
        r.material_code,
        r.description,
        r.su,
        r.quantity,
        r.total_amount,
        r.lcurr,
        r.clrng_doc,
        r.user_name,
        r.reference_key_3,
        r.remark,
        r.sales_division,
        r.deposit_unit_value,
        r.year,
        r.used_flag,
        r.return_ref,
        r.doc_date_year,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  // UTF-8 BOM for clean Thai rendering when opened directly in Microsoft Excel
  const csvBody = '\uFEFF' + lines.join('\r\n');
  const today = new Date().toISOString().slice(0, 10);

  return new Response(csvBody, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="deposit_cylinders_${today}.csv"`,
      'X-Export-Truncated': rows.length >= MAX_EXPORT ? 'true' : 'false',
    },
  });
});

// Protected Sync API endpoints
app.use('/api/sync/*', async (c, next) => {
  if (!verifySyncAuth(c)) {
    return c.json({ error: 'Unauthorized sync request' }, 401);
  }
  await next();
});

app.post('/api/sync/begin', handleStagingBegin);
app.post('/api/sync/chunk', handleStagingChunk);
app.post('/api/sync/swap-start', handleSwapStart);
app.post('/api/sync/swap-range', handleSwapRange);
app.post('/api/sync/swap-finish', handleSwapFinish);
app.post('/api/sync/fts-start', handleFtsStart);
app.post('/api/sync/fts-range', handleFtsRange);
app.post('/api/sync/commit', handleStagingCommit);
app.post('/api/sync/rebuild', handleRebuildIndex);
app.post('/api/sync/diff', handleDiffSync);

export default app;
