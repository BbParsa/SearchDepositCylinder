from __future__ import annotations

import argparse
import datetime
import gc
import os
import re
import shutil
import sys
import tempfile
import time
import warnings
from dataclasses import dataclass
from typing import Callable, Sequence, TypeVar

import openpyxl

from letter_generator.core import (
    _copy_resilient,
    _read_table_rows,
    open_workbook_resilient,
    parse_year_month,
    sanitize_filename_part,
    to_number,
)

DEFAULT_SOURCE_PATH = (
    r"D:\OneDrive - PTTOR\LPG_Dashboard - LPG_Dashboard\Rawdata\DamagedCylinderProjectData.xlsx"
)
DEFAULT_TEMPLATE_PATH = (
    r"D:\611515\Desktop\AI_Working\DamageCylinderProject\File"
    r"\แบบฟอร์มขออนุมัติโควต้ามัดจำถังใหม่ทดแทนถังทำลาย_template.xlsx"
)
DEFAULT_OUTPUT_DIR = (
    r"D:\OneDrive - PTTOR\งาน_กห.ตหธ\โครงการคืนถังทำลาย\แบบฟอร์มโครงการคืนถังทำลายต่างๆ"
)

TEMPLATE_SHEET_NAME = "ขออนุมัติภายในสุริยการ"
TEMPLATE_INITIAL_SLOTS = 10
TEMPLATE_FIRST_DATA_ROW = 16
ROWS_PER_DEALER = 3
DEFAULT_QUOTA_BASE = 150

THAI_ABBR_MONTHS = {
    1: "ม.ค.",
    2: "ก.พ.",
    3: "มี.ค.",
    4: "เม.ย.",
    5: "พ.ค.",
    6: "มิ.ย.",
    7: "ก.ค.",
    8: "ส.ค.",
    9: "ก.ย.",
    10: "ต.ค.",
    11: "พ.ย.",
    12: "ธ.ค.",
}

RET_SOURCE_COLS = ("4kg.", "7kg.", "15kg.", "15 kgFL.", "48kg.", "48kg.L/W", "Composite")
ALLO_SOURCE_COLS = (
    "4kg.Allo",
    "7kg.Allo",
    "15kg.Allo",
    "15 kgFL.Allo",
    "48kg.Allo",
    "48kg.L/Wallo",
    "CompositeAllo",
)

OUTPUT_COL_LETTERS = ("P", "Q", "R", "S", "T", "U", "V")


@dataclass(frozen=True)
class QuotaMemoRecord:
    """Single dealer allocation record for the quota approval memo."""

    row_index: int
    seq: str
    ship_to: str
    dealer: str
    receipt_date: datetime.date | None
    returned: tuple[int | float | None, ...]
    allocated: tuple[int | float | None, ...]
    quota_base: int | float = DEFAULT_QUOTA_BASE

    @property
    def dealer_display(self) -> str:
        if self.ship_to:
            return f"{self.dealer} ({self.ship_to})"
        return self.dealer

    @property
    def allocated_total(self) -> int | float:
        total = sum(v for v in self.allocated if v is not None)
        return int(total) if float(total).is_integer() else total


def normalize_code(val: object) -> str:
    """Normalize Ship-To or sequence identifiers to clean strings."""
    if val is None:
        return ""
    if isinstance(val, bool):
        return ""
    if isinstance(val, int):
        return str(val)
    if isinstance(val, float):
        return str(int(val)) if val.is_integer() else str(val)
    s = str(val).strip()
    if s.endswith(".0") and s[:-2].isdigit():
        return s[:-2]
    return s


def to_optional_number(val: object) -> int | float | None:
    """Convert numeric cell values to int/float, preserving blank cells as None."""
    if val is None:
        return None
    if isinstance(val, bool):
        return None
    if isinstance(val, str):
        s = val.strip()
        if not s:
            return None
        try:
            num = float(s.replace(",", ""))
            return int(num) if num.is_integer() else num
        except ValueError:
            return None
    if isinstance(val, (int, float)):
        return int(val) if float(val).is_integer() else float(val)
    return None


