from __future__ import annotations

import ctypes
import datetime
import os
import re
import shutil
import tempfile
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Callable, Iterable, Iterator

import openpyxl

DEFAULT_SOURCE_PATH = r"D:\OneDrive - PTTOR\LPG_Dashboard - LPG_Dashboard\Rawdata\DamagedCylinderProjectData.xlsx"
DEFAULT_TEMPLATE_PATH = r"D:\611515\Desktop\AI_Working\DamageCylinderProject\File\หนังสือแจ้งผู้แทนมัดจำถังใหม่ทดแทนถังทำลาย_template.xlsx"
DEFAULT_OUTPUT_DIR = r"D:\OneDrive - PTTOR\งาน_กห.ตหธ\โครงการคืนถังทำลาย\เอกสารคืนถังทำลายต่างๆ\หนังสือแจ้งผู้แทนจำหน่ายฯจัดสรรมัดจำถังใหม่ทดแทนถังทำลาย"

THAI_MONTHS = {
    1: "มกราคม",
    2: "กุมภาพันธ์",
    3: "มีนาคม",
    4: "เมษายน",
    5: "พฤษภาคม",
    6: "มิถุนายน",
    7: "กรกฎาคม",
    8: "สิงหาคม",
    9: "กันยายน",
    10: "ตุลาคม",
    11: "พฤศจิกายน",
    12: "ธันวาคม",
}

CYLINDER_TYPES = [
    "4 kg.",
    "7 kg.",
    "15 kg.",
    "15 kg. FL.",
    "48 kg.",
    "48 kg. L/W",
    "Composite",
]

RET_SOURCE_COLS = ["4kg.", "7kg.", "15kg.", "15 kgFL.", "48kg.", "48kg.L/W", "Composite"]
ALLO_SOURCE_COLS = ["4kg.Allo", "7kg.Allo", "15kg.Allo", "15 kgFL.Allo", "48kg.Allo", "48kg.L/Wallo", "CompositeAllo"]

_INVALID_FILENAME_CHARS = re.compile(r'[\\/:*?"<>|]+')


@dataclass(frozen=True)
class AllocationRecord:
    row_index: int
    order_no: str
    round_ym: tuple[int, int] | None
    round_label: str
    division: str
    zone: str
    seq: str
    ship_to: str
    dealer: str
    returned: tuple[int | float, ...]
    allocated: tuple[int | float, ...]
    manager: str

    @property
    def returned_total(self) -> int | float:
        total = sum(self.returned)
        return int(total) if float(total).is_integer() else total

    @property
    def allocated_total(self) -> int | float:
        total = sum(self.allocated)
        return int(total) if float(total).is_integer() else total

    @property
    def remaining(self) -> tuple[int | float, ...]:
        vals = []
        for r, a in zip(self.returned, self.allocated):
            diff = r - a
            vals.append(int(diff) if float(diff).is_integer() else diff)
        return tuple(vals)

    @property
    def remaining_total(self) -> int | float:
        diff = self.returned_total - self.allocated_total
        return int(diff) if float(diff).is_integer() else diff

    @property
    def base_filename(self) -> str:
        seq_clean = sanitize_filename_part(self.seq)
        dealer_clean = sanitize_filename_part(self.dealer)
        zone_clean = sanitize_filename_part(self.zone)
        return f"หนังสือแจ้งผู้แทนมัดจำถังใหม่ทดแทนถังทำลาย_{seq_clean}_{dealer_clean}_{zone_clean}"


@dataclass(frozen=True)
class LoadedWorkbookData:
    template_t7: datetime.date | None
    template_ym: tuple[int, int] | None
    records: list[AllocationRecord]
    available_months: list[tuple[tuple[int, int], str]]
    available_zones: list[str]
    missing_managers: list[str]


def sanitize_filename_part(text: str) -> str:
    cleaned = _INVALID_FILENAME_CHARS.sub("_", (text or "").strip())
    return cleaned.strip(" .")


def to_number(val: object) -> int | float:
    if val is None or val == "":
        return 0
    if isinstance(val, bool):
        return 0
    if isinstance(val, (int, float)):
        return int(val) if float(val).is_integer() else float(val)
    try:
        num = float(str(val).strip().replace(",", ""))
        return int(num) if num.is_integer() else num
    except ValueError:
        return 0


