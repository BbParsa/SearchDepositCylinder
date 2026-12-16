import { useState } from 'react';
import { BarChart3, ChevronDown, ChevronUp, Layers, PieChart } from 'lucide-react';
import type { FilterState, MetaResponse } from '../types';
import { formatCurrency, formatNumber } from '../format';

interface AnalyticsOverviewProps {
  meta: MetaResponse | null;
  filters: FilterState;
  onUpdate: (patch: Partial<FilterState>) => void;
}

export function AnalyticsOverview({ meta, filters, onUpdate }: AnalyticsOverviewProps) {
  const [open, setOpen] = useState(false);

  if (!meta) return null;

  const divisions = meta.options.sales_division ?? [];
  const years = [...(meta.options.year ?? [])].sort((a, b) => a.value.localeCompare(b.value));
  const topMaterials = (meta.options.material ?? []).slice(0, 5);

  const totalDivCount = divisions.reduce((s, d) => s + d.count, 0) || 1;
  const maxYearCount = Math.max(...years.map((y) => y.count), 1);
  const maxMatCount = Math.max(...topMaterials.map((m) => m.count), 1);

  return (
    <section
      aria-label="ภาพรวมข้อมูลตามหมวดหมู่"
      className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden"
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="analytics-overview-panel"
        className="w-full px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50/80 transition-colors duration-150 cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-7 h-7 rounded-lg bg-sky-50 text-[#0369A1] flex items-center justify-center shrink-0">
            <BarChart3 className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <span className="text-xs sm:text-sm font-semibold text-slate-900">
              ภาพรวมสัดส่วนข้อมูล (คลิกกราฟเพื่อกรองได้ทันที)
            </span>
            <span className="hidden md:inline text-xs text-slate-600 ml-2">
              • แยกตามส่วนขาย ขส./ขภ., รายปี 2018–2026 และ Top 5 ชนิดถัง
            </span>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#0369A1] shrink-0">
          <span>{open ? 'ซ่อนภาพรวม' : 'แสดงภาพรวม'}</span>
          {open ? (
            <ChevronUp className="w-4 h-4" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-4 h-4" aria-hidden="true" />
          )}
        </span>
      </button>

      {open && (
        <div
          id="analytics-overview-panel"
          className="px-4 sm:px-5 pb-5 pt-3 border-t border-slate-100 grid grid-cols-1 lg:grid-cols-3 gap-5"
        >
          {/* 1. Sales Division Breakdown */}
          <div className="space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <PieChart className="w-3.5 h-3.5 text-[#0369A1]" aria-hidden="true" />
              <span>สัดส่วนตามส่วนขาย (ขส. / ขภ.)</span>
            </div>
            <div className="h-3 w-full rounded-full overflow-hidden bg-slate-100 flex">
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
            <div className="space-y-2">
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
                    className={`w-full text-left p-2.5 rounded-xl border transition-colors duration-150 cursor-pointer ${
                      active
                        ? 'border-[#0369A1] bg-sky-50/70'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="inline-flex items-center gap-2 font-semibold text-slate-900">
                        <span
                          className={`w-2.5 h-2.5 rounded-full ${
                            isKhS ? 'bg-[#0369A1]' : 'bg-indigo-500'
                          }`}
                          aria-hidden="true"
                        />
                        {div.label} ({pct.toFixed(1)}%)
                      </span>
                      <span className="tabular-nums font-medium text-slate-700">
                        {formatNumber(div.count)} รายการ
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-600 mt-1 tabular-nums">
                      <span>{formatNumber(div.totalQty)} ถัง</span>
                      <span>{formatCurrency(div.totalAmount)} ฿</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Yearly Bar Distribution */}
          <div className="space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <BarChart3 className="w-3.5 h-3.5 text-[#0369A1]" aria-hidden="true" />
              <span>ปริมาณรายการรายปี (คลิกเพื่อกรองปี)</span>
            </div>
            <div className="grid grid-cols-9 gap-1.5 items-end h-32 pt-4 px-1 bg-slate-50/70 rounded-xl border border-slate-100 p-2.5">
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
                    <span className="text-[10px] tabular-nums text-slate-600 font-medium opacity-0 group-hover:opacity-100 transition-opacity">
                      {y.count >= 1000 ? `${Math.round(y.count / 1000)}k` : y.count}
                    </span>
                    <div
                      style={{ height: `${heightPct}%` }}
                      className={`w-full rounded-t-md transition-colors duration-150 ${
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
                      {y.value.slice(2)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Top 5 Cylinder Types */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <Layers className="w-3.5 h-3.5 text-[#0369A1]" aria-hidden="true" />
              <span>Top 5 ชนิดถัง (คลิกเพื่อกรอง)</span>
            </div>
            <div className="space-y-2">
              {topMaterials.map((m) => {
                const pct = Math.max(4, Math.round((m.count / maxMatCount) * 100));
                const active = filters.material === m.value;
                return (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => onUpdate({ material: active ? '' : m.value, page: 1 })}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg border transition-colors duration-150 cursor-pointer ${
                      active
                        ? 'border-[#0369A1] bg-sky-50/70'
                        : 'border-transparent hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-800 truncate min-w-0">
                        {m.label}
                      </span>
                      <span className="tabular-nums text-[11px] font-semibold text-slate-600 shrink-0">
                        {formatNumber(m.count)}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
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
      )}
    </section>
  );
}