def parse_excel_date(val: object) -> datetime.date | None:
    """Parse a cell value into a datetime.date if possible."""
    if isinstance(val, datetime.datetime):
        return val.date()
    if isinstance(val, datetime.date):
        return val
    if isinstance(val, str):
        s = val.strip()
        for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%m/%d/%Y", "%Y/%m/%d"):
            try:
                return datetime.datetime.strptime(s, fmt).date()
            except ValueError:
                pass
    return None


def date_to_excel_serial(d: datetime.date) -> int:
    """Convert a Gregorian date (>= 1900-03-01) to an Excel 1900-system serial integer.

    Passing an integer serial avoids pywin32's UTC-to-local (-7h) datetime shift in COM calls.
    """
    return (d - datetime.date(1899, 12, 30)).days


def format_thai_abbr_month_year(ym: tuple[int, int]) -> str:
    """Format (year, month) as Thai abbreviated month + 2-digit Buddhist year, e.g. 'ธ.ค.69'."""
    year, month = ym
    thai_year_2d = (year + 543) % 100
    abbr = THAI_ABBR_MONTHS[month]
    return f"{abbr}{thai_year_2d:02d}"


def build_output_filename(ym: tuple[int, int]) -> str:
    """Build the output .xlsx filename based on the template X7 year-month."""
    suffix = sanitize_filename_part(format_thai_abbr_month_year(ym))
    return f"แบบฟอร์มขออนุมัติโควต้ามัดจำถังใหม่ทดแทนถังทำลาย_{suffix}.xlsx"


def read_template_x7_ym(template_path: str) -> tuple[int, int]:
    """Read cell X7 from the memo template and return (year, month)."""
    with open_workbook_resilient(template_path, data_only=True, read_only=True) as wb:
        ws = wb[TEMPLATE_SHEET_NAME] if TEMPLATE_SHEET_NAME in wb.sheetnames else wb.active
        x7_val = ws["X7"].value
        ym = parse_year_month(x7_val)
        if ym is None:
            raise ValueError(
                f"ไม่พบวันที่ที่ถูกต้องใน cell X7 ของเทมเพลต ({x7_val!r}): {template_path}"
            )
        return ym


def _build_receipt_date_lookup(
    headers: list[str], rows: list[list[object]]
) -> tuple[dict[tuple[str, str], datetime.date], dict[str, datetime.date]]:
    """Return (max_date_by_(seq, ship_to), max_date_by_ship_to) from DamagedCylinder_Table."""
    col_idx = {h: i for i, h in enumerate(headers) if h}
    for required in ("เลขลำดับคืนถังทำลาย", "Ship-To", "วันที่จบProcess"):
        if required not in col_idx:
            raise KeyError(f"ไม่พบคอลัมน์ '{required}' ในตาราง DamagedCylinder_Table")

    idx_seq = col_idx["เลขลำดับคืนถังทำลาย"]
    idx_ship = col_idx["Ship-To"]
    idx_dt = col_idx["วันที่จบProcess"]

    by_seq_ship: dict[tuple[str, str], datetime.date] = {}
    by_ship: dict[str, datetime.date] = {}

    for row in rows:
        dt = parse_excel_date(row[idx_dt])
        if dt is None:
            continue
        seq = normalize_code(row[idx_seq])
        ship = normalize_code(row[idx_ship])
        if not ship:
            continue
        if seq:
            key = (seq, ship)
            if key not in by_seq_ship or dt > by_seq_ship[key]:
                by_seq_ship[key] = dt
        if ship not in by_ship or dt > by_ship[ship]:
            by_ship[ship] = dt

    return by_seq_ship, by_ship