def parse_year_month(val: object) -> tuple[int, int] | None:
    if isinstance(val, (datetime.datetime, datetime.date)):
        return (val.year, val.month)
    if isinstance(val, str):
        s = val.strip()
        for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%m/%d/%Y", "%Y/%m/%d"):
            try:
                dt = datetime.datetime.strptime(s, fmt)
                return (dt.year, dt.month)
            except ValueError:
                pass
    return None


def format_thai_month(ym: tuple[int, int] | None) -> str:
    if not ym:
        return "-"
    year, month = ym
    thai_year = year + 543
    month_name = THAI_MONTHS.get(month, str(month))
    return f"{month_name} {thai_year}"


def format_month_folder(ym: tuple[int, int] | None) -> str:
    if not ym:
        return ""
    year, month = ym
    return f"{THAI_MONTHS.get(month, str(month))}{year + 543}"


def _copy_via_win32(src_path: str, dst_path: str) -> bool:
    """Copy a file using Win32 CopyFileW, which succeeds even when Excel holds a lock."""
    if os.name != "nt":
        return False
    try:
        return bool(ctypes.windll.kernel32.CopyFileW(src_path, dst_path, False))
    except Exception:
        return False


def _copy_resilient(src_path: str, dst_path: str) -> None:
    """Copy a file, falling back to Win32 CopyFileW when Excel/OneDrive locks it."""
    try:
        shutil.copy2(src_path, dst_path)
    except PermissionError:
        if not _copy_via_win32(src_path, dst_path):
            raise


@contextmanager
def open_workbook_resilient(
    path: str, *, data_only: bool = True, read_only: bool = False
) -> Iterator[openpyxl.Workbook]:
    """Load an Excel workbook, falling back to a temp copy if Excel/OneDrive locks it."""
    tmp_path: str | None = None
    try:
        wb = openpyxl.load_workbook(path, data_only=data_only, read_only=read_only)
    except PermissionError:
        fd, tmp_path = tempfile.mkstemp(suffix=".xlsx", prefix="cyl_read_")
        os.close(fd)
        _copy_resilient(path, tmp_path)
        wb = openpyxl.load_workbook(tmp_path, data_only=data_only, read_only=read_only)
    try:
        yield wb
    finally:
        try:
            wb.close()
        finally:
            if tmp_path and os.path.exists(tmp_path):
                try:
                    os.remove(tmp_path)
                except OSError:
                    pass


def read_template_t7(template_path: str) -> tuple[datetime.date | None, tuple[int, int] | None]:
    with open_workbook_resilient(template_path, data_only=True, read_only=True) as wb:
        if "หนังสือแจ้ง" in wb.sheetnames:
            ws = wb["หนังสือแจ้ง"]
        else:
            ws = wb.active
        t7_val = ws["T7"].value
        dt = None
        if isinstance(t7_val, datetime.datetime):
            dt = t7_val.date()
        elif isinstance(t7_val, datetime.date):
            dt = t7_val
        return dt, parse_year_month(t7_val)


def _read_table_rows(ws, table_name: str) -> tuple[list[str], list[list[object]]]:
    if table_name not in ws.tables:
        raise KeyError(f"ไม่พบตาราง '{table_name}' ในชีต '{ws.title}'")
    ref = ws.tables[table_name].ref
    min_c, min_r, max_c, max_r = openpyxl.utils.range_boundaries(ref)
    headers = [
        str(ws.cell(min_r, c).value).strip() if ws.cell(min_r, c).value is not None else ""
        for c in range(min_c, max_c + 1)
    ]
    rows: list[list[object]] = []
    for r in range(min_r + 1, max_r + 1):
        rows.append([ws.cell(r, c).value for c in range(min_c, max_c + 1)])
    return headers, rows


