import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Download,
  Filter,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { SidebarFilters } from './components/SidebarFilters';
import { AnalyticsOverview } from './components/AnalyticsOverview';
import { TransactionTable } from './components/TransactionTable';
import { DetailDrawer } from './components/DetailDrawer';
import { DealerSummaryView } from './components/DealerSummaryView';
import { buildDepositsQueryString, formatNumber } from './format';
import {
  DEFAULT_FILTERS,
  type CustomerSummary,
  type DepositRow,
  type DepositsResponse,
  type FilterState,
  type MetaResponse,
} from './types';

export default function App() {
  const [tab, setTab] = useState<'transactions' | 'dealers'>('transactions');
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
  const [meta, setMeta] = useState<MetaResponse | null>(null);
  const [customers, setCustomers] = useState<CustomerSummary[]>([]);
  const [deposits, setDeposits] = useState<DepositsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedRow, setSelectedRow] = useState<DepositRow | null>(null);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const lastRowTriggerRef = useRef<HTMLElement | null>(null);
  const lastFilterSigRef = useRef<string | null>(null);
  const depositsRef = useRef<DepositsResponse | null>(null);
  const queryCacheRef = useRef<Map<string, DepositsResponse>>(new Map());
  const cacheSyncStampRef = useRef<string>('');

  const getFilterSignature = (f: FilterState) =>
    JSON.stringify([
      f.q,
      f.customer,
      f.salesDivision,
      f.salesArea,
      f.year,
      f.docType,
      f.material,
      f.dateFrom,
      f.dateTo,
      f.onlyReturn,
      f.openingMode,
    ]);

  const loadMetaAndCustomers = useCallback(async () => {
    try {
      const [metaRes, custRes] = await Promise.all([
        fetch('/api/meta'),
        fetch('/api/customers?limit=500'),
      ]);
      if (metaRes.ok) {
        const metaJson = (await metaRes.json()) as MetaResponse;
        const stamp = metaJson.metadata?.last_synced_at ?? '';
        if (stamp && stamp !== cacheSyncStampRef.current) {
          queryCacheRef.current.clear();
          cacheSyncStampRef.current = stamp;
        }
        setMeta(metaJson);
      }
      if (custRes.ok) {
        const cData = (await custRes.json()) as { customers: CustomerSummary[] };
        setCustomers(cData.customers);
      }
    } catch {
      setErrorMsg('ไม่สามารถเชื่อมต่อ API สถานะระบบได้');
    }
  }, []);

  useEffect(() => {
    loadMetaAndCustomers();
  }, [loadMetaAndCustomers]);

  const fetchDeposits = useCallback(
    async (
      currentFilters: FilterState,
      signal?: AbortSignal,
      options?: { forceExactSummary?: boolean; bypassCache?: boolean }
    ) => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const filterSig = getFilterSignature(currentFilters);
        const baseQs = buildDepositsQueryString(
          currentFilters as unknown as Record<string, string | number | boolean>
        );
        const cacheKey = `${cacheSyncStampRef.current}|${baseQs}|${options?.forceExactSummary ? '1' : '0'}`;
        if (!options?.bypassCache) {
          const cached = queryCacheRef.current.get(cacheKey);
          if (cached) {
            lastFilterSigRef.current = filterSig;
            depositsRef.current = cached;
            setDeposits(cached);
            return;
          }
        }

        const prevDeposits = depositsRef.current;
        const canSkipSummary =
          !options?.forceExactSummary &&
          prevDeposits?.summary != null &&
          prevDeposits?.pagination != null &&
          lastFilterSigRef.current === filterSig;

        const qs = buildDepositsQueryString({
          ...(currentFilters as unknown as Record<string, string | number | boolean>),
          ...(canSkipSummary ? { skipSummary: 1 } : {}),
          ...(options?.forceExactSummary ? { exactSummary: 1 } : {}),
        });
        const res = await fetch(`/api/deposits?${qs}`, { signal });
        if (!res.ok) {
          const errBody = (await res.json().catch(() => null)) as
            | { error?: string; message?: string }
            | null;
          if (res.status === 429 && errBody?.message) {
            throw new Error(errBody.message);
          }
          throw new Error(`HTTP ${res.status}`);
        }
        const json = (await res.json()) as DepositsResponse;
        lastFilterSigRef.current = filterSig;

        let merged = json;
        if (json.summarySkipped && prevDeposits?.summary && prevDeposits?.pagination) {
          const total = prevDeposits.pagination.total;
          const totalPages = Math.max(1, Math.ceil(total / currentFilters.limit));
          merged = {
            ...json,
            summary: prevDeposits.summary,
            summaryExact: prevDeposits.summaryExact,
            summaryTruncated: prevDeposits.summaryTruncated,
            pagination: {
              page: currentFilters.page,
              limit: currentFilters.limit,
              total,
              totalPages,
            },
          };
        }
        if (queryCacheRef.current.size >= 30) {
          const firstKey = queryCacheRef.current.keys().next().value;
          if (firstKey) queryCacheRef.current.delete(firstKey);
        }
        queryCacheRef.current.set(cacheKey, merged);
        depositsRef.current = merged;
        setDeposits(merged);
      } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        const message = (err as Error).message;
        setErrorMsg(
          message && !message.startsWith('HTTP ')
            ? message
            : 'เกิดข้อผิดพลาดในการค้นหาข้อมูล กรุณาลองใหม่อีกครั้ง'
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchDeposits(filters, controller.signal);
    return () => controller.abort();
  }, [filters, fetchDeposits]);

  const updateFilters = useCallback((patch: Partial<FilterState>) => {
    setFilters((prev) => ({ ...prev, ...patch }));
  }, []);

  const resetFilters = useCallback(() => {
    setFilters(DEFAULT_FILTERS);
  }, []);

  const handleExportCsv = () => {
    const qs = buildDepositsQueryString(
      filters as unknown as Record<string, string | number | boolean>
    );
    window.location.href = `/api/deposits/export?${qs}`;
  };

  const handleCloseDrawer = useCallback(() => {
    setSelectedRow(null);
    requestAnimationFrame(() => {
      lastRowTriggerRef.current?.focus();
    });
  }, []);

  const activeChips: Array<{ key: string; label: string; onClear: () => void }> = [];
  if (filters.q) {
    activeChips.push({
      key: 'q',
      label: `คำค้น: "${filters.q}"`,
      onClear: () => updateFilters({ q: '', page: 1 }),
    });
  }
  if (filters.customer) {
    activeChips.push({
      key: 'customer',
      label: `ผู้แทนฯ: ${filters.customerLabel || filters.customer}`,
      onClear: () => updateFilters({ customer: '', customerLabel: '', page: 1 }),
    });
  }
  if (filters.salesDivision) {
    activeChips.push({
      key: 'div',
      label: `ส่วนขาย: ${filters.salesDivision}`,
      onClear: () => updateFilters({ salesDivision: '', page: 1 }),
    });
  }
  if (filters.salesArea) {
    activeChips.push({
      key: 'area',
      label: `เขต: ${filters.salesArea}`,
      onClear: () => updateFilters({ salesArea: '', page: 1 }),
    });
  }
  if (filters.year) {
    activeChips.push({
      key: 'year',
      label: filters.year === '__OPENING__' ? 'ปี: ยอดยกมา' : `ปี: ${filters.year}`,
      onClear: () => updateFilters({ year: '', page: 1 }),
    });
  }
  if (filters.docType) {
    activeChips.push({
      key: 'docType',
      label: `Type: ${filters.docType}`,
      onClear: () => updateFilters({ docType: '', page: 1 }),
    });
  }
  if (filters.material) {
    const matLabel =
      meta?.options.material.find((m) => m.value === filters.material)?.label || filters.material;
    activeChips.push({
      key: 'material',
      label: `ถัง: ${matLabel}`,
      onClear: () => updateFilters({ material: '', page: 1 }),
    });
  }
  if (filters.dateFrom || filters.dateTo) {
    activeChips.push({
      key: 'dates',
      label: `วันที่: ${filters.dateFrom || '...'} – ${filters.dateTo || '...'}`,
      onClear: () => updateFilters({ dateFrom: '', dateTo: '', page: 1 }),
    });
  }
  if (filters.openingMode !== 'all') {
    activeChips.push({
      key: 'openingMode',
      label: filters.openingMode === 'opening' ? 'เฉพาะยอดยกมา' : 'เฉพาะเคลื่อนไหวปกติ',
      onClear: () => updateFilters({ openingMode: 'all', page: 1 }),
    });
  }
  if (filters.onlyReturn) {
    activeChips.push({
      key: 'onlyReturn',
      label: 'เฉพาะ Return',
      onClear: () => updateFilters({ onlyReturn: false, page: 1 }),
    });
  }

  return (
    <div className="min-h-screen bg-[#F4F5F7] flex">
      {/* Dark Slate Left Filter Sidebar */}
      <SidebarFilters
        filters={filters}
        meta={meta}
        customers={customers}
        mobileOpen={mobileFiltersOpen}
        onCloseMobile={() => setMobileFiltersOpen(false)}
        onUpdate={updateFilters}
        onReset={resetFilters}
      />

      {/* Right Main Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact Command Bar (56px) */}
        <header className="bg-white border-b border-slate-200 sticky top-0 z-20 min-h-[56px]">
          <div className="px-4 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(true)}
                aria-label="เปิดแถบค้นหาและตัวกรอง"
                className="lg:hidden inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0F172A] text-white text-xs font-semibold cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>ตัวกรอง</span>
                {activeChips.length > 0 && (
                  <span className="bg-[#0369A1] text-white text-[10px] px-1.5 rounded-full">
                    {activeChips.length}
                  </span>
                )}
              </button>
              <h1 className="text-sm sm:text-base font-bold text-[#0F172A] truncate">
                รายงานเงินมัดจำถังก๊าซรวม (ขส. / ขภ.)
              </h1>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <div role="tablist" aria-label="มุมมองข้อมูล" className="flex items-center bg-slate-100 p-0.5 rounded-lg">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'transactions'}
                  onClick={() => setTab('transactions')}
                  className={`min-h-[32px] inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    tab === 'transactions'
                      ? 'bg-white text-[#0F172A] shadow-xs'
                      : 'text-slate-700 hover:text-[#0F172A]'
                  }`}
                >
                  <Search className="w-3.5 h-3.5" aria-hidden="true" />
                  ค้นหารายการ
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'dealers'}
                  onClick={() => setTab('dealers')}
                  className={`min-h-[32px] inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    tab === 'dealers'
                      ? 'bg-white text-[#0F172A] shadow-xs'
                      : 'text-slate-700 hover:text-[#0F172A]'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
                  สรุปรายผู้แทนฯ ({formatNumber(customers.length)})
                </button>
              </div>

              {tab === 'transactions' && (
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#047857] hover:bg-emerald-800 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                  title="ดาวน์โหลดผลลัพธ์ที่กรองอยู่เป็นไฟล์ CSV (สูงสุด 25,000 แถว)"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  Export CSV
                </button>
              )}
            </div>
          </div>
        </header>

        {/* Main Workspace */}
        <main className="flex-1 p-3.5 sm:p-4 space-y-3 max-w-[1600px] w-full mx-auto">
          {errorMsg && (
            <div
              role="alert"
              className="bg-rose-50 border border-rose-200 text-[#DC2626] text-xs font-medium px-3.5 py-2.5 rounded-xl flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => fetchDeposits(filters)}
                className="shrink-0 px-3 py-1 rounded-lg bg-white border border-rose-200 text-rose-700 hover:bg-rose-100 font-semibold cursor-pointer"
              >
                ลองใหม่
              </button>
            </div>
          )}

          {tab === 'transactions' ? (
            <>
              {/* Active Filter Chips Strip */}
              {activeChips.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5" aria-label="ตัวกรองที่กำลังใช้งาน">
                  {activeChips.map((chip) => (
                    <span
                      key={chip.key}
                      className="inline-flex items-center gap-1.5 max-w-full bg-white text-[#0F172A] border border-sky-200 text-xs font-semibold px-2.5 py-1 rounded-full shadow-2xs"
                    >
                      <Filter className="w-3 h-3 text-[#0369A1] shrink-0" aria-hidden="true" />
                      <span className="min-w-0 whitespace-nowrap truncate max-w-[220px]">
                        {chip.label}
                      </span>
                      <button
                        type="button"
                        onClick={chip.onClear}
                        aria-label={`ลบตัวกรอง ${chip.label}`}
                        className="shrink-0 text-slate-500 hover:text-[#DC2626] p-0.5 rounded-full cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              {deposits?.hint && (
                <div
                  role="status"
                  className="bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium px-3.5 py-2.5 rounded-xl flex items-center gap-2"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" aria-hidden="true" />
                  <span>{deposits.hint}</span>
                </div>
              )}

              <AnalyticsOverview meta={meta} filters={filters} onUpdate={updateFilters} />

              <TransactionTable
                data={deposits}
                loading={loading}
                filters={filters}
                onUpdate={updateFilters}
                onComputeExactSummary={() =>
                  fetchDeposits(filters, undefined, { forceExactSummary: true })
                }
                onSelectRow={(row, triggerEl) => {
                  lastRowTriggerRef.current = triggerEl ?? null;
                  setSelectedRow(row);
                }}
              />
            </>
          ) : (
            <DealerSummaryView
              customers={customers}
              onSelectDealer={(code, name) => {
                updateFilters({
                  ...DEFAULT_FILTERS,
                  customer: code,
                  customerLabel: `${code} — ${name}`,
                });
                setTab('transactions');
              }}
            />
          )}
        </main>
      </div>

      <DetailDrawer
        row={selectedRow}
        onClose={handleCloseDrawer}
        onFilterCustomer={(code, name) => {
          updateFilters({
            ...DEFAULT_FILTERS,
            customer: code,
            customerLabel: `${code} — ${name}`,
          });
          setTab('transactions');
        }}
      />
    </div>
  );
}