def load_memo_data(
    source_path: str, template_path: str
) -> tuple[tuple[int, int], list[QuotaMemoRecord]]:
    """Load and filter AlloTable rows matching template cell X7, enriched with receipt dates."""
    if not os.path.isfile(source_path):
        raise FileNotFoundError(f"ไม่พบไฟล์ข้อมูล: {source_path}")
    if not os.path.isfile(template_path):
        raise FileNotFoundError(f"ไม่พบไฟล์ Template: {template_path}")

    template_ym = read_template_x7_ym(template_path)

    with warnings.catch_warnings():
        warnings.filterwarnings(
            "ignore",
            message="Data Validation extension is not supported and will be removed",
            category=UserWarning,
        )
        with open_workbook_resilient(source_path, data_only=True) as wb:
            if "ประชุมจัดสรรถัง" not in wb.sheetnames:
                raise KeyError("ไม่พบชีต 'ประชุมจัดสรรถัง' ในไฟล์ข้อมูล")
            if "ListRecord" not in wb.sheetnames:
                raise KeyError("ไม่พบชีต 'ListRecord' ในไฟล์ข้อมูล")

            dc_headers, dc_rows = _read_table_rows(wb["ListRecord"], "DamagedCylinder_Table")
            by_seq_ship, by_ship = _build_receipt_date_lookup(dc_headers, dc_rows)

            allo_headers, allo_rows = _read_table_rows(wb["ประชุมจัดสรรถัง"], "AlloTable")
            col_idx = {h: i for i, h in enumerate(allo_headers) if h}
            for required in ("รอบจัดสรร", "Ship-to", "ชื่อผู้แทนจำหน่าย"):
                if required not in col_idx:
                    raise KeyError(f"ไม่พบคอลัมน์ '{required}' ในตาราง AlloTable")

            records: list[QuotaMemoRecord] = []
            for offset, row in enumerate(allo_rows, start=1):
                dealer_raw = row[col_idx["ชื่อผู้แทนจำหน่าย"]]
                if dealer_raw is None or not str(dealer_raw).strip():
                    continue

                row_ym = parse_year_month(row[col_idx["รอบจัดสรร"]])
                if row_ym != template_ym:
                    continue

                seq = normalize_code(row[col_idx["ลำดับคืนถัง"]]) if "ลำดับคืนถัง" in col_idx else ""
                ship_to = normalize_code(row[col_idx["Ship-to"]])
                dealer = str(dealer_raw).strip()

                receipt_date = by_seq_ship.get((seq, ship_to)) if seq else None
                if receipt_date is None and ship_to:
                    receipt_date = by_ship.get(ship_to)

                returned = tuple(
                    to_optional_number(row[col_idx[c]]) if c in col_idx else None
                    for c in RET_SOURCE_COLS
                )
                allocated = tuple(
                    to_optional_number(row[col_idx[c]]) if c in col_idx else None
                    for c in ALLO_SOURCE_COLS
                )

                quota_base: int | float = DEFAULT_QUOTA_BASE
                if "Quota คงเหลือ" in col_idx:
                    quota_rem = to_optional_number(row[col_idx["Quota คงเหลือ"]])
                    if quota_rem is not None:
                        allo_sum = sum(v for v in allocated if v is not None)
                        base_val = quota_rem + allo_sum
                        quota_base = int(base_val) if float(base_val).is_integer() else base_val

                records.append(
                    QuotaMemoRecord(
                        row_index=offset,
                        seq=seq,
                        ship_to=ship_to,
                        dealer=dealer,
                        receipt_date=receipt_date,
                        returned=returned,
                        allocated=allocated,
                        quota_base=quota_base,
                    )
                )

    records.sort(key=lambda r: (r.receipt_date or datetime.date.max, r.row_index))
    return template_ym, records


def build_remaining_formula(col_letter: str, r0: int, r1: int) -> str:
    return f'=IF({col_letter}{r0}-{col_letter}{r1}=0,"",{col_letter}{r0}-{col_letter}{r1})'


