import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, FileText } from 'lucide-react';
import type { DepositRow, DepositsResponse, FilterState } from '../types';
import { docTypeBadgeClass, formatCurrency, formatNumber } from '../format';

interface TransactionTableProps {
  data: DepositsResponse | null;
  loading: boolean;
  filters: FilterState;
  onUpdate: (patch: Partial<FilterState>) => void;
  onSelectRow: (row: DepositRow) => void;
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

  return (
    <div className="space-y-3">
      {/* Live KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white rounded-xl border border-slate-200/90 px-4 py-3 shadow-xs">
          <div className="text-xs font-medium text-slate-500">รายการที่พบตามตัวกรอง</div>
          <div className="text-xl font-bold text-slate-900 tabular-nums mt-0.5">
            {summary ? formatNumber(summary.count) : '—'}{' '}
            <span className="text-xs font-normal text-slate-500">รายการ</span>
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200/90 px-4 py-3 shadow-xs">
          <div className="text-xs font-medium text-slate-500">ผลรวมจำนวนถัง (Quantity)</div>
          <div className="text-xl font-bold text-sky-700 tabular-nums mt-0.5">
            {summary ? formatNumber(summary.total_qty) : '—'}{' '}
            <span className="text-xs font-normal text-slate-500">EA</span>
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200/90 px-4 py-3 shadow-xs">
          <div className="text-xs font-medium text-slate-500">ผลรวมเงินมัดจำ (Total Amount)</div>
          <div
            className={`text-xl font-bold tabular-nums mt-0.5 ${
              (summary?.total_amount ?? 0) < 0 ? 'text-rose-600' : 'text-emerald-700'
            }`}
          >
            {summary ? formatCurrency(summary.total_amount) : '—'}{' '}
            <span className="text-xs font-normal text-slate-500">บาท</span>
          </div>
        </div>
      </div>

      {/* Data Table */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                {COLUMNS.map((col) => {
                  const sortable = col.key !== 'description';
                  const active = filters.sortBy === col.key;
                  return (
                    <th
                      key={col.key}
                      onClick={() => sortable && toggleSort(col.key)}
                      className={`px-3.5 py-3 whitespace-nowrap select-none ${
                        col.align === 'right' ? 'text-right' : 'text-left'
                      } ${sortable ? 'cursor-pointer hover:bg-slate-100/80' : ''}`}
                    >
                      <span className="inline-flex items-center gap-1">
                        <span>{col.label}</span>
                        {sortable &&
                          (active ? (
                            filters.sortDir === 'asc' ? (
                              <ArrowUp className="w-3.5 h-3.5 text-sky-600" />
                            ) : (
                              <ArrowDown className="w-3.5 h-3.5 text-sky-600" />
                            )
                          ) : (
                            <ArrowUpDown className="w-3 h-3 text-slate-300" />
                          ))}
                      </span>
                    </th>
                  );
                })}
                <th className="px-3.5 py-3 whitespace-nowrap">หมายเหตุ / Return</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-14 text-center text-slate-400 text-sm">
                    กำลังค้นหาข้อมูล...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-14 text-center text-slate-400 text-sm">
                    ไม่พบรายการที่ตรงกับเงื่อนไขการค้นหา
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => onSelectRow(row)}
                    className={`hover:bg-sky-50/50 cursor-pointer transition ${
                      loading ? 'opacity-60' : ''
                    }`}
                  >
                    <td className="px-3.5 py-2.5 whitespace-nowrap">
                      {row.is_opening_balance ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                          ยอดยกมา
                        </span>
                      ) : (
                        <div className="tabular-nums text-slate-800 font-medium text-xs">
                          {row.posting_date || '-'}
                        </div>
                      )}
                      {row.sales_division && (
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {row.sales_division} {row.sales_area ? `• ${row.sales_area}` : ''}
                        </div>
                      )}
                    </td>

