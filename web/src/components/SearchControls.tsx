import { useEffect, useRef, useState } from 'react';
import { Filter, RotateCcw, Search, SlidersHorizontal, X } from 'lucide-react';
import type { CustomerSummary, FilterState, MetaResponse } from '../types';
import { formatCurrency, formatNumber } from '../format';

interface SearchControlsProps {
  filters: FilterState;
  meta: MetaResponse | null;
  customers: CustomerSummary[];
  onUpdate: (patch: Partial<FilterState>) => void;
  onReset: () => void;
}

export function SearchControls({
  filters,
  meta,
  customers,
  onUpdate,
  onReset,
}: SearchControlsProps) {
  const [searchInput, setSearchInput] = useState(filters.q);
  const [showDropdown, setShowDropdown] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSearchInput(filters.q);
  }, [filters.q]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Debounce free-text search into API filter state (skip <3-char partial typing noise; Enter still works)
  useEffect(() => {
    const trimmedInput = searchInput.trim();
    if (trimmedInput.length > 0 && trimmedInput.length < 3 && filters.q === '') {
      return;
    }
    const timer = setTimeout(() => {
      if (searchInput !== filters.q) {
        onUpdate({ q: trimmedInput.length > 0 && trimmedInput.length < 3 ? '' : searchInput, page: 1 });
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const trimmed = searchInput.trim().toLowerCase();
  const matchedDealers = trimmed
    ? customers
        .filter(
          (c) =>
            c.customer_name.toLowerCase().includes(trimmed) ||
            c.customer_code.toLowerCase().includes(trimmed)
        )
        .slice(0, 8)
    : [];

  const activeFilterCount = [
    filters.customer,
    filters.salesDivision,
    filters.salesArea,
    filters.year,
    filters.docType,
    filters.material,
    filters.dateFrom,
    filters.dateTo,
    filters.onlyReturn ? '1' : '',
    filters.openingMode !== 'all' ? filters.openingMode : '',
  ].filter(Boolean).length;

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-4 sm:p-5 space-y-4">
      {/* Main Search Omnibox + Quick Division Chips */}
      <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center">
        <div ref={boxRef} className="relative flex-1">
          <Search className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchInput}
            onFocus={() => setShowDropdown(true)}
            onChange={(e) => {
              setSearchInput(e.target.value);
              setShowDropdown(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                setShowDropdown(false);
                onUpdate({ q: searchInput, page: 1 });
              }
            }}
            placeholder="ค้นหาชื่อร้านผู้แทนฯ, รหัสลูกค้า, Document, Billing, Sale Order, Mat.Doc., หมายเหตุ..."
            className="w-full pl-11 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/30 focus:border-sky-500 transition"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                onUpdate({ q: '', page: 1 });
              }}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
              title="ล้างคำค้นหา"
            >
              <X className="w-4 h-4" />
            </button>
          )}

          {/* Instant Autocomplete for the 332 Dealers */}
          {showDropdown && matchedDealers.length > 0 && !filters.customer && (
            <div className="absolute z-30 left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
              <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-100 text-xs font-medium text-slate-500 flex justify-between">
                <span>ผู้แทนจำหน่ายที่ตรงกัน (คลิกเพื่อกรองเฉพาะร้าน)</span>
                <span>กด Enter เพื่อค้นหาทุกคอลัมน์</span>
              </div>
              <ul className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
                {matchedDealers.map((d) => (
                  <li key={d.customer_code}>
                    <button
                      type="button"
                      onClick={() => {
                        setShowDropdown(false);
                        setSearchInput('');
                        onUpdate({
                          q: '',
                          customer: d.customer_code,
                          customerLabel: `${d.customer_code} — ${d.customer_name}`,
                          page: 1,
                        });
                      }}
                      className="w-full px-3.5 py-2.5 text-left hover:bg-sky-50/70 flex items-center justify-between gap-3 transition"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 truncate">
                          {d.customer_name}
                        </div>
                        <div className="text-xs text-slate-500 flex items-center gap-2 mt-0.5">
                          <span className="font-mono text-sky-700 bg-sky-50 px-1.5 py-0.5 rounded">
                            {d.customer_code}
                          </span>
                          {d.sales_area && <span>{d.sales_area}</span>}
                          <span>• {formatNumber(d.tx_count)} รายการ</span>
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div className="text-xs font-semibold text-slate-800">
                          {formatCurrency(d.net_amount)} ฿
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {formatNumber(d.net_qty)} ถัง
                        </div>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Division Segmented Filter */}
        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl shrink-0">
          {[
            { value: '', label: 'ทุกส่วนขาย' },
            { value: 'ขส.', label: 'ขส.' },
            { value: 'ขภ.', label: 'ขภ.' },
          ].map((div) => {
            const active = filters.salesDivision === div.value;
            return (
              <button
                key={div.value || 'all'}
                type="button"
                onClick={() => onUpdate({ salesDivision: div.value, page: 1 })}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  active
                    ? 'bg-white text-sky-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {div.label}
              </button>
            );
          })}
        </div>

        {/* Toggle Advanced Filters */}
        <button
          type="button"
          onClick={() => setShowAdvanced((s) => !s)}
          className={`inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border text-xs font-semibold transition cursor-pointer shrink-0 ${
            showAdvanced || activeFilterCount > 0
              ? 'border-sky-200 bg-sky-50 text-sky-700'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" />
          <span>ตัวกรองเพิ่มเติม</span>
          {activeFilterCount > 0 && (
            <span className="bg-sky-600 text-white text-[11px] px-1.5 py-0.2 rounded-full">
              {activeFilterCount}
            </span>
          )}
        </button>
      </div>

      {/* Selected Customer Pill + Core Dropdowns */}
      <div className="flex flex-wrap items-center gap-2.5">
        {filters.customer && (
          <span className="inline-flex items-center gap-1.5 bg-sky-100 text-sky-900 border border-sky-200 text-xs font-semibold px-3 py-1.5 rounded-full">
            <Filter className="w-3.5 h-3.5 text-sky-600" />
            <span>ผู้แทนฯ: {filters.customerLabel || filters.customer}</span>
            <button
              type="button"
              onClick={() => onUpdate({ customer: '', customerLabel: '', page: 1 })}
              className="hover:text-sky-700 ml-0.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </span>
        )}

        <select
          value={filters.salesArea}
          onChange={(e) => onUpdate({ salesArea: e.target.value, page: 1 })}
          className="text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
        >
          <option value="">ทุกเขตการขาย</option>
          {(meta?.options.sales_area ?? []).map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label} ({formatNumber(opt.count)})
            </option>
          ))}
        </select>

        <select
          value={filters.year}
          onChange={(e) => onUpdate({ year: e.target.value, page: 1 })}
          className="text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
        >
          <option value="">ทุกปี (2018–2026)</option>
          <option value="__OPENING__">ยอดยกมา (ไม่มีปี/Doc)</option>
          {(meta?.options.year ?? []).map((opt) => (
            <option key={opt.value} value={opt.value}>
              ปี {opt.label} ({formatNumber(opt.count)})
            </option>
          ))}
        </select>

        <select
          value={filters.docType}
          onChange={(e) => onUpdate({ docType: e.target.value, page: 1 })}
          className="text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
        >
          <option value="">ทุก Doc. Type</option>
          {(meta?.options.doc_type ?? []).map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label} ({formatNumber(opt.count)})
            </option>
          ))}
        </select>

        <select
          value={filters.material}
          onChange={(e) => onUpdate({ material: e.target.value, page: 1 })}
          className="text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-700 max-w-[260px] focus:outline-none focus:ring-2 focus:ring-sky-500/30"
        >
          <option value="">ทุกชนิดถัง (Material)</option>
          {(meta?.options.material ?? []).map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.value} — {opt.label} ({formatNumber(opt.count)})
            </option>
          ))}
        </select>

        {(activeFilterCount > 0 || filters.q) && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-rose-600 px-2 py-1.5 cursor-pointer transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>ล้างทั้งหมด</span>
          </button>
        )}
      </div>

      {/* Collapsible Advanced Filters */}
      {showAdvanced && (
        <div className="pt-3 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Posting Date ตั้งแต่
            </label>
            <input
              type="date"
              value={filters.dateFrom}
              onChange={(e) => onUpdate({ dateFrom: e.target.value, page: 1 })}
              className="w-full text-xs bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/30"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              Posting Date ถึงวันที่
            </label>
            <input
              type="date"
              value={filters.dateTo}
              onChange={(e) => onUpdate({ dateTo: e.target.value, page: 1 })}
              className="w-full text-xs bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/30"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-500 mb-1">
              ประเภทรายการ
            </label>
            <select
              value={filters.openingMode}
              onChange={(e) =>
                onUpdate({
                  openingMode: e.target.value as FilterState['openingMode'],
                  page: 1,
                })
              }
              className="w-full text-xs bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/30"
            >
              <option value="all">ทั้งหมด (ยอดยกมา + เคลื่อนไหว)</option>
              <option value="movement">เฉพาะรายการเคลื่อนไหวปกติ</option>
              <option value="opening">เฉพาะแถวยอดยกมา (Opening)</option>
            </select>
          </div>
          <div className="flex items-end pb-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={filters.onlyReturn}
                onChange={(e) => onUpdate({ onlyReturn: e.target.checked, page: 1 })}
                className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
              />
              <span>เฉพาะรายการที่มี Return (คืนถังทำลาย)</span>
            </label>
          </div>
        </div>
      )}
    </div>
  );
}