def build_total_formula(row_num: int) -> str:
    return f'=IF(SUM(P{row_num}:V{row_num})=0,"",SUM(P{row_num}:V{row_num}))'


def build_quota_remaining_formula(quota_base: int | float, r1: int) -> str:
    if quota_base == DEFAULT_QUOTA_BASE:
        return f"=$X$14-W{r1}"
    return f"={to_number(quota_base)}-W{r1}"


def build_summary_formula(label: str, col_letter: str, last_data_row: int) -> str:
    start_row = TEMPLATE_FIRST_DATA_ROW
    value_range = (
        f"$W${start_row}:$W${last_data_row}"
        if col_letter == "W"
        else f"{col_letter}{start_row}:{col_letter}{last_data_row}"
    )
    return f'=SUMIF($N${start_row}:$O${last_data_row},"{label}",{value_range})'


_T = TypeVar("_T")
_RETRYABLE_COM_HR = {-2147418111, -2147417846}  # RPC_E_CALL_REJECTED, RPC_E_SERVERCALL_RETRYLATER


def _com_retry(fn: Callable[[], _T], *, attempts: int = 12, delay_sec: float = 0.15) -> _T:
    """Retry transient Excel COM busy errors (RPC_E_CALL_REJECTED)."""
    for attempt in range(attempts):
        try:
            return fn()
        except Exception as exc:
            hresult = getattr(exc, "hresult", None)
            if hresult is None and getattr(exc, "args", None):
                first = exc.args[0]
                if isinstance(first, int):
                    hresult = first
            if hresult in _RETRYABLE_COM_HR and attempt + 1 < attempts:
                time.sleep(delay_sec * (attempt + 1))
                continue
            raise
    raise RuntimeError("Unreachable")


def _adjust_dealer_slots(ws, count: int) -> None:
    """Insert or remove 3-row dealer blocks above row 46 so slot count matches `count`."""
    diff = count - TEMPLATE_INITIAL_SLOTS
    summary_start = TEMPLATE_FIRST_DATA_ROW + TEMPLATE_INITIAL_SLOTS * ROWS_PER_DEALER  # 46
    sample_start = summary_start - ROWS_PER_DEALER  # 43
    sample_end = summary_start - 1  # 45

    if diff > 0:
        for _ in range(diff):
            _com_retry(lambda: ws.Rows(f"{sample_start}:{sample_end}").Copy())
            _com_retry(lambda: ws.Rows(f"{summary_start}:{summary_start}").Insert(Shift=-4121))  # xlDown
        _com_retry(lambda: setattr(ws.Application, "CutCopyMode", False))
    elif diff < 0:
        rows_to_delete = abs(diff) * ROWS_PER_DEALER
        del_start = summary_start - rows_to_delete
        del_end = summary_start - 1
        _com_retry(lambda: ws.Rows(f"{del_start}:{del_end}").Delete(Shift=-4162))  # xlUp


