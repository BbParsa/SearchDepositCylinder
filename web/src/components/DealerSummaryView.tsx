import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Search, X } from 'lucide-react';
import type { CustomerSummary } from '../types';
import { formatCurrency, formatNumber } from '../format';

interface DealerSummaryViewProps {
  customers: CustomerSummary[];
  onSelectDealer: (code: string, name: string) => void;
}

type SortKey = 'net_amount' | 'net_qty' | 'opening_amount' | 'movement_amount' | 'tx_count' | 'customer_name';

export function DealerSummaryView({ customers, onSelectDealer }: DealerSummaryViewProps) {
  const [query, setQuery] = useState('');
  const [division, setDivision] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('net_amount');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return customers
      .filter((c) => {
        if (division && c.sales_division !== division) return false;
        if (!q) return true;
        return (
          c.customer_name.toLowerCase().includes(q) ||
          c.customer_code.toLowerCase().includes(q) ||
          (c.sales_area ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const av = a[sortBy];
        const bv = b[sortBy];
        if (typeof av === 'string' && typeof bv === 'string') {
          return sortDir === 'asc' ? av.localeCompare(bv, 'th') : bv.localeCompare(av, 'th');
        }
        return sortDir === 'asc' ? Number(av) - Number(bv) : Number(bv) - Number(av);
      });
  }, [customers, query, division, sortBy, sortDir]);

  const totals = useMemo(() => {
    return filtered.reduce(
      (acc, c) => {
        acc.openingQty += c.opening_qty;
        acc.openingAmt += c.opening_amount;
        acc.movQty += c.movement_qty;
        acc.movAmt += c.movement_amount;
        acc.netQty += c.net_qty;
        acc.netAmt += c.net_amount;
        acc.tx += c.tx_count;
        return acc;
      },
      { openingQty: 0, openingAmt: 0, movQty: 0, movAmt: 0, netQty: 0, netAmt: 0, tx: 0 }
    );
  }, [filtered]);

  const toggleSort = (key: SortKey) => {
    if (sortBy === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(key);
      setSortDir('asc');
    }
  };

  const renderSortIcon = (key: SortKey) =>
    sortBy === key ? (
      sortDir === 'asc' ? (
        <ArrowUp className="w-3.5 h-3.5 text-[#0369A1] inline ml-1" aria-hidden="true" />
      ) : (
        <ArrowDown className="w-3.5 h-3.5 text-[#0369A1] inline ml-1" aria-hidden="true" />
      )
    ) : null;

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <div className="relative flex-1 max-w-md">
          <label htmlFor="dealer-filter-input" className="sr-only">
            กรองชื่อร้าน รหัสลูกค้า หรือเขตการขาย
          </label>
          <Search
            className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            id="dealer-filter-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="กรองชื่อร้าน, รหัสลูกค้า, หรือเขตการขาย..."
            className="w-full min-h-[40px] pl-9 pr-8 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="ล้างคำกรองผู้แทนจำหน่าย"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 p-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="flex items-center justify-between sm:justify-end gap-2">
          <div role="group" aria-label="ส่วนขาย" className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
            {[
              { value: '', label: 'ทั้งหมด' },
              { value: 'ขส.', label: 'ขส.' },
              { value: 'ขภ.', label: 'ขภ.' },
            ].map((d) => (
              <button
                key={d.value || 'all'}
                type="button"
                aria-pressed={division === d.value}
                onClick={() => setDivision(d.value)}
                className={`min-h-[32px] px-3 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                  division === d.value ? 'bg-white text-[#0369A1] shadow-xs' : 'text-slate-700'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-600 px-2 tabular-nums">
            แสดง <strong>{formatNumber(filtered.length)}</strong> ร้าน
          </span>
        </div>
      </div>

      {/* Totals strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 px-4 py-3.5 shadow-xs">
          <div className="text-xs font-medium text-slate-600">ยอดยกมา (Opening)</div>
          <div className="text-lg font-bold text-[#0F172A] tabular-nums mt-0.5">
            {formatCurrency(totals.openingAmt)} ฿{' '}
            <span className="text-xs font-normal text-slate-600">
              ({formatNumber(totals.openingQty)} ถัง)
            </span>
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 px-4 py-3.5 shadow-xs">
          <div className="text-xs font-medium text-slate-600">ยอดเคลื่อนไหว (Movement)</div>
          <div className="text-lg font-bold text-[#0F172A] tabular-nums mt-0.5">
            {formatCurrency(totals.movAmt)} ฿{' '}
            <span className="text-xs font-normal text-slate-600">
              ({formatNumber(totals.movQty)} ถัง)
            </span>
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 px-4 py-3.5 shadow-xs">
          <div className="text-xs font-medium text-slate-600">ยอดสุทธิรวม (Net Balance)</div>
          <div
            className={`text-lg font-bold tabular-nums mt-0.5 ${
              totals.netAmt < 0 ? 'text-[#DC2626]' : 'text-[#047857]'
            }`}
          >
            {formatCurrency(totals.netAmt)} ฿{' '}
            <span className="text-xs font-normal text-slate-600">
              ({formatNumber(totals.netQty)} ถัง)
            </span>
          </div>
        </div>
      </div>

      {/* Table (Desktop) + Cards (Mobile) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="hidden sm:block overflow-x-auto max-h-[68vh]">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200">
              <tr className="text-xs font-semibold text-slate-700">
                <th className="px-4 py-3 whitespace-nowrap">
                  <button type="button" onClick={() => toggleSort('customer_name')} className="cursor-pointer hover:text-[#0369A1]">
                    ผู้แทนจำหน่าย {renderSortIcon('customer_name')}
                  </button>
                </th>
                <th className="px-3.5 py-3 whitespace-nowrap">เขต / ส่วนขาย</th>
                <th className="px-3.5 py-3 text-right whitespace-nowrap">
                  <button type="button" onClick={() => toggleSort('opening_amount')} className="cursor-pointer hover:text-[#0369A1]">
                    ยอดยกมา (฿) {renderSortIcon('opening_amount')}
                  </button>
                </th>
                <th className="px-3.5 py-3 text-right whitespace-nowrap">
                  <button type="button" onClick={() => toggleSort('movement_amount')} className="cursor-pointer hover:text-[#0369A1]">
                    เคลื่อนไหว (฿) {renderSortIcon('movement_amount')}
                  </button>
                </th>
                <th className="px-3.5 py-3 text-right whitespace-nowrap">
                  <button type="button" onClick={() => toggleSort('net_qty')} className="cursor-pointer hover:text-[#0369A1]">
                    จำนวนถังสุทธิ {renderSortIcon('net_qty')}
                  </button>
                </th>
                <th className="px-3.5 py-3 text-right whitespace-nowrap">
                  <button type="button" onClick={() => toggleSort('net_amount')} className="cursor-pointer hover:text-[#0369A1]">
                    ยอดสุทธิ (฿) {renderSortIcon('net_amount')}
                  </button>
                </th>
                <th className="px-3.5 py-3 text-right whitespace-nowrap">
                  <button type="button" onClick={() => toggleSort('tx_count')} className="cursor-pointer hover:text-[#0369A1]">
                    รายการ {renderSortIcon('tx_count')}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.map((c) => (
                <tr
                  key={c.customer_code}
                  tabIndex={0}
                  onClick={() => onSelectDealer(c.customer_code, c.customer_name)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectDealer(c.customer_code, c.customer_name);
                    }
                  }}
                  className="hover:bg-sky-50/60 cursor-pointer transition-colors duration-150"
                >
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-slate-900">{c.customer_name}</div>
                    <div className="text-xs font-mono text-[#0369A1]">{c.customer_code}</div>
                  </td>
                  <td className="px-3.5 py-2.5 text-xs text-slate-700 whitespace-nowrap">
                    <div>{c.sales_area || '-'}</div>
                    {c.sales_division && (
                      <span className="text-[11px] text-slate-600">{c.sales_division}</span>
                    )}
                  </td>
                  <td className="px-3.5 py-2.5 text-right tabular-nums text-xs text-slate-700">
                    {formatCurrency(c.opening_amount)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right tabular-nums text-xs text-slate-700">
                    {formatCurrency(c.movement_amount)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right tabular-nums font-medium text-slate-900">
                    {formatNumber(c.net_qty)}
                  </td>
                  <td
                    className={`px-3.5 py-2.5 text-right tabular-nums font-semibold ${
                      c.net_amount < 0 ? 'text-[#DC2626]' : 'text-[#047857]'
                    }`}
                  >
                    {formatCurrency(c.net_amount)}
                  </td>
                  <td className="px-3.5 py-2.5 text-right tabular-nums text-xs text-slate-600">
                    {formatNumber(c.tx_count)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="sm:hidden divide-y divide-slate-100">
          {filtered.map((c) => (
            <button
              key={c.customer_code}
              type="button"
              onClick={() => onSelectDealer(c.customer_code, c.customer_name)}
              className="w-full text-left p-4 hover:bg-sky-50/50 space-y-1.5 cursor-pointer"
            >
              <div className="font-semibold text-sm text-slate-900">{c.customer_name}</div>
              <div className="text-xs text-slate-600 flex items-center gap-2">
                <span className="font-mono text-[#0369A1]">{c.customer_code}</span>
                {c.sales_area && <span>• {c.sales_area}</span>}
              </div>
              <div className="flex items-center justify-between text-xs pt-1 tabular-nums">
                <span className="text-slate-700">
                  {formatNumber(c.net_qty)} ถัง • {formatNumber(c.tx_count)} รายการ
                </span>
                <span
                  className={`font-bold ${
                    c.net_amount < 0 ? 'text-[#DC2626]' : 'text-[#047857]'
                  }`}
                >
                  {formatCurrency(c.net_amount)} ฿
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