                    <td className="px-3.5 py-2.5 max-w-[260px]">
                      <div className="font-medium text-slate-900 truncate" title={row.customer_name ?? ''}>
                        {row.customer_name || '-'}
                      </div>
                      <div className="text-xs font-mono text-slate-500">
                        {row.customer_code || '-'}
                      </div>
                    </td>

                    <td className="px-3.5 py-2.5 whitespace-nowrap">
                      <div className="font-mono text-xs font-medium text-slate-800">
                        {row.document_number || '-'}
                      </div>
                      {(row.billing_number_new || row.sale_order) && (
                        <div className="font-mono text-[11px] text-slate-400">
                          {row.billing_number_new ? `Bill: ${row.billing_number_new}` : ''}
                          {row.billing_number_new && row.sale_order ? ' | ' : ''}
                          {row.sale_order ? `SO: ${row.sale_order}` : ''}
                        </div>
                      )}
                    </td>

                    <td className="px-3.5 py-2.5 whitespace-nowrap">
                      {row.doc_type ? (
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-semibold border ${docTypeBadgeClass(
                            row.doc_type
                          )}`}
                        >
                          {row.doc_type}
                        </span>
                      ) : (
                        <span className="text-slate-300">-</span>
                      )}
                    </td>

                    <td className="px-3.5 py-2.5 max-w-[230px]">
                      <div className="text-xs text-slate-800 truncate" title={row.description ?? ''}>
                        {row.description || '-'}
                      </div>
                      {row.material_code && (
                        <div className="font-mono text-[11px] text-slate-400">
                          {row.material_code}
                        </div>
                      )}
                    </td>

                    <td className="px-3.5 py-2.5 whitespace-nowrap text-right tabular-nums font-medium text-slate-800">
                      {formatNumber(row.quantity)}
                    </td>

                    <td className="px-3.5 py-2.5 whitespace-nowrap text-right tabular-nums text-xs text-slate-500">
                      {row.deposit_unit_value !== null ? formatCurrency(row.deposit_unit_value) : '-'}
                    </td>

                    <td
                      className={`px-3.5 py-2.5 whitespace-nowrap text-right tabular-nums font-semibold ${
                        row.total_amount < 0 ? 'text-rose-600' : 'text-emerald-700'
                      }`}
                    >
                      {formatCurrency(row.total_amount)}
                    </td>

                    <td className="px-3.5 py-2.5 max-w-[200px]">
                      {row.return_ref && (
                        <span className="inline-flex items-center gap-1 bg-purple-50 text-purple-700 border border-purple-200 text-[11px] font-medium px-2 py-0.5 rounded-md mr-1">
                          Return: {row.return_ref}
                        </span>
                      )}
                      {row.remark ? (
                        <span className="text-xs text-slate-600 line-clamp-1" title={row.remark}>
                          {row.remark}
                        </span>
                      ) : !row.return_ref ? (
                        <span className="text-slate-300 text-xs inline-flex items-center gap-1">
                          <FileText className="w-3 h-3" /> ดูรายละเอียด
                        </span>
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        {pagination && (
          <div className="px-4 py-3 bg-slate-50/70 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
            <div className="flex items-center gap-2">
              <span>
                หน้า <strong className="text-slate-900">{formatNumber(pagination.page)}</strong> จาก{' '}
                <strong className="text-slate-900">{formatNumber(pagination.totalPages)}</strong> (ทั้งหมด{' '}
                {formatNumber(pagination.total)} รายการ)
              </span>
              <select
                value={filters.limit}
                onChange={(e) => onUpdate({ limit: Number(e.target.value), page: 1 })}
                className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs"
              >
                <option value={50}>50 แถว/หน้า</option>
                <option value={100}>100 แถว/หน้า</option>
                <option value={200}>200 แถว/หน้า</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={pagination.page <= 1}
                onClick={() => onUpdate({ page: pagination.page - 1 })}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                ก่อนหน้า
              </button>
              <button
                type="button"
                disabled={pagination.page >= pagination.totalPages}
                onClick={() => onUpdate({ page: pagination.page + 1 })}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
              >
                ถัดไป
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