def _populate_worksheet(ws, records: Sequence[QuotaMemoRecord]) -> None:
    """Populate all dealer blocks, summary formulas, and dealer count in D13."""
    _adjust_dealer_slots(ws, len(records))

    for idx, rec in enumerate(records):
        r0 = TEMPLATE_FIRST_DATA_ROW + idx * ROWS_PER_DEALER
        r1 = r0 + 1
        r2 = r0 + 2

        _com_retry(lambda r=r0, v=rec.dealer_display: setattr(ws.Range(f"D{r}"), "Value", v))
        dt_val = (
            date_to_excel_serial(rec.receipt_date)
            if rec.receipt_date is not None
            else None
        )
        _com_retry(lambda r=r0, v=dt_val: setattr(ws.Range(f"M{r}"), "Value", v))

        _com_retry(lambda r=r0: setattr(ws.Range(f"N{r}"), "Value", "จำนวนถังทำลายที่คืน (ถัง)"))
        _com_retry(lambda r=r1: setattr(ws.Range(f"N{r}"), "Value", "จำนวนถังใหม่ที่ได้รับจัดสรร (ถัง)"))
        _com_retry(
            lambda r=r2: setattr(
                ws.Range(f"N{r}"), "Value", "จำนวนถังคงเหลือที่ OR ยังไม่สามารถจัดสรรให้ได้"
            )
        )

        for col_offset, col_letter in enumerate(OUTPUT_COL_LETTERS):
            col_num = 16 + col_offset  # P=16 .. V=22
            _com_retry(
                lambda r=r0, c=col_num, v=rec.returned[col_offset]: setattr(
                    ws.Cells(r, c), "Value", v
                )
            )
            _com_retry(
                lambda r=r1, c=col_num, v=rec.allocated[col_offset]: setattr(
                    ws.Cells(r, c), "Value", v
                )
            )
            _com_retry(
                lambda r=r2, c=col_num, f=build_remaining_formula(col_letter, r0, r1): setattr(
                    ws.Cells(r, c), "Formula", f
                )
            )

        _com_retry(lambda r=r0, f=build_total_formula(r0): setattr(ws.Range(f"W{r}"), "Formula", f))
        _com_retry(lambda r=r1, f=build_total_formula(r1): setattr(ws.Range(f"W{r}"), "Formula", f))
        _com_retry(
            lambda r=r2, f=build_remaining_formula("W", r0, r1): setattr(
                ws.Range(f"W{r}"), "Formula", f
            )
        )
        _com_retry(
            lambda r=r1, f=build_quota_remaining_formula(rec.quota_base, r1): setattr(
                ws.Range(f"X{r}"), "Formula", f
            )
        )

    last_data_row = TEMPLATE_FIRST_DATA_ROW + len(records) * ROWS_PER_DEALER - 1
    sum_r0 = last_data_row + 1
    sum_r1 = last_data_row + 2
    sum_r2 = last_data_row + 3

    summary_rows = (
        (sum_r0, "จำนวนถังทำลายที่คืน (ถัง)"),
        (sum_r1, "จำนวนถังใหม่ที่ได้รับจัดสรร (ถัง)"),
        (sum_r2, "จำนวนถังคงเหลือที่ OR ยังไม่สามารถจัดสรรให้ได้"),
    )
    for s_row, label in summary_rows:
        for col_letter in (*OUTPUT_COL_LETTERS, "W"):
            _com_retry(
                lambda r=s_row, col=col_letter, f=build_summary_formula(
                    label, col_letter, last_data_row
                ): setattr(ws.Range(f"{col}{r}"), "Formula", f)
            )

    d13_val = _com_retry(lambda: ws.Range("D13").Value)
    if isinstance(d13_val, str):
        updated_d13 = re.sub(r"ทั้งหมด\s+\d+\s+ราย", f"ทั้งหมด {len(records)} ราย", d13_val)
        if updated_d13 != d13_val:
            _com_retry(lambda: setattr(ws.Range("D13"), "Value", updated_d13))


