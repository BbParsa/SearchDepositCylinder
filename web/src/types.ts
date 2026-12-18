export interface DepositRow {
  id: number;
  row_uid: string;
  excel_row_num: number;
  is_opening_balance: number;
  sales_area: string | null;
  customer_code: string | null;
  customer_name: string | null;
  document_number: string | null;
  doc_date: string | null;
  doc_date_iso: string | null;
  posting_date: string | null;
  posting_date_iso: string | null;
  doc_type: string | null;
  sale_order: string | null;
  mat_doc: string | null;
  mat_doc_new: string | null;
  billing_number: string | null;
  billing_number_new: string | null;
  plnt: string | null;
  ba: string | null;
  material_code: string | null;
  description: string | null;
  su: string | null;
  quantity: number;
  total_amount: number;
  lcurr: string | null;
  clrng_doc: string | null;
  user_name: string | null;
  reference_key_3: string | null;
  remark: string | null;
  sales_division: string | null;
  deposit_unit_value: number | null;
  year: string | null;
  used_flag: string | null;
  return_ref: string | null;
  doc_date_year: string | null;
}

export interface CustomerSummary {
  customer_code: string;
  customer_name: string;
  sales_area: string | null;
  sales_division: string | null;
  opening_qty: number;
  opening_amount: number;
  movement_qty: number;
  movement_amount: number;
  net_qty: number;
  net_amount: number;
  tx_count: number;
  return_count: number;
  latest_posting_date: string | null;
}

export interface FilterOption {
  value: string;
  label: string;
  count: number;
  totalQty?: number;
  totalAmount?: number;
}

export interface MetaResponse {
  options: {
    sales_division: FilterOption[];
    sales_area: FilterOption[];
    year: FilterOption[];
    doc_type: FilterOption[];
    material: FilterOption[];
  };
  metadata: Record<string, string>;
  recentLogs: Array<{
    id: number;
    sync_type: string;
    status: string;
    report_as_of: string | null;
    total_rows: number;
    inserted_rows: number;
    deleted_rows: number;
    duration_ms: number;
    message: string | null;
    created_at: string;
  }>;
}

export interface DepositsResponse {
  rows: DepositRow[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  } | null;
  summary: {
    count: number;
    total_qty: number;
    total_amount: number;
    opening_count: number;
  } | null;
  summaryExact?: boolean;
  summaryTruncated?: boolean;
  summarySkipped?: boolean;
  hint?: string;
}

export interface FilterState {
  q: string;
  customer: string;
  customerLabel: string;
  salesDivision: string;
  salesArea: string;
  year: string;
  docType: string;
  material: string;
  dateFrom: string;
  dateTo: string;
  onlyReturn: boolean;
  openingMode: 'all' | 'opening' | 'movement';
  sortBy: string;
  sortDir: 'asc' | 'desc';
  page: number;
  limit: number;
}

export const DEFAULT_FILTERS: FilterState = {
  q: '',
  customer: '',
  customerLabel: '',
  salesDivision: '',
  salesArea: '',
  year: '',
  docType: '',
  material: '',
  dateFrom: '',
  dateTo: '',
  onlyReturn: false,
  openingMode: 'all',
  sortBy: 'posting_date_iso',
  sortDir: 'desc',
  page: 1,
  limit: 50,
};
