import { useState } from 'react';
import { BarChart3, ChevronDown, ChevronUp, Layers } from 'lucide-react';
import type { FilterState, MetaResponse } from '../types';
import { formatCurrency, formatNumber } from '../format';

interface AnalyticsOverviewProps {
  meta: MetaResponse | null;
  filters: FilterState;
  onUpdate: (patch: Partial<FilterState>) => void;
}

export function AnalyticsOverview({ meta, filters, onUpdate }: AnalyticsOverviewProps) {
  const [open, setOpen] = useState(true);

  if (!meta) return null;

  const divisions = meta.options.sales_division ?? [];
  const years = [...(meta.options.year ?? [])]
    .filter((y) => /^\d{4}$/.test(y.value))
    .sort((a, b) => a.value.localeCompare(b.value));
  const topMaterials = (meta.options.material ?? []).slice(0, 4);

  if (divisions.length === 0 && years.length === 0) return null;

  const totalDivCount = divisions.reduce((s, d) => s + d.count, 0) || 1;
  const maxYearCount = Math.max(...years.map((y) => y.count), 1);
  const maxMatCount = Math.max(...topMaterials.map((m) => m.count), 1);

  return (
    <section
      aria-label="ภาพรวมข้อมูลตามหมวดหมู่"
      className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden"
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="analytics-overview-panel"
        className="w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left hover:bg-slate-50 transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          <BarChart3 className="w-4 h-4 text-[#0369A1] shrink-0" aria-hidden="true" />
          <span className="text-xs font-bold text-slate-900 truncate">
            สรุปภาพรวม ขส./ขภ. • รายปี • ชนิดถัง (คลิกที่กราฟเพื่อกรองตารางได้ทันที)
          </span>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0369A1] shrink-0">
          <span>{open ? 'ย่อกราฟ' : 'แสดงกราฟ'}</span>
          {open ? (
            <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
          )}
        </span>
      </button>

      {open && (
        <div
          id="analytics-overview-panel"
          className="px-3.5 pb-3.5 pt-2.5 border-t border-slate-100 grid grid-cols-1 xl:grid-cols-12 gap-3.5"
        >
          {/* 1. Sales Division + Top Materials (5 cols) */}
          <div className="xl:col-span-6 space-y-2.5">
            <div className="h-2.5 w-full rounded-full overflow-hidden bg-slate-100 flex">
              {divisions.map((div) => {
                const pct = (div.count / totalDivCount) * 100;
                const isKhS = div.value === 'ขส.';
                return (
                  <div
                    key={div.value}
                    style={{ width: `${pct}%` }}
                    className={isKhS ? 'bg-[#0369A1]' : 'bg-indigo-500'}
                    title={`${div.label}: ${formatNumber(div.count)} รายการ (${pct.toFixed(1)}%)`}
                  />
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {divisions.map((div) => {
                const pct = (div.count / totalDivCount) * 100;
                const active = filters.salesDivision === div.value;
                const isKhS = div.value === 'ขส.';
                return (
                  <button
                    key={div.value}
                    type="button"
                    onClick={() =>
                      onUpdate({
                        salesDivision: active ? '' : div.value,
                        page: 1,
                      })
                    }
                    className={`text-left px-2.5 py-2 rounded-lg border transition-colors cursor-pointer ${
                      active
                        ? 'border-[#0369A1] bg-sky-50/70'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-1.5 font-bold text-slate-900">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            isKhS ? 'bg-[#0369A1]' : 'bg-indigo-500'
                          }`}
                          aria-hidden="true"
                        />
                        {div.label} ({pct.toFixed(1)}%)
                      </span>
                      <span className="tabular-nums text-[11px] font-semibold text-slate-700">
                        {formatNumber(div.count)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-600 mt-0.5 tabular-nums">
                      <span>{formatNumber(div.totalQty)} ถัง</span>
                      <span>{formatCurrency(div.totalAmount)} ฿</span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="space-y-1 pt-0.5">
              <div className="flex items-center gap-1 text-[11px] font-bold text-slate-700">
                <Layers className="w-3 h-3 text-[#0369A1]" aria-hidden="true" />
                <span>Top ชนิดถัง</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {topMaterials.map((m) => {
                  const pct = Math.max(4, Math.round((m.count / maxMatCount) * 100));
                  const active = filters.material === m.value;
                  return (
                    <button
                      key={m.value}
                      type="button"
                      onClick={() => onUpdate({ material: active ? '' : m.value, page: 1 })}
                      className={`text-left px-2 py-1 rounded-md border transition-colors cursor-pointer ${
                        active
                          ? 'border-[#0369A1] bg-sky-50/70'
                          : 'border-slate-100 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-medium text-slate-800 truncate min-w-0">
                          {m.label}
                        </span>
                        <span className="tabular-nums font-semibold text-slate-600 shrink-0">
                          {formatNumber(m.count)}
                        </span>
                      </div>
                      <div className="mt-1 h-1 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          style={{ width: `${pct}%` }}
                          className={`h-full rounded-full ${
                            active ? 'bg-[#0F172A]' : 'bg-[#0369A1]'
                          }`}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 2. Yearly Bar Chart (6 cols) */}
          <div className="xl:col-span-6 flex flex-col justify-between bg-slate-50/70 rounded-lg border border-slate-200/80 p-2.5">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-700 mb-1">
              <span>จำนวนรายการแยกตามปี (คลิกแท่งเพื่อกรองปี)</span>
              <span className="font-normal text-slate-600">2018 – 2026</span>
            </div>
            <div className="grid grid-cols-9 gap-1.5 items-end h-28 pt-3">
              {years.map((y) => {
                const heightPct = Math.max(10, Math.round((y.count / maxYearCount) * 100));
                const active = filters.year === y.value;
                return (
                  <button
                    key={y.value}
                    type="button"
                    onClick={() => onUpdate({ year: active ? '' : y.value, page: 1 })}
                    title={`ปี ${y.label}: ${formatNumber(y.count)} รายการ • ${formatNumber(y.totalQty)} ถัง`}
                    className="h-full flex flex-col items-center justify-end gap-1 group cursor-pointer"
                  >
                    <span className="text-[10px] tabular-nums text-slate-700 font-semibold">
                      {y.count >= 1000 ? `${Math.round(y.count / 1000)}k` : y.count}
                    </span>
                    <div
                      style={{ height: `${heightPct}%` }}
                      className={`w-full max-w-[34px] rounded-t-md transition-colors ${
                        active
                          ? 'bg-[#0F172A]'
                          : 'bg-[#0369A1]/80 group-hover:bg-[#0369A1]'
                      }`}
                    />
                    <span
                      className={`text-[10px] tabular-nums ${
                        active ? 'font-bold text-[#0F172A]' : 'text-slate-600'
                      }`}
                    >
                      {y.value}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
