import { useEffect, useRef, useState } from 'react';
import {
  Database,
  Flame,
  RefreshCw,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import type { CustomerSummary, FilterState, MetaResponse } from '../types';
import { formatCurrency, formatNumber, formatSyncDateTime } from '../format';

interface SidebarFiltersProps {
  filters: FilterState;
  meta: MetaResponse | null;
  customers: CustomerSummary[];
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onUpdate: (patch: Partial<FilterState>) => void;
  onReset: () => void;
}

export function SidebarFilters({
  filters,
  meta,
  customers,
  mobileOpen,
  onCloseMobile,
  onUpdate,
  onReset,
}: SidebarFiltersProps) {
  const [searchInput, setSearchInput] = useState(filters.q);
  const [showDropdown, setShowDropdown] = useState(false);
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const boxRef = useRef<HTMLFormElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSearchInput(filters.q);
  }, [filters.q]);

  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      e.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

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

  useEffect(() => {
    setHighlightIdx(-1);
  }, [trimmed]);

  const selectDealer = (d: CustomerSummary) => {
    setShowDropdown(false);
    setHighlightIdx(-1);
    setSearchInput('');
    onUpdate({
      q: '',
      customer: d.customer_code,
      customerLabel: `${d.customer_code} — ${d.customer_name}`,
      page: 1,
    });
  };

  const submitSearch = () => {
    setShowDropdown(false);
    setHighlightIdx(-1);
    onUpdate({ q: searchInput.trim(), page: 1 });
  };

  const hasAnyFilter = Boolean(
    filters.q ||
      filters.customer ||
      filters.salesDivision ||
      filters.salesArea ||
      filters.year ||
      filters.docType ||
      filters.material ||
      filters.dateFrom ||
      filters.dateTo ||
      filters.onlyReturn ||
      filters.openingMode !== 'all'
  );

  const totalRows = meta?.metadata.total_rows ? Number(meta.metadata.total_rows) : 0;
  const reportAsOf = meta?.metadata.report_as_of;
  const lastSynced = meta?.metadata.last_synced_at;

  const sidebarContent = (
    <div className="dark-sidebar h-full flex flex-col bg-[#0F172A] text-slate-100 select-none">
      {/* Brand Header */}
      <div className="px-4 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-[#0369A1] text-white flex items-center justify-center shrink-0 shadow-xs">
            <Flame className="w-4 h-4" strokeWidth={2} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-white leading-tight truncate">
              เงินมัดจำถังก๊าซ
            </div>
            <div className="text-[11px] text-slate-300 truncate">
              รวม ขส. / ขภ. • PTTOR
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="ปิดแถบตัวกรอง"
          className="lg:hidden p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      {/* Scrollable Filter Controls */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3.5 space-y-4">
        {/* Omnibox (Autocomplete is instant 0-read; full DB search runs on Enter or Search button) */}
        <form
          ref={boxRef}
          onSubmit={(e) => {
            e.preventDefault();
            submitSearch();
          }}
          className="relative"
        >
          <label
            htmlFor="omnibox-search"
            className="block text-[11px] font-semibold uppercase tracking-wider text-slate-300 mb-1.5"
          >
            ค้นหาอัจฉริยะ (กด /)
          </label>
          <div className="flex gap-1.5">
            <div className="relative flex-1 min-w-0">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                ref={inputRef}
                id="omnibox-search"
                type="text"
                role="combobox"
                aria-expanded={showDropdown && matchedDealers.length > 0 && !filters.customer}
                aria-controls="dealer-autocomplete-list"
                aria-autocomplete="list"
                value={searchInput}
                onFocus={() => setShowDropdown(true)}
                onChange={(e) => {
                  setSearchInput(e.target.value);
                  setShowDropdown(true);
                }}
                onKeyDown={(e) => {
                  const listVisible = showDropdown && matchedDealers.length > 0 && !filters.customer;
                  if (e.key === 'ArrowDown' && listVisible) {
                    e.preventDefault();
                    setHighlightIdx((i) => (i + 1) % matchedDealers.length);
                  } else if (e.key === 'ArrowUp' && listVisible) {
                    e.preventDefault();
                    setHighlightIdx((i) => (i <= 0 ? matchedDealers.length - 1 : i - 1));
                  } else if (e.key === 'Escape') {
                    setShowDropdown(false);
                    setHighlightIdx(-1);
                  } else if (e.key === 'Enter') {
                    if (listVisible && highlightIdx >= 0 && matchedDealers[highlightIdx]) {
                      e.preventDefault();
                      selectDealer(matchedDealers[highlightIdx]);
                    }
                  }
                }}
                placeholder="ชื่อร้าน หรือเลข Doc/Billing..."
                className="w-full min-h-[38px] pl-8 pr-7 py-1.5 bg-slate-800/90 border border-slate-700 rounded-lg text-xs text-white placeholder:text-slate-400 focus:bg-slate-800 focus:border-sky-400 transition-colors"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    if (filters.q) onUpdate({ q: '', page: 1 });
                    inputRef.current?.focus();
                  }}
                  aria-label="ล้างคำค้นหา"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-1 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
            <button
              type="submit"
              className="min-h-[38px] px-2.5 rounded-lg bg-[#0369A1] hover:bg-sky-600 text-white text-xs font-semibold shrink-0 cursor-pointer transition-colors"
            >
              ค้นหา
            </button>
          </div>
          <p className="text-[10px] text-slate-400 mt-1">
            พิมพ์ชื่อร้านเพื่อเลือก หรือกด Enter / ค้นหาสำหรับเลขเอกสาร
          </p>

          {showDropdown && matchedDealers.length > 0 && !filters.customer && (
            <div className="absolute z-40 left-0 right-0 mt-1.5 bg-white text-slate-900 border border-slate-200 rounded-xl shadow-2xl overflow-hidden">
              <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-100 text-[11px] font-medium text-slate-600">
                เลือกผู้แทนฯ หรือกด Enter เพื่อค้นทุกคอลัมน์
              </div>
              <ul
                id="dealer-autocomplete-list"
                role="listbox"
                className="divide-y divide-slate-100 max-h-64 overflow-y-auto"
              >
                {matchedDealers.map((d, idx) => (
                  <li key={d.customer_code} role="option" aria-selected={highlightIdx === idx}>
                    <button
                      type="button"
                      onClick={() => selectDealer(d)}
                      className={`w-full px-3 py-2 text-left transition-colors cursor-pointer ${
                        highlightIdx === idx ? 'bg-sky-50' : 'hover:bg-sky-50/70'
                      }`}
                    >
                      <div className="text-xs font-semibold text-slate-900 truncate">
                        {d.customer_name}
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-600 mt-0.5 tabular-nums">
                        <span className="font-mono text-[#0369A1]">{d.customer_code}</span>
                        <span>{formatCurrency(d.net_amount)} ฿</span>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </form>

        {/* Division Segmented */}
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
            ส่วนขาย
          </div>
          <div role="group" aria-label="ส่วนขาย" className="grid grid-cols-3 gap-1 bg-slate-800/80 p-1 rounded-lg border border-slate-700/70">
            {[
              { value: '', label: 'ทั้งหมด' },
              { value: 'ขส.', label: 'ขส.' },
              { value: 'ขภ.', label: 'ขภ.' },
            ].map((div) => {
              const active = filters.salesDivision === div.value;
              return (
                <button
                  key={div.value || 'all'}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onUpdate({ salesDivision: div.value, page: 1 })}
                  className={`py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#0369A1] text-white shadow-xs'
                      : 'text-slate-300 hover:text-white hover:bg-slate-700/60'
                  }`}
                >
                  {div.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Dropdown Filters */}
        <div className="space-y-2.5">
          <div>
            <label htmlFor="sb-area" className="block text-[11px] font-medium text-slate-300 mb-1">
              เขตการขาย
            </label>
            <select
              id="sb-area"
              value={filters.salesArea}
              onChange={(e) => onUpdate({ salesArea: e.target.value, page: 1 })}
              className="w-full min-h-[36px] text-xs bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white cursor-pointer"
            >
              <option value="">ทุกเขตการขาย</option>
              {(meta?.options.sales_area ?? []).map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label} ({formatNumber(opt.count)})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="sb-year" className="block text-[11px] font-medium text-slate-300 mb-1">
                ปี (Year)
              </label>
              <select
                id="sb-year"
                value={filters.year}
                onChange={(e) => onUpdate({ year: e.target.value, page: 1 })}
                className="w-full min-h-[36px] text-xs bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-white cursor-pointer"
              >
                <option value="">ทุกปี</option>
                <option value="__OPENING__">ยอดยกมา</option>
                {(meta?.options.year ?? []).map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label} ({formatNumber(opt.count)})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="sb-doctype" className="block text-[11px] font-medium text-slate-300 mb-1">
                Doc. Type
              </label>
              <select
                id="sb-doctype"
                value={filters.docType}
                onChange={(e) => onUpdate({ docType: e.target.value, page: 1 })}
                className="w-full min-h-[36px] text-xs bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-white cursor-pointer"
              >
                <option value="">ทั้งหมด</option>
                {(meta?.options.doc_type ?? []).map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label} ({formatNumber(opt.count)})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="sb-material" className="block text-[11px] font-medium text-slate-300 mb-1">
              ชนิดถัง (Material)
            </label>
            <select
              id="sb-material"
              value={filters.material}
              onChange={(e) => onUpdate({ material: e.target.value, page: 1 })}
              className="w-full min-h-[36px] text-xs bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white cursor-pointer"
            >
              <option value="">ทุกชนิดถัง</option>
              {(meta?.options.material ?? []).map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.value} — {opt.label} ({formatNumber(opt.count)})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Date Range & Special Toggles */}
        <div className="pt-3 border-t border-slate-800 space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="sb-date-from" className="block text-[11px] font-medium text-slate-300 mb-1">
                ตั้งแต่
              </label>
              <input
                id="sb-date-from"
                type="date"
                value={filters.dateFrom}
                onChange={(e) => onUpdate({ dateFrom: e.target.value, page: 1 })}
                className="w-full min-h-[34px] text-[11px] bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-white"
              />
            </div>
            <div>
              <label htmlFor="sb-date-to" className="block text-[11px] font-medium text-slate-300 mb-1">
                ถึงวันที่
              </label>
              <input
                id="sb-date-to"
                type="date"
                value={filters.dateTo}
                onChange={(e) => onUpdate({ dateTo: e.target.value, page: 1 })}
                className="w-full min-h-[34px] text-[11px] bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-white"
              />
            </div>
          </div>

          <div>
            <label htmlFor="sb-opening" className="block text-[11px] font-medium text-slate-300 mb-1">
              ประเภทรายการ
            </label>
            <select
              id="sb-opening"
              value={filters.openingMode}
              onChange={(e) =>
                onUpdate({
                  openingMode: e.target.value as FilterState['openingMode'],
                  page: 1,
                })
              }
              className="w-full min-h-[36px] text-xs bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1.5 text-white cursor-pointer"
            >
              <option value="all">ทั้งหมด (ยอดยกมา + เคลื่อนไหว)</option>
              <option value="movement">เฉพาะรายการเคลื่อนไหวปกติ</option>
              <option value="opening">เฉพาะยอดยกมา (Opening)</option>
            </select>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer pt-0.5">
            <input
              type="checkbox"
              checked={filters.onlyReturn}
              onChange={(e) => onUpdate({ onlyReturn: e.target.checked, page: 1 })}
              className="w-4 h-4 rounded border-slate-600 bg-slate-800 text-sky-500"
            />
            <span>เฉพาะรายการที่มี Return</span>
          </label>
        </div>

        {hasAnyFilter && (
          <button
            type="button"
            onClick={onReset}
            className="w-full min-h-[36px] inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-rose-300 hover:text-white bg-rose-950/50 hover:bg-rose-900/70 border border-rose-800/60 rounded-lg px-3 py-1.5 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            ล้างตัวกรองทั้งหมด
          </button>
        )}
      </div>

      {/* Sync Metadata Footer */}
      <div className="px-4 py-3 border-t border-slate-800 bg-slate-900/60 text-[11px] text-slate-300 space-y-1 shrink-0 tabular-nums">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5">
            <Database className="w-3.5 h-3.5 text-sky-400" aria-hidden="true" />
            <span>{formatNumber(totalRows)} แถว</span>
          </span>
          {reportAsOf && (
            <span className="px-1.5 py-0.5 rounded bg-sky-950 text-sky-300 border border-sky-800/80 font-medium">
              ณ {reportAsOf}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 text-slate-400">
          <RefreshCw className="w-3 h-3 shrink-0" aria-hidden="true" />
          <span className="truncate">ซิงค์: {formatSyncDateTime(lastSynced)}</span>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sticky Sidebar */}
      <aside
        aria-label="แถบค้นหาและตัวกรอง"
        className="hidden lg:block w-[272px] shrink-0 sticky top-0 h-screen border-r border-slate-800"
      >
        {sidebarContent}
      </aside>

      {/* Mobile Slide-over Filter Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex" role="dialog" aria-modal="true" aria-label="ตัวกรองข้อมูล">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 w-[280px] max-w-[85vw] h-full shadow-2xl">
            {sidebarContent}
          </div>
        </div>
      )}
    </>
  );
}
