import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  FileText,
  Package,
  Receipt,
  Wallet,
} from 'lucide-react';
import type { DepositRow, DepositsResponse, FilterState } from '../types';
import { docTypeBadgeClass, formatCurrency, formatNumber } from '../format';

interface TransactionTableProps {
  data: DepositsResponse | null;
  loading: boolean;
  filters: FilterState;
  onUpdate: (patch: Partial<FilterState>) => void;
  onComputeExactSummary?: () => void;
  onSelectRow: (row: DepositRow, triggerEl?: HTMLElement | null) => void;
}

const COLUMNS: Array<{ key: string; label: string; align?: 'right' }> = [
  { key: 'posting_date_iso', label: 'Posting Date' },
  { key: 'customer_name', label: 'ผู้แทนจำหน่าย (Customer)' },
  { key: 'document_number', label: 'เลขเอกสาร / Billing' },
  { key: 'doc_type', label: 'Type' },
  { key: 'description', label: 'ชนิดถัง (Description)' },
  { key: 'quantity', label: 'จำนวน', align: 'right' },
  { key: 'deposit_unit_value', label: 'มัดจำ/ใบ', align: 'right' },
  { key: 'total_amount', label: 'มูลค่ารวม (บาท)', align: 'right' },
];

export function TransactionTable({
  data,
  loading,
  filters,
  onUpdate,
  onComputeExactSummary,
  onSelectRow,
}: TransactionTableProps) {
  const toggleSort = (colKey: string) => {
    if (colKey === 'description') return;
    if (filters.sortBy === colKey) {
      onUpdate({ sortDir: filters.sortDir === 'asc' ? 'desc' : 'asc', page: 1 });
    } else {
      onUpdate({ sortBy: colKey, sortDir: 'desc', page: 1 });
    }
  };

  const rows = data?.rows ?? [];
  const summary = data?.summary;
  const pagination = data?.pagination;
  const summaryTruncated = Boolean(data?.summaryTruncated);
  const showSkeleton = loading && rows.length === 0;

  return (
    <div className="space-y-3" aria-busy={loading}>
      {/* Dense KPI Cards Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div className="bg-white rounded-xl border border-slate-200 px-3.5 py-2.5 shadow-xs flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] font-medium text-slate-600">รายการที่พบตามตัวกรอง</div>
            <div className="text-lg font-bold text-[#0F172A] tabular-nums">
              {summary
                ? `${formatNumber(summary.count)}${summaryTruncated ? '+' : ''}`
                : '—'}{' '}
              <span className="text-xs font-normal text-slate-600">รายการ</span>
            </div>
          </div>
          <span className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
            <Receipt className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
          </span>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 px-3.5 py-2.5 shadow-xs flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-600">ผลรวมจำนวนถัง (Quantity)</div>
            {summaryTruncated ? (
              <button
                type="button"
                disabled={loading || !onComputeExactSummary}
                onClick={onComputeExactSummary}
                className="mt-1 inline-flex items-center px-2.5 py-1 rounded-md bg-sky-50 hover:bg-sky-100 border border-sky-200 text-[#0369A1] text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                คำนวณยอดรวมทั้งหมด
              </button>
            ) : (
              <div className="text-lg font-bold text-[#0369A1] tabular-nums">
                {summary ? formatNumber(summary.total_qty) : '—'}{' '}
                <span className="text-xs font-normal text-slate-600">EA</span>
              </div>
            )}
          </div>
          <span className="w-8 h-8 rounded-lg bg-sky-50 text-[#0369A1] flex items-center justify-center shrink-0">
            <Package className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
          </span>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 px-3.5 py-2.5 shadow-xs flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-slate-600">ผลรวมเงินมัดจำ (Total Amount)</div>
            {summaryTruncated ? (
              <div className="text-xs text-slate-500 mt-1">
                พบเกิน {formatNumber(summary?.count ?? 2000)} รายการ (ซ่อนผลรวมเพื่อประหยัดโควตา)
              </div>
            ) : (
              <div
                className={`text-lg font-bold tabular-nums ${
                  (summary?.total_amount ?? 0) < 0 ? 'text-[#DC2626]' : 'text-[#047857]'
                }`}
              >
                {summary ? formatCurrency(summary.total_amount) : '—'}{' '}
                <span className="text-xs font-normal text-slate-600">บาท</span>
              </div>
            )}
          </div>
          <span className="w-8 h-8 rounded-lg bg-emerald-50 text-[#047857] flex items-center justify-center shrink-0">
            <Wallet className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
          </span>
        </div>
      </div>

      {/* Dense Financial Ledger Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="hidden sm:block overflow-x-auto max-h-[65vh]">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-100 border-b border-slate-200">
              <tr className="text-[11px] font-bold uppercase tracking-wide text-slate-700">
                {COLUMNS.map((col) => {
                  const sortable = col.key !== 'description';
                  const active = filters.sortBy === col.key;
                  const ariaSort = sortable
                    ? active
                      ? filters.sortDir === 'asc'
                        ? 'ascending'
                        : 'descending'
                      : 'none'
                    : undefined;
                  return (
                    <th
                      key={col.key}
                      aria-sort={ariaSort}
                      className={`px-3 py-2.5 whitespace-nowrap ${
                        col.align === 'right' ? 'text-right' : 'text-left'
                      }`}
                    >
                      {sortable ? (
                        <button
                          type="button"
                          onClick={() => toggleSort(col.key)}
                          className={`inline-flex items-center gap-1 hover:text-[#0369A1] transition-colors cursor-pointer ${
                            col.align === 'right' ? 'flex-row-reverse' : ''
                          }`}
                        >
                          <span>{col.label}</span>
                          {active ? (
                            filters.sortDir === 'asc' ? (
                              <ArrowUp className="w-3 h-3 text-[#0369A1]" aria-hidden="true" />
                            ) : (
                              <ArrowDown className="w-3 h-3 text-[#0369A1]" aria-hidden="true" />
                            )
                          ) : (
                            <ArrowUpDown className="w-3 h-3 text-slate-400" aria-hidden="true" />
                          )}
                        </button>
                      ) : (
                        <span>{col.label}</span>
                      )}
                    </th>
                  );
                })}
                <th className="px-3 py-2.5 whitespace-nowrap">หมายเหตุ / Return</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[13px]">
              {showSkeleton ? (
                Array.from({ length: 10 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td colSpan={9} className="px-3 py-2">
                      <div className="h-4 bg-slate-100 rounded w-full" />
                    </td>
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-slate-600 text-sm">
                    ไม่พบรายการที่ตรงกับเงื่อนไขการค้นหา
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr
                    key={row.id}
                    tabIndex={0}
                    onClick={(e) => onSelectRow(row, e.currentTarget)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectRow(row, e.currentTarget);
                      }
                    }}
                    className={`hover:bg-sky-50/70 odd:bg-white even:bg-slate-50/40 cursor-pointer transition-colors ${
                      loading ? 'opacity-60' : ''
                    }`}
                  >
                    <td className="px-3 py-1.5 whitespace-nowrap">
                      {row.is_opening_balance ? (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                          ยอดยกมา
                        </span>
                      ) : (
                        <span className="tabular-nums text-slate-900 font-medium text-xs">
                          {row.posting_date || '-'}
                        </span>
                      )}
                      {row.sales_division && (
                        <div className="text-[10px] text-slate-600">
                          {row.sales_division} {row.sales_area ? `• ${row.sales_area}` : ''}
                        </div>
                      )}
                    </td>

                    <td className="px-3 py-1.5 max-w-[230px]">
                      <div className="font-medium text-slate-900 text-xs truncate" title={row.customer_name ?? ''}>
                        {row.customer_name || '-'}
                      </div>
                      <div className="text-[11px] font-mono text-slate-600">
                        {row.customer_code || '-'}
                      </div>
                    </td>

                    <td className="px-3 py-1.5 whitespace-nowrap">
                      <div className="font-mono text-xs font-medium text-slate-900">
                        {row.document_number || '-'}
                      </div>
                      {(row.billing_number_new || row.sale_order) && (
                        <div className="font-mono text-[10px] text-slate-600">
                          {row.billing_number_new ? `Bill:${row.billing_number_new}` : ''}
                          {row.billing_number_new && row.sale_order ? ' ' : ''}
                          {row.sale_order ? `SO:${row.sale_order}` : ''}
                        </div>
                      )}
                    </td>

                    <td className="px-3 py-1.5 whitespace-nowrap">
                      {row.doc_type ? (
                        <span
                          className={`inline-flex px-1.5 py-0.5 rounded text-[11px] font-semibold border ${docTypeBadgeClass(
                            row.doc_type
                          )}`}
                        >
                          {row.doc_type}
                        </span>
                      ) : (
                        <span className="text-slate-400">-</span>
                      )}
                    </td>

                    <td className="px-3 py-1.5 max-w-[210px]">
                      <div className="text-xs text-slate-900 truncate" title={row.description ?? ''}>
                        {row.description || '-'}
                      </div>
                      {row.material_code && (
                        <div className="font-mono text-[10px] text-slate-600">
                          {row.material_code}
                        </div>
                      )}
                    </td>

                    <td className="px-3 py-1.5 whitespace-nowrap text-right tabular-nums text-xs font-semibold text-slate-900">
                      {formatNumber(row.quantity)}
                    </td>

                    <td className="px-3 py-1.5 whitespace-nowrap text-right tabular-nums text-xs text-slate-600">
                      {row.deposit_unit_value !== null ? formatCurrency(row.deposit_unit_value) : '-'}
                    </td>

                    <td
                      className={`px-3 py-1.5 whitespace-nowrap text-right tabular-nums text-xs font-bold ${
                        row.total_amount < 0 ? 'text-[#DC2626]' : 'text-[#047857]'
                      }`}
                    >
                      {formatCurrency(row.total_amount)}
                    </td>

                    <td className="px-3 py-1.5 max-w-[180px]">
                      {row.return_ref && (
                        <span className="inline-flex items-center bg-purple-50 text-purple-800 border border-purple-200 text-[10px] font-semibold px-1.5 py-0.5 rounded mr-1">
                          Ret: {row.return_ref}
                        </span>
                      )}
                      {row.remark ? (
                        <span className="text-[11px] text-slate-700 line-clamp-1" title={row.remark}>
                          {row.remark}
                        </span>
                      ) : !row.return_ref ? (
                        <span className="text-slate-500 text-[11px] inline-flex items-center gap-1">
                          <FileText className="w-3 h-3" aria-hidden="true" /> รายละเอียด
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards (<640px) */}
        <div className="sm:hidden divide-y divide-slate-100">
          {showSkeleton ? (
            Array.from({ length: 5 }).map((_, idx) => (
              <div key={idx} className="p-3.5 space-y-2 animate-pulse">
                <div className="h-4 bg-slate-100 rounded w-3/4" />
                <div className="h-3 bg-slate-100 rounded w-1/2" />
              </div>
            ))
          ) : rows.length === 0 ? (
            <div className="py-12 text-center text-slate-600 text-sm px-4">
              ไม่พบรายการที่ตรงกับเงื่อนไขการค้นหา
            </div>
          ) : (
            rows.map((row) => (
              <button
                key={row.id}
                type="button"
                onClick={(e) => onSelectRow(row, e.currentTarget)}
                className="w-full text-left p-3.5 hover:bg-sky-50/50 space-y-1.5 cursor-pointer"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-slate-900 truncate">
                      {row.customer_name || '-'}
                    </div>
                    <div className="text-xs font-mono text-slate-600">
                      {row.customer_code || '-'} • {row.is_opening_balance ? 'ยอดยกมา' : row.posting_date || '-'}
                    </div>
                  </div>
                  {row.doc_type && (
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded text-[11px] font-semibold border ${docTypeBadgeClass(
                        row.doc_type
                      )}`}
                    >
                      {row.doc_type}
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-700 truncate">
                  {row.description || '-'} {row.document_number ? `• Doc: ${row.document_number}` : ''}
                </div>
                <div className="flex items-center justify-between text-xs pt-0.5 tabular-nums">
                  <span className="text-slate-700 font-medium">
                    จำนวน: <strong>{formatNumber(row.quantity)}</strong> ถัง
                  </span>
                  <span
                    className={`font-bold ${
                      row.total_amount < 0 ? 'text-[#DC2626]' : 'text-[#047857]'
                    }`}
                  >
                    {formatCurrency(row.total_amount)} ฿
                  </span>
                </div>
              </button>
            ))
          )}
        </div>

        {/* Pagination Footer */}
        {pagination && (
          <div className="px-3.5 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs text-slate-700">
            <div className="flex flex-wrap items-center justify-center gap-2">
              <span className="tabular-nums">
                หน้า <strong className="text-slate-900">{formatNumber(pagination.page)}</strong>{' '}
                {summaryTruncated ? (
                  <>(มากกว่า {formatNumber(summary?.count ?? 2000)} รายการ)</>
                ) : (
                  <>
                    / <strong className="text-slate-900">{formatNumber(pagination.totalPages)}</strong>{' '}
                    (รวม {formatNumber(pagination.total)} รายการ)
                  </>
                )}
              </span>
              <select
                aria-label="จำนวนแถวต่อหน้า"
                value={filters.limit}
                onChange={(e) => onUpdate({ limit: Number(e.target.value), page: 1 })}
                className="min-h-[30px] bg-white border border-slate-200 rounded-md px-2 py-0.5 text-xs cursor-pointer"
              >
                <option value={50}>50 แถว/หน้า</option>
                <option value={100}>100 แถว/หน้า</option>
                <option value={200}>200 แถว/หน้า</option>
              </select>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="หน้าแรก"
                disabled={pagination.page <= 1}
                onClick={() => onUpdate({ page: 1 })}
                className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-md border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronsLeft className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                disabled={pagination.page <= 1}
                onClick={() => onUpdate({ page: pagination.page - 1 })}
                className="min-h-[32px] inline-flex items-center gap-1 px-2.5 rounded-md border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                ก่อนหน้า
              </button>
              <button
                type="button"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => onUpdate({ page: pagination.page + 1 })}
                className="min-h-[32px] inline-flex items-center gap-1 px-2.5 rounded-md border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                ถัดไป
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="หน้าสุดท้าย"
                disabled={summaryTruncated || pagination.page >= pagination.totalPages}
                onClick={() => onUpdate({ page: pagination.totalPages })}
                className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-md border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronsRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
