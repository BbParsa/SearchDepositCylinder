import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Database,
  Download,
  Flame,
  RefreshCw,
  Search,
} from 'lucide-react';
import { AnalyticsOverview } from './components/AnalyticsOverview';
import { SearchControls } from './components/SearchControls';
import { TransactionTable } from './components/TransactionTable';
import { DetailDrawer } from './components/DetailDrawer';
import { DealerSummaryView } from './components/DealerSummaryView';
import { buildDepositsQueryString, formatNumber, formatSyncDateTime } from './format';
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
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const lastRowTriggerRef = useRef<HTMLElement | null>(null);

  const loadMetaAndCustomers = useCallback(async () => {
    try {
      const [metaRes, custRes] = await Promise.all([
        fetch('/api/meta'),
        fetch('/api/customers?limit=500'),
      ]);
      if (metaRes.ok) {
        setMeta(await metaRes.json());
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

  const fetchDeposits = useCallback(async (currentFilters: FilterState, signal?: AbortSignal) => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const qs = buildDepositsQueryString(
        currentFilters as unknown as Record<string, string | number | boolean>
      );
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
      setDeposits(json);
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

  const totalRows = meta?.metadata.total_rows ? Number(meta.metadata.total_rows) : 0;
  const reportAsOf = meta?.metadata.report_as_of;
  const lastSynced = meta?.metadata.last_synced_at;

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col">
      {/* Top Navbar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-20">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-3 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#0F172A] to-[#0369A1] text-white flex items-center justify-center shadow-xs shrink-0">
              <Flame className="w-5 h-5" strokeWidth={1.75} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-[#0F172A] leading-tight truncate">
                รายงานเงินมัดจำถังก๊าซรวม (ขส. / ขภ.)
              </h1>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 mt-0.5 tabular-nums">
                <span className="inline-flex items-center gap-1 font-medium">
                  <Database className="w-3.5 h-3.5 text-[#0369A1]" aria-hidden="true" />
                  {formatNumber(totalRows)} รายการ • {formatNumber(customers.length)} ผู้แทนฯ
                </span>
                {reportAsOf && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-sky-50 text-[#0369A1] font-semibold border border-sky-200">
                    ข้อมูล ณ {reportAsOf}
                  </span>
                )}
                <span className="inline-flex items-center gap-1 text-slate-600">
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  ซิงค์ล่าสุด: {formatSyncDateTime(lastSynced)}
                </span>
              </div>
            </div>
          </div>

          {/* Right Controls: Tabs + Export */}
          <div className="flex items-center gap-2.5 flex-wrap">
            <div role="tablist" aria-label="มุมมองข้อมูล" className="flex items-center bg-slate-100 p-1 rounded-xl">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'transactions'}
                onClick={() => setTab('transactions')}
                className={`min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors duration-150 cursor-pointer ${
                  tab === 'transactions'
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-slate-700 hover:text-[#0F172A]'
                }`}
              >
                <Search className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                ค้นหารายการ
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'dealers'}
                onClick={() => setTab('dealers')}
                className={`min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors duration-150 cursor-pointer ${
                  tab === 'dealers'
                    ? 'bg-white text-[#0F172A] shadow-xs'
                    : 'text-slate-700 hover:text-[#0F172A]'
                }`}
              >
                <Building2 className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                สรุปรายผู้แทนฯ ({formatNumber(customers.length)})
              </button>
            </div>

            {tab === 'transactions' && (
              <button
                type="button"
                onClick={handleExportCsv}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#047857] hover:bg-emerald-800 text-white text-xs font-semibold shadow-xs transition-colors duration-150 cursor-pointer"
                title="ดาวน์โหลดผลลัพธ์ที่กรองอยู่เป็นไฟล์ CSV (สูงสุด 25,000 แถว)"
              >
                <Download className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                Export CSV
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5 space-y-4">
        {errorMsg && (
          <div
            role="alert"
            className="bg-rose-50 border border-rose-200 text-[#DC2626] text-xs font-medium px-4 py-3 rounded-xl flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => fetchDeposits(filters)}
              className="shrink-0 px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-700 hover:bg-rose-100 font-semibold cursor-pointer"
            >
              ลองใหม่
            </button>
          </div>
        )}

        {tab === 'transactions' ? (
          <>
            <AnalyticsOverview meta={meta} filters={filters} onUpdate={updateFilters} />
            <SearchControls
              filters={filters}
              meta={meta}
              customers={customers}
              onUpdate={updateFilters}
              onReset={resetFilters}
            />
            <TransactionTable
              data={deposits}
              loading={loading}
              filters={filters}
              onUpdate={updateFilters}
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