def load_workbook_data(source_path: str, template_path: str) -> LoadedWorkbookData:
    if not os.path.isfile(source_path):
        raise FileNotFoundError(f"ไม่พบไฟล์ข้อมูล: {source_path}")
    if not os.path.isfile(template_path):
        raise FileNotFoundError(f"ไม่พบไฟล์ Template: {template_path}")

    t7_date, t7_ym = read_template_t7(template_path)

    with open_workbook_resilient(source_path, data_only=True) as wb:
        if "DropDown" not in wb.sheetnames:
            raise KeyError("ไม่พบชีต 'DropDown' ในไฟล์ข้อมูล")
        if "ประชุมจัดสรรถัง" not in wb.sheetnames:
            raise KeyError("ไม่พบชีต 'ประชุมจัดสรรถัง' ในไฟล์ข้อมูล")

        dd_headers, dd_rows = _read_table_rows(wb["DropDown"], "AM")
        idx_zone = dd_headers.index("เขตการขาย")
        idx_mgr = dd_headers.index("ผู้จัดการเขตการขาย")
        am_map: dict[str, str] = {}
        for row in dd_rows:
            z = row[idx_zone]
            m = row[idx_mgr]
            if z is not None and str(z).strip():
                am_map[str(z).strip()] = str(m).strip() if m is not None else ""

        allo_headers, allo_rows = _read_table_rows(wb["ประชุมจัดสรรถัง"], "AlloTable")
        col_idx = {h: i for i, h in enumerate(allo_headers) if h}

        required_cols = ["รอบจัดสรร", "เขตขาย", "ลำดับคืนถัง", "ชื่อผู้แทนจำหน่าย"]
        for col_name in required_cols:
            if col_name not in col_idx:
                raise KeyError(f"ไม่พบคอลัมน์ '{col_name}' ในตาราง AlloTable")

        records: list[AllocationRecord] = []
        months_seen: dict[tuple[int, int], str] = {}
        zones_seen: set[str] = set()
        missing_managers: set[str] = set()

        for offset, row in enumerate(allo_rows, start=1):
            dealer_raw = row[col_idx["ชื่อผู้แทนจำหน่าย"]]
            if dealer_raw is None or not str(dealer_raw).strip():
                continue

            ym = parse_year_month(row[col_idx["รอบจัดสรร"]])
            ym_label = format_thai_month(ym)
            if ym:
                months_seen[ym] = ym_label

            zone = str(row[col_idx["เขตขาย"]] or "").strip()
            if zone:
                zones_seen.add(zone)

            mgr = am_map.get(zone, "")
            if zone and not mgr:
                missing_managers.add(zone)

            seq = str(row[col_idx["ลำดับคืนถัง"]] or "").strip()
            order_no = str(row[col_idx["ลำดับ"]] or offset).strip() if "ลำดับ" in col_idx else str(offset)
            division = str(row[col_idx["ส่วนขาย"]] or "").strip() if "ส่วนขาย" in col_idx else ""
            ship_to = str(row[col_idx["Ship-to"]] or "").strip() if "Ship-to" in col_idx else ""

            ret_vals = tuple(
                to_number(row[col_idx[c]]) if c in col_idx else 0
                for c in RET_SOURCE_COLS
            )
            allo_vals = tuple(
                to_number(row[col_idx[c]]) if c in col_idx else 0
                for c in ALLO_SOURCE_COLS
            )

            records.append(
                AllocationRecord(
                    row_index=offset,
                    order_no=order_no,
                    round_ym=ym,
                    round_label=ym_label,
                    division=division,
                    zone=zone,
                    seq=seq,
                    ship_to=ship_to,
                    dealer=str(dealer_raw).strip(),
                    returned=ret_vals,
                    allocated=allo_vals,
                    manager=mgr,
                )
            )

        sorted_months = sorted(months_seen.items(), key=lambda x: x[0], reverse=True)
        sorted_zones = sorted(zones_seen)
        return LoadedWorkbookData(
            template_t7=t7_date,
            template_ym=t7_ym,
            records=records,
            available_months=sorted_months,
            available_zones=sorted_zones,
            missing_managers=sorted(missing_managers),
        )


def resolve_target_dir(base_output_dir: str, record: AllocationRecord, group_by_month: bool) -> str:
    if group_by_month and record.round_ym:
        return os.path.join(base_output_dir, format_month_folder(record.round_ym))
    return base_output_dir


