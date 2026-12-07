import { X } from 'lucide-react';
import type { DepositRow } from '../types';
import { docTypeBadgeClass, formatCurrency, formatNumber } from '../format';

interface DetailDrawerProps {
  row: DepositRow | null;
  onClose: () => void;
  onFilterCustomer: (code: string, name: string) => void;
}

function Field({ label, value, mono = false }: { label: string; value: string | null | undefined; mono?: boolean }) {
  return (
    <div className="py-2 border-b border-slate-100 last:border-b-0 flex justify-between gap-4">
      <span className="text-xs text-slate-500 shrink-0">{label}</span>
      <span
        className={`text-xs font-medium text-slate-900 text-right break-all ${
          mono ? 'font-mono' : ''
        }`}
      >
        {value || '-'}
      </span>
    </div>
  );
}

export function DetailDrawer({ row, onClose, onFilterCustomer }: DetailDrawerProps) {
  if (!row) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-slate-900/35 backdrop-blur-[1px]" onClick={onClose} />
      <div className="relative z-10 w-full max-w-lg bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 bg-slate-50/70">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              {row.is_opening_balance ? (
                <span className="px-2 py-0.5 rounded-md text-xs font-semibold bg-amber-100 text-amber-800">
                  ยอดยกมา
                </span>
              ) : (
                row.doc_type && (
                  <span
                    className={`px-2 py-0.5 rounded-md text-xs font-semibold border ${docTypeBadgeClass(
                      row.doc_type
                    )}`}
                  >
                    {row.doc_type}
                  </span>
                )
              )}
              <span className="text-xs font-mono text-slate-500">
                Excel แถว #{formatNumber(row.excel_row_num)}
              </span>
            </div>
            <h2 className="text-base font-bold text-slate-900 mt-1.5 truncate">
              {row.customer_name || 'ไม่ระบุชื่อร้าน'}
            </h2>
            <p className="text-xs text-slate-500 font-mono">
              Customer: {row.customer_code || '-'} • Doc: {row.document_number || '-'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Highlight Amounts */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="bg-slate-50 rounded-xl p-3 border border-slate-200/80">
              <div className="text-[11px] text-slate-500">จำนวน (Quantity)</div>
              <div className="text-base font-bold text-slate-900 tabular-nums mt-0.5">
                {formatNumber(row.quantity)} {row.su || ''}
              </div>
            </div>
            <div className="bg-slate-50 rounded-xl p-3 border border-slate-200/80">
              <div className="text-[11px] text-slate-500">มัดจำต่อใบ</div>
              <div className="text-base font-bold text-slate-900 tabular-nums mt-0.5">
                {row.deposit_unit_value !== null ? formatCurrency(row.deposit_unit_value) : '-'}
              </div>
            </div>
            <div className="bg-slate-50 rounded-xl p-3 border border-slate-200/80">
              <div className="text-[11px] text-slate-500">มูลค่ารวม ({row.lcurr || 'THB'})</div>
              <div
                className={`text-base font-bold tabular-nums mt-0.5 ${
                  row.total_amount < 0 ? 'text-rose-600' : 'text-emerald-700'
                }`}
              >
                {formatCurrency(row.total_amount)}
              </div>
            </div>
          </div>

          {/* Customer & Sales Area */}
          <section>
            <div className="flex items-center justify-between mb-1.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                ข้อมูลผู้แทนจำหน่ายและพื้นที่
              </h3>
              {row.customer_code && (
                <button
                  type="button"
                  onClick={() => {
                    onFilterCustomer(row.customer_code!, row.customer_name || row.customer_code!);
                    onClose();
                  }}
                  className="text-xs font-semibold text-sky-600 hover:text-sky-800 cursor-pointer"
                >
                  ดูรายการทั้งหมดของร้านนี้ →
                </button>
              )}
            </div>
            <div className="bg-white border border-slate-200 rounded-xl px-3.5">
              <Field label="รหัสลูกค้า (Customer)" value={row.customer_code} mono />
              <Field label="ชื่อผู้แทนจำหน่าย" value={row.customer_name} />
              <Field label="ส่วนขาย" value={row.sales_division} />
              <Field label="เขตการขาย" value={row.sales_area} />
              <Field label="Plant (Plnt)" value={row.plnt} mono />
              <Field label="Business Area (BA)" value={row.ba} mono />
            </div>
          </section>

          {/* SAP Document References */}
          <section>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              เอกสารอ้างอิง SAP
            </h3>
            <div className="bg-white border border-slate-200 rounded-xl px-3.5">
              <Field label="Document Number" value={row.document_number} mono />
              <Field label="Doc. Type" value={row.doc_type} mono />
              <Field label="Posting Date" value={row.posting_date} mono />
              <Field label="Doc.Date" value={row.doc_date} mono />
              <Field label="Sale Order" value={row.sale_order} mono />
              <Field label="Mat. Doc." value={row.mat_doc} mono />
              <Field label="Mat.Doc_New" value={row.mat_doc_new} mono />
              <Field label="Billing Number" value={row.billing_number} mono />
              <Field label="Billing Number_New" value={row.billing_number_new} mono />
              <Field label="Clrng doc." value={row.clrng_doc} mono />
              <Field label="Reference Key 3" value={row.reference_key_3} mono />
            </div>
          </section>

          {/* Cylinder & Tracking Info */}
          <section>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              รายละเอียดถังและการติดตาม
            </h3>
            <div className="bg-white border border-slate-200 rounded-xl px-3.5">
              <Field label="Material" value={row.material_code} mono />
              <Field label="Description" value={row.description} />
              <Field label="Year / DocDateYear" value={`${row.year || '-'} / ${row.doc_date_year || '-'}`} mono />
              <Field label="Return" value={row.return_ref} />
              <Field label="Used" value={row.used_flag} />
              <Field label="User name" value={row.user_name} mono />
              <Field label="หมายเหตุ" value={row.remark} />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
