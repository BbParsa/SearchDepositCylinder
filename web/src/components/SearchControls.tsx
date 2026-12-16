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
  const [highlightIdx, setHighlightIdx] = useState(-1);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSearchInput(filters.q);
  }, [filters.q]);

  // Global "/" shortcut focuses the omnibox when not typing in an input/select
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

  const activeChips: Array<{ key: string; label: string; onClear: () => void }> = [];
  if (filters.customer) {
    activeChips.push({
      key: 'customer',
      label: `ผู้แทนฯ: ${filters.customerLabel || filters.customer}`,
      onClear: () => onUpdate({ customer: '', customerLabel: '', page: 1 }),
    });
  }
  if (filters.salesDivision) {
    activeChips.push({
      key: 'div',
      label: `ส่วนขาย: ${filters.salesDivision}`,
      onClear: () => onUpdate({ salesDivision: '', page: 1 }),
    });
  }
  if (filters.salesArea) {
    activeChips.push({
      key: 'area',
      label: `เขต: ${filters.salesArea}`,
      onClear: () => onUpdate({ salesArea: '', page: 1 }),
    });
  }
  if (filters.year) {
    activeChips.push({
      key: 'year',
      label: filters.year === '__OPENING__' ? 'ปี: ยอดยกมา' : `ปี: ${filters.year}`,
      onClear: () => onUpdate({ year: '', page: 1 }),
    });
  }
  if (filters.docType) {
    activeChips.push({
      key: 'docType',
      label: `Type: ${filters.docType}`,
      onClear: () => onUpdate({ docType: '', page: 1 }),
    });
  }
  if (filters.material) {
    const matLabel =
      meta?.options.material.find((m) => m.value === filters.material)?.label || filters.material;
    activeChips.push({
      key: 'material',
      label: `ถัง: ${matLabel}`,
      onClear: () => onUpdate({ material: '', page: 1 }),
    });
  }
  if (filters.dateFrom || filters.dateTo) {
    activeChips.push({
      key: 'dates',
      label: `วันที่: ${filters.dateFrom || '...'} ถึง ${filters.dateTo || '...'}`,
      onClear: () => onUpdate({ dateFrom: '', dateTo: '', page: 1 }),
    });
  }
  if (filters.openingMode !== 'all') {
    activeChips.push({
      key: 'openingMode',
      label: filters.openingMode === 'opening' ? 'เฉพาะยอดยกมา' : 'เฉพาะเคลื่อนไหวปกติ',
      onClear: () => onUpdate({ openingMode: 'all', page: 1 }),
    });
  }
  if (filters.onlyReturn) {
    activeChips.push({
      key: 'onlyReturn',
      label: 'เฉพาะรายการ Return',
      onClear: () => onUpdate({ onlyReturn: false, page: 1 }),
    });
  }

  return (
    <section
      aria-label="ค้นหาและกรองข้อมูล"
      className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 sm:p-5 space-y-3.5"
    >
      {/* Main Search Omnibox + Quick Division Chips */}
      <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center">
        <div ref={boxRef} className="relative flex-1">
          <label htmlFor="omnibox-search" className="sr-only">
            ค้นหาชื่อร้านผู้แทนจำหน่าย รหัสลูกค้า เลขที่เอกสาร หรือหมายเหตุ
          </label>
          <Search
            className="w-5 h-5 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            strokeWidth={1.75}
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
                } else {
                  setShowDropdown(false);
                  onUpdate({ q: searchInput, page: 1 });
                }
              }
            }}
            placeholder="ค้นหาชื่อร้าน, รหัสลูกค้า, Document, Billing, Sale Order, Mat.Doc., หมายเหตุ..."
            className="w-full min-h-[44px] pl-11 pr-14 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-900 placeholder:text-slate-500 focus:bg-white focus:border-[#0369A1] transition-colors duration-150"
          />
          {!searchInput ? (
            <kbd
              aria-hidden="true"
              className="hidden sm:inline-flex items-center justify-center px-2 py-0.5 text-[11px] font-mono font-semibold text-slate-500 bg-white border border-slate-200 rounded-md absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
            >
              /
            </kbd>
          ) : (
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                onUpdate({ q: '', page: 1 });
                inputRef.current?.focus();
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              aria-label="ล้างคำค้นหา"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}

          {/* Instant Autocomplete for the 332 Dealers */}
          {showDropdown && matchedDealers.length > 0 && !filters.customer && (
            <div className="absolute z-30 left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden">
              <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-100 text-xs font-medium text-slate-600 flex justify-between gap-2">
                <span>ผู้แทนจำหน่ายที่ตรงกัน (คลิกหรือใช้ ↑↓ + Enter)</span>
                <span className="hidden sm:inline">กด Enter เพื่อค้นทุกคอลัมน์</span>
              </div>
              <ul
                id="dealer-autocomplete-list"
                role="listbox"
                className="divide-y divide-slate-100 max-h-72 overflow-y-auto"
              >
                {matchedDealers.map((d, idx) => (
                  <li
                    key={d.customer_code}
                    role="option"
                    aria-selected={highlightIdx === idx}
                  >
                    <button
                      type="button"
                      onClick={() => selectDealer(d)}
                      className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 transition-colors duration-150 cursor-pointer ${
                        highlightIdx === idx ? 'bg-sky-50' : 'hover:bg-sky-50/70'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-slate-900 truncate">
                          {d.customer_name}
                        </div>
                        <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2 mt-0.5">
                          <span className="font-mono font-semibold text-[#0369A1] bg-sky-50 px-1.5 py-0.5 rounded">
                            {d.customer_code}
                          </span>
                          {d.sales_area && <span>{d.sales_area}</span>}
                          <span>• {formatNumber(d.tx_count)} รายการ</span>
                        </div>
                      </div>
                      <div className="text-right shrink-0 tabular-nums">
                        <div className="text-xs font-semibold text-slate-900">
                          {formatCurrency(d.net_amount)} ฿
                        </div>
                        <div className="text-[11px] text-slate-600">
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
        <div
          role="group"
          aria-label="กรองตามส่วนขาย"
          className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl shrink-0"
        >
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
                aria-pressed={active}
                onClick={() => onUpdate({ salesDivision: div.value, page: 1 })}
                className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors duration-150 cursor-pointer ${
                  active
                    ? 'bg-white text-[#0369A1] shadow-xs'
                    : 'text-slate-700 hover:text-slate-900 hover:bg-white/60'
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
          aria-expanded={showAdvanced}
          aria-controls="advanced-filters-panel"
          onClick={() => setShowAdvanced((s) => !s)}
          className={`min-h-[44px] inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors duration-150 cursor-pointer shrink-0 ${
            showAdvanced || activeChips.length > 0
              ? 'border-sky-200 bg-sky-50 text-[#0369A1]'
              : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <SlidersHorizontal className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
          <span>ตัวกรองเพิ่มเติม</span>
          {activeChips.length > 0 && (
            <span className="bg-[#0369A1] text-white text-[11px] px-1.5 py-0.2 rounded-full tabular-nums">
              {activeChips.length}
            </span>
          )}
        </button>
      </div>

      {/* Core Dropdowns */}
      <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
        <select
          aria-label="กรองตามเขตการขาย"
          value={filters.salesArea}
          onChange={(e) => onUpdate({ salesArea: e.target.value, page: 1 })}
          className="min-h-[38px] text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800 hover:border-slate-300 cursor-pointer"
        >
          <option value="">ทุกเขตการขาย</option>
          {(meta?.options.sales_area ?? []).map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label} ({formatNumber(opt.count)})
            </option>
          ))}
        </select>

        <select
          aria-label="กรองตามปี"
          value={filters.year}
          onChange={(e) => onUpdate({ year: e.target.value, page: 1 })}
          className="min-h-[38px] text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800 hover:border-slate-300 cursor-pointer"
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
          aria-label="กรองตามประเภทเอกสาร"
          value={filters.docType}
          onChange={(e) => onUpdate({ docType: e.target.value, page: 1 })}
          className="min-h-[38px] text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800 hover:border-slate-300 cursor-pointer"
        >
          <option value="">ทุก Doc. Type</option>
          {(meta?.options.doc_type ?? []).map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label} ({formatNumber(opt.count)})
            </option>
          ))}
        </select>

        <select
          aria-label="กรองตามชนิดถัง"
          value={filters.material}
          onChange={(e) => onUpdate({ material: e.target.value, page: 1 })}
          className="col-span-2 sm:col-span-1 min-h-[38px] text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800 sm:max-w-[270px] hover:border-slate-300 cursor-pointer"
        >
          <option value="">ทุกชนิดถัง (Material)</option>
          {(meta?.options.material ?? []).map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.value} — {opt.label} ({formatNumber(opt.count)})
            </option>
          ))}
        </select>

        {(activeChips.length > 0 || filters.q) && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#DC2626] px-2.5 py-1.5 rounded-lg hover:bg-rose-50 cursor-pointer transition-colors duration-150"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>ล้างทั้งหมด</span>
          </button>
        )}
      </div>

      {/* Active Filter Chips (Compact Label Layout: flex-wrap + min-w-0 truncate + shrink-0 icon) */}
      {activeChips.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-0.5" aria-label="ตัวกรองที่กำลังใช้งาน">
          {activeChips.map((chip) => (
            <span
              key={chip.key}
              className="inline-flex items-center gap-1.5 max-w-full bg-sky-50 text-[#0F172A] border border-sky-200 text-xs font-semibold px-2.5 py-1 rounded-full"
            >
              <Filter className="w-3 h-3 text-[#0369A1] shrink-0" aria-hidden="true" />
              <span className="min-w-0 whitespace-nowrap truncate max-w-[220px]">
                {chip.label}
              </span>
              <button
                type="button"
                onClick={chip.onClear}
                aria-label={`ลบตัวกรอง ${chip.label}`}
                className="shrink-0 text-slate-600 hover:text-[#DC2626] p-0.5 rounded-full cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Collapsible Advanced Filters */}
      {showAdvanced && (
        <div
          id="advanced-filters-panel"
          className="pt-3.5 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
        >
          <div>
            <label
              htmlFor="filter-date-from"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Posting Date ตั้งแต่
            </label>
            <input
              id="filter-date-from"
              type="date"
              value={filters.dateFrom}
              onChange={(e) => onUpdate({ dateFrom: e.target.value, page: 1 })}
              className="w-full min-h-[38px] text-xs bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-900 focus:bg-white"
            />
          </div>
          <div>
            <label
              htmlFor="filter-date-to"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Posting Date ถึงวันที่
            </label>
            <input
              id="filter-date-to"
              type="date"
              value={filters.dateTo}
              onChange={(e) => onUpdate({ dateTo: e.target.value, page: 1 })}
              className="w-full min-h-[38px] text-xs bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-900 focus:bg-white"
            />
          </div>
          <div>
            <label
              htmlFor="filter-opening-mode"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              ประเภทรายการ
            </label>
            <select
              id="filter-opening-mode"
              value={filters.openingMode}
              onChange={(e) =>
                onUpdate({
                  openingMode: e.target.value as FilterState['openingMode'],
                  page: 1,
                })
              }
              className="w-full min-h-[38px] text-xs bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-900 focus:bg-white cursor-pointer"
            >
              <option value="all">ทั้งหมด (ยอดยกมา + เคลื่อนไหว)</option>
              <option value="movement">เฉพาะรายการเคลื่อนไหวปกติ</option>
              <option value="opening">เฉพาะแถวยอดยกมา (Opening)</option>
            </select>
          </div>
          <div className="flex items-end pb-1.5">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer select-none min-h-[36px]">
              <input
                type="checkbox"
                checked={filters.onlyReturn}
                onChange={(e) => onUpdate({ onlyReturn: e.target.checked, page: 1 })}
                className="w-4 h-4 rounded border-slate-300 text-[#0369A1]"
              />
              <span>เฉพาะรายการที่มี Return (คืนถังทำลาย)</span>
            </label>
          </div>
        </div>
      )}
    </section>
  );
}
