import { useEffect, useRef, useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import type { DepositRow } from '../types';
import { docTypeBadgeClass, formatCurrency, formatNumber } from '../format';

interface DetailDrawerProps {
  row: DepositRow | null;
  onClose: () => void;
  onFilterCustomer: (code: string, name: string) => void;
}

function CopyableField({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string | null | undefined;
  mono?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard failure in restricted contexts
    }
  };

  return (
    <div className="py-2 border-b border-slate-100 last:border-b-0 flex items-center justify-between gap-3">
      <span className="text-xs text-slate-600 shrink-0">{label}</span>
      <div className="flex items-center gap-1.5 min-w-0">
        <span
          className={`text-xs font-medium text-slate-900 text-right break-all ${
            mono ? 'font-mono' : ''
          }`}
        >
          {value || '-'}
        </span>
        {value && mono && (
          <button
            type="button"
            onClick={handleCopy}
            aria-label={`คัดลอก ${label}`}
            title="คัดลอก"
            className="p-1 rounded text-slate-400 hover:text-[#0369A1] hover:bg-sky-50 shrink-0 cursor-pointer transition-colors"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-[#047857]" aria-hidden="true" />
            ) : (
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
        )}
      </div>
    </div>
  );
}

export function DetailDrawer({ row, onClose, onFilterCustomer }: DetailDrawerProps) {
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!row) return;
    closeBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [row, onClose]);

  if (!row) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-title"
    >
      <div
        className="fixed inset-0 bg-slate-900/45 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full max-w-lg bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3 bg-slate-50">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              {row.is_opening_balance ? (
                <span className="px-2 py-0.5 rounded-md text-xs font-semibold bg-amber-100 text-amber-900">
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
              <span className="text-xs font-mono text-slate-600">
                Excel แถว #{formatNumber(row.excel_row_num)}
              </span>
            </div>
            <h2 id="drawer-title" className="text-base font-bold text-[#0F172A] mt-1.5 truncate">
              {row.customer_name || 'ไม่ระบุชื่อร้าน'}
            </h2>
            <p className="text-xs text-slate-600 font-mono">
              Customer: {row.customer_code || '-'} • Doc: {row.document_number || '-'}
            </p>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างรายละเอียด"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 cursor-pointer"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Highlight Amounts */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
              <div className="text-[11px] text-slate-600">จำนวน (Quantity)</div>
              <div className="text-base font-bold text-[#0F172A] tabular-nums mt-0.5">
                {formatNumber(row.quantity)} {row.su || ''}
              </div>
            </div>
            <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
              <div className="text-[11px] text-slate-600">มัดจำต่อใบ</div>
              <div className="text-base font-bold text-[#0F172A] tabular-nums mt-0.5">
                {row.deposit_unit_value !== null ? formatCurrency(row.deposit_unit_value) : '-'}
              </div>
            </div>
            <div className="bg-slate-50 rounded-xl p-3 border border-slate-200">
              <div className="text-[11px] text-slate-600">มูลค่ารวม ({row.lcurr || 'THB'})</div>
              <div
                className={`text-base font-bold tabular-nums mt-0.5 ${
                  row.total_amount < 0 ? 'text-[#DC2626]' : 'text-[#047857]'
                }`}
              >
                {formatCurrency(row.total_amount)}
              </div>
            </div>
          </div>

          {/* Customer & Sales Area */}
          <section>
            <div className="flex items-center justify-between mb-1.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
                ข้อมูลผู้แทนจำหน่ายและพื้นที่
              </h3>
              {row.customer_code && (
                <button
                  type="button"
                  onClick={() => {
                    onFilterCustomer(row.customer_code!, row.customer_name || row.customer_code!);
                    onClose();
                  }}
                  className="text-xs font-semibold text-[#0369A1] hover:underline cursor-pointer"
                >
                  ดูรายการทั้งหมดของร้านนี้ →
                </button>
              )}
            </div>
            <div className="bg-white border border-slate-200 rounded-xl px-3.5">
              <CopyableField label="รหัสลูกค้า (Customer)" value={row.customer_code} mono />
              <CopyableField label="ชื่อผู้แทนจำหน่าย" value={row.customer_name} />
              <CopyableField label="ส่วนขาย" value={row.sales_division} />
              <CopyableField label="เขตการขาย" value={row.sales_area} />
              <CopyableField label="Plant (Plnt)" value={row.plnt} mono />
              <CopyableField label="Business Area (BA)" value={row.ba} mono />
            </div>
          </section>

          {/* SAP Document References */}
          <section>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
              เอกสารอ้างอิง SAP
            </h3>
            <div className="bg-white border border-slate-200 rounded-xl px-3.5">
              <CopyableField label="Document Number" value={row.document_number} mono />
              <CopyableField label="Doc. Type" value={row.doc_type} mono />
              <CopyableField label="Posting Date" value={row.posting_date} mono />
              <CopyableField label="Doc.Date" value={row.doc_date} mono />
              <CopyableField label="Sale Order" value={row.sale_order} mono />
              <CopyableField label="Mat. Doc." value={row.mat_doc} mono />
              <CopyableField label="Mat.Doc_New" value={row.mat_doc_new} mono />
              <CopyableField label="Billing Number" value={row.billing_number} mono />
              <CopyableField label="Billing Number_New" value={row.billing_number_new} mono />
              <CopyableField label="Clrng doc." value={row.clrng_doc} mono />
              <CopyableField label="Reference Key 3" value={row.reference_key_3} mono />
            </div>
          </section>

          {/* Cylinder & Tracking Info */}
          <section>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
              รายละเอียดถังและการติดตาม
            </h3>
            <div className="bg-white border border-slate-200 rounded-xl px-3.5">
              <CopyableField label="Material" value={row.material_code} mono />
              <CopyableField label="Description" value={row.description} />
              <CopyableField label="Year / DocDateYear" value={`${row.year || '-'} / ${row.doc_date_year || '-'}`} mono />
              <CopyableField label="Return" value={row.return_ref} />
              <CopyableField label="Used" value={row.used_flag} />
              <CopyableField label="User name" value={row.user_name} mono />
              <CopyableField label="หมายเหตุ" value={row.remark} />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