def generate_quota_memo(
    source_path: str = DEFAULT_SOURCE_PATH,
    template_path: str = DEFAULT_TEMPLATE_PATH,
    output_dir: str = DEFAULT_OUTPUT_DIR,
    *,
    output_path: str | None = None,
) -> tuple[str, int]:
    """Generate the quota approval memo .xlsx file using Excel COM and return (out_path, count)."""
    import pythoncom
    import win32com.client

    template_ym, records = load_memo_data(source_path, template_path)
    if not records:
        raise ValueError(
            f"ไม่พบข้อมูลในตาราง AlloTable ที่ตรงกับรอบจัดสรร {format_thai_abbr_month_year(template_ym)}"
        )

    final_output_path = output_path or os.path.join(output_dir, build_output_filename(template_ym))
    os.makedirs(os.path.dirname(os.path.abspath(final_output_path)), exist_ok=True)

    # Work in a local temp folder so OneDrive sync does not lock or interfere with Excel COM.
    tmp_dir = tempfile.mkdtemp(prefix="quota_memo_")
    work_xlsx = os.path.join(tmp_dir, os.path.basename(final_output_path))
    _copy_resilient(template_path, work_xlsx)

    pythoncom.CoInitialize()
    excel = win32com.client.DispatchEx("Excel.Application")
    excel.Visible = False
    excel.DisplayAlerts = False
    excel.ScreenUpdating = False
    try:
        excel.EnableEvents = False
    except Exception:
        pass

    ws = None
    wb = None
    try:
        wb = _com_retry(
            lambda: excel.Workbooks.Open(os.path.abspath(work_xlsx), UpdateLinks=0, ReadOnly=False)
        )
        try:
            excel.Calculation = -4135  # xlCalculationManual
        except Exception:
            pass
        sheet_names = _com_retry(lambda: [s.Name for s in wb.Worksheets])
        ws = (
            wb.Worksheets(TEMPLATE_SHEET_NAME)
            if TEMPLATE_SHEET_NAME in sheet_names
            else wb.ActiveSheet
        )
        _populate_worksheet(ws, records)
        try:
            excel.Calculation = -4105  # xlCalculationAutomatic
        except Exception:
            pass
        _com_retry(lambda: wb.Application.CalculateFull())
        _com_retry(lambda: wb.Save())
    finally:
        ws = None
        if wb is not None:
            try:
                _com_retry(lambda: wb.Close(SaveChanges=False))
            except Exception:
                pass
            wb = None
        try:
            excel.Quit()
        except Exception:
            pass
        excel = None
        gc.collect()
        pythoncom.CoUninitialize()

    try:
        for attempt in range(4):
            try:
                _copy_resilient(work_xlsx, final_output_path)
                break
            except PermissionError as exc:
                if attempt == 3:
                    raise PermissionError(
                        f"ไม่สามารถเขียนทับไฟล์ปลายทางได้ เนื่องจากไฟล์อาจกำลังเปิดใช้งานอยู่ใน Excel: {final_output_path}"
                    ) from exc
                time.sleep(0.3)
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)

    return final_output_path, len(records)


def main(argv: Sequence[str] | None = None) -> int:
    if hasattr(sys.stdout, "reconfigure"):
        try:
            sys.stdout.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass

    parser = argparse.ArgumentParser(
        description="สร้างแบบฟอร์มขออนุมัติโควต้ามัดจำถังใหม่ทดแทนถังทำลาย (.xlsx) ตาม cell X7"
    )
    parser.add_argument("--source", default=DEFAULT_SOURCE_PATH, help="Path ไฟล์ DamagedCylinderProjectData.xlsx")
    parser.add_argument("--template", default=DEFAULT_TEMPLATE_PATH, help="Path ไฟล์ Template .xlsx")
    parser.add_argument("--output-dir", default=DEFAULT_OUTPUT_DIR, help="โฟลเดอร์สำหรับบันทึกไฟล์ผลลัพธ์")
    parser.add_argument("--output-file", default=None, help="ระบุ Path ไฟล์ปลายทางเอง (ถ้ามี)")
    args = parser.parse_args(argv)

    print("กำลังอ่านข้อมูลและสร้างไฟล์ Excel (อาจใช้เวลาประมาณ 5-15 วินาที)...", flush=True)
    try:
        out_path, count = generate_quota_memo(
            source_path=args.source,
            template_path=args.template,
            output_dir=args.output_dir,
            output_path=args.output_file,
        )
    except Exception as exc:
        print(f"เกิดข้อผิดพลาด: {exc}", flush=True)
        return 1
    print(f"สร้างไฟล์สำเร็จ: {out_path} (จำนวนผู้แทนจำหน่ายฯ {count} ราย)", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
