export function formatNumber(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '-';
  return new Intl.NumberFormat('th-TH', { maximumFractionDigits: 0 }).format(val);
}

export function formatCurrency(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '-';
  return new Intl.NumberFormat('th-TH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val);
}

export function formatSyncDateTime(iso?: string): string {
  if (!iso) return 'ยังไม่มีข้อมูล';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function docTypeBadgeClass(docType: string | null): string {
  switch (docType) {
    case 'ZD':
      return 'bg-sky-50 text-sky-700 border-sky-200';
    case 'DB':
      return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    case 'DC':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    case 'KA':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'DA':
      return 'bg-violet-50 text-violet-700 border-violet-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

export function buildDepositsQueryString(
  filters: Record<string, string | number | boolean>
): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(filters)) {
    if (k === 'customerLabel') continue;
    if (typeof v === 'boolean') {
      if (v) sp.set(k, '1');
    } else if (v !== '' && v !== null && v !== undefined) {
      sp.set(k, String(v));
    }
  }
  return sp.toString();
}