def generate_documents(
    records: Iterable[AllocationRecord],
    template_path: str,
    output_dir: str,
    *,
    export_excel: bool = True,
    export_pdf: bool = True,
    group_by_month: bool = False,
    cancel_check: Callable[[], bool] | None = None,
    progress_cb: Callable[[int, int, AllocationRecord, str, str], None] | None = None,
) -> tuple[int, int, list[str]]:
    """
    Generate Excel and/or PDF documents using Microsoft Excel COM so template
    logos, checkboxes, Thai fonts, print area, and formulas are preserved.

    Returns (success_count, total_count, error_messages).
    """
    import pythoncom
    import win32com.client

    record_list = list(records)
    total = len(record_list)
    if total == 0:
        return 0, 0, []
    if not export_excel and not export_pdf:
        raise ValueError("กรุณาเลือกอย่างน้อย 1 รูปแบบไฟล์ (Excel หรือ PDF)")
    if not os.path.isfile(template_path):
        raise FileNotFoundError(f"ไม่พบไฟล์ Template: {template_path}")

    os.makedirs(output_dir, exist_ok=True)

    pythoncom.CoInitialize()
    excel = win32com.client.DispatchEx("Excel.Application")
    excel.Visible = False
    excel.DisplayAlerts = False
    excel.ScreenUpdating = False

    success_count = 0
    errors: list[str] = []

    try:
        for idx, rec in enumerate(record_list, start=1):
            if cancel_check and cancel_check():
                if progress_cb:
                    progress_cb(idx - 1, total, rec, "cancelled", "ยกเลิกโดยผู้ใช้")
                break

            if progress_cb:
                progress_cb(idx - 1, total, rec, "working", "กำลังสร้างไฟล์...")

            target_dir = resolve_target_dir(output_dir, rec, group_by_month)
            os.makedirs(target_dir, exist_ok=True)

            base_name = rec.base_filename
            xlsx_out = os.path.join(target_dir, base_name + ".xlsx")
            pdf_out = os.path.join(target_dir, base_name + ".pdf")

            # Use a temporary xlsx inside target_dir if user only wants PDF
            work_xlsx = xlsx_out if export_excel else os.path.join(target_dir, f"__tmp_{base_name}.xlsx")

            wb = None
            try:
                _copy_resilient(template_path, work_xlsx)
                wb = excel.Workbooks.Open(os.path.abspath(work_xlsx), UpdateLinks=0, ReadOnly=False)
                ws = wb.Worksheets("หนังสือแจ้ง")

                ws.Range("C6").Value = f"เรียน : ผู้แทนจำหน่ายฯ {rec.dealer}"
                for offset, val in enumerate(rec.returned):
                    ws.Cells(14, 11 + offset).Value = val
                for offset, val in enumerate(rec.allocated):
                    ws.Cells(15, 11 + offset).Value = val
                ws.Range("J23").Value = rec.manager
                ws.Range("J24").Value = f"ผู้จัดการเขตการขาย {rec.zone}"

                wb.Application.CalculateFull()
                if export_excel:
                    wb.Save()
                if export_pdf:
                    ws.ExportAsFixedFormat(
                        Type=0,
                        Filename=os.path.abspath(pdf_out),
                        Quality=0,
                        IncludeDocProperties=True,
                        IgnorePrintAreas=False,
                        OpenAfterPublish=False,
                    )

                success_count += 1
                created_parts = []
                if export_excel:
                    created_parts.append("Excel")
                if export_pdf:
                    created_parts.append("PDF")
                if progress_cb:
                    progress_cb(idx, total, rec, "done", f"สำเร็จ ({' + '.join(created_parts)})")
            except Exception as exc:
                msg = f"{base_name}: {exc}"
                errors.append(msg)
                if progress_cb:
                    progress_cb(idx, total, rec, "error", f"ผิดพลาด: {exc}")
            finally:
                if wb is not None:
                    try:
                        wb.Close(SaveChanges=False)
                    except Exception:
                        pass
                if not export_excel and os.path.exists(work_xlsx):
                    try:
                        os.remove(work_xlsx)
                    except OSError:
                        pass
    finally:
        try:
            excel.Quit()
        except Exception:
            pass
        pythoncom.CoUninitialize()

    return success_count, total, errors
