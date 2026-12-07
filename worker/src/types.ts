export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  SYNC_API_KEY?: string;
}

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

export type SyncRowPayload = Omit<DepositRow, 'id'>;

export interface DepositFilterParams {
  q?: string;
  customer?: string;
  salesDivision?: string;
  salesArea?: string;
  year?: string;
  docType?: string;
  material?: string;
  dateFrom?: string;
  dateTo?: string;
  onlyReturn?: boolean;
  openingMode?: 'all' | 'opening' | 'movement';
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  page?: number;
  limit?: number;
}
