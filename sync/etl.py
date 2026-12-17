from __future__ import annotations

import datetime as dt
import hashlib
import os
import shutil
import time
from collections import Counter
from typing import Any

import openpyxl

DEFAULT_EXCEL_PATH = (
    r"D:\OneDrive - PTTOR\งาน_กห.ตหธ\โครงการคืนถังทำลาย\แบบฟอร์มโครงการคืนถังทำลายต่างๆ"
    r"\รายงานเงินมัดจำถังก๊าซรวม ขส.ขภ.xlsx"
)
TARGET_SHEET_NAME = "รวม ขส. ขภ."
EXCEL_ERROR_TOKENS = {"#DIV/0!", "#N/A", "#VALUE!", "#REF!", "#NAME?", "#NUM!", "#NULL!"}


def copy_with_retry(src_path: str, dst_path: str, retries: int = 6, delay_sec: float = 2.0) -> None:
    """Copies Excel file to a temp path, retrying if OneDrive or Excel holds a transient lock."""
    os.makedirs(os.path.dirname(dst_path), exist_ok=True)
    last_err: Exception | None = None
    for attempt in range(1, retries + 1):
        try:
            shutil.copy2(src_path, dst_path)
            return
        except (PermissionError, OSError) as exc:
            last_err = exc
            if attempt < retries:
                time.sleep(delay_sec)
    raise RuntimeError(f"ไม่สามารถอ่านไฟล์ Excel ได้หลังจากลอง {retries} ครั้ง: {last_err}")


def compute_file_sha256(file_path: str) -> str:
    h = hashlib.sha256()
    with open(file_path, "rb") as f:
        while chunk := f.read(1024 * 1024):
            h.update(chunk)
    return h.hexdigest()


def clean_str(val: Any) -> str | None:
    if val is None:
        return None
    if isinstance(val, bool):
        return str(val)
    if isinstance(val, int):
        return str(val)
    if isinstance(val, float):
        if val != val:  # NaN
            return None
        if val.is_integer():
            return str(int(val))
        return str(val)
    s = str(val).strip()
    if not s or s in EXCEL_ERROR_TOKENS:
        return None
    return s


def clean_float(val: Any, default: float | None = None) -> float | None:
    if val is None or isinstance(val, bool):
        return default
    if isinstance(val, (int, float)):
        if val != val:  # NaN
            return default
        return float(val)
    s = str(val).strip().replace(",", "")
    if not s or s in EXCEL_ERROR_TOKENS:
        return default
    try:
        return float(s)
    except ValueError:
        return default


def parse_excel_date(val: Any) -> tuple[str | None, str | None]:
    """Returns (display_dd_mm_yyyy, iso_yyyy_mm_dd)."""
    if val is None:
        return None, None
    if isinstance(val, (dt.datetime, dt.date)):
        return val.strftime("%d.%m.%Y"), val.strftime("%Y-%m-%d")
    s = clean_str(val)
    if not s:
        return None, None
    # Expected DD.MM.YYYY
    parts = s.split(".")
    if len(parts) == 3 and len(parts[0]) == 2 and len(parts[1]) == 2 and len(parts[2]) == 4:
        day, month, year = parts
        if day.isdigit() and month.isdigit() and year.isdigit():
            return s, f"{year}-{month}-{day}"
    # Fallback YYYY-MM-DD
    if len(s) == 10 and s[4] == "-" and s[7] == "-":
        y, m, d = s.split("-")
        if y.isdigit() and m.isdigit() and d.isdigit():
            return f"{d}.{m}.{y}", s
    return s, None


def compute_row_content_hash(rec: dict[str, Any]) -> str:
    parts = [
        str(rec.get(k) if rec.get(k) is not None else "")
        for k in (
            "sales_area",
            "customer_code",
            "customer_name",
            "document_number",
            "doc_date",
            "posting_date",
            "doc_type",
            "sale_order",
            "mat_doc",
            "mat_doc_new",
            "billing_number",
            "billing_number_new",
            "plnt",
            "ba",
            "material_code",
            "description",
            "su",
            "quantity",
            "total_amount",
            "lcurr",
            "clrng_doc",
            "user_name",
            "reference_key_3",
            "remark",
            "sales_division",
            "deposit_unit_value",
            "year",
            "used_flag",
            "return_ref",
            "doc_date_year",
        )
    ]
    raw = "\x1f".join(parts)
    return hashlib.sha1(raw.encode("utf-8")).hexdigest()[:16]


def extract_sheet_rows(xlsx_path: str, sheet_name: str = TARGET_SHEET_NAME) -> dict[str, Any]:
    """
    Streams sheet 'รวม ขส. ขภ.' using openpyxl read_only=True, data_only=True.
    Filters out empty rows and extracts '@DD.MM.YYYY' marker as report_as_of.
    """
    wb = openpyxl.load_workbook(xlsx_path, data_only=True, read_only=True)
    if sheet_name not in wb.sheetnames:
        wb.close()
        raise KeyError(f"ไม่พบ Sheet '{sheet_name}' ในไฟล์ Excel (พบ: {wb.sheetnames})")

    ws = wb[sheet_name]
    rows: list[dict[str, Any]] = []
    hash_counts: Counter[str] = Counter()
    report_as_of: str | None = None
    total_qty = 0.0
    total_amount = 0.0
    opening_count = 0

    for row_num, raw in enumerate(ws.iter_rows(values_only=True), start=1):
        if row_num == 1:
            continue
        if not raw or not any(v is not None and v != "" for v in raw):
            continue

        # Pad to 30 columns if trailing cells were omitted
        padded = list(raw) + [None] * max(0, 30 - len(raw))

        first_str = clean_str(padded[0])
        customer_code = clean_str(padded[1])
        document_number = clean_str(padded[3])

        # Trailing metadata marker row e.g. '@30.11.2026'
        if first_str and first_str.startswith("@") and customer_code is None and document_number is None:
            report_as_of = first_str[1:].strip()
            continue

        doc_date, doc_date_iso = parse_excel_date(padded[4])
        posting_date, posting_date_iso = parse_excel_date(padded[5])
        qty = clean_float(padded[17], 0.0) or 0.0
        amt = clean_float(padded[18], 0.0) or 0.0
        unit_val = clean_float(padded[25], None)
        is_opening = 1 if (customer_code is not None and document_number is None) else 0

        raw_year = clean_str(padded[26])
        if raw_year and (raw_year.startswith("=") or not raw_year.isdigit()):
            raw_year = posting_date_iso[:4] if posting_date_iso else None

        raw_doc_year = clean_str(padded[29])
        if raw_doc_year and (raw_doc_year.startswith("=") or not raw_doc_year.isdigit()):
            raw_doc_year = doc_date_iso[:4] if doc_date_iso else None

        rec: dict[str, Any] = {
            "excel_row_num": row_num,
            "is_opening_balance": is_opening,
            "sales_area": first_str,
            "customer_code": customer_code,
            "customer_name": clean_str(padded[2]),
            "document_number": document_number,
            "doc_date": doc_date,
            "doc_date_iso": doc_date_iso,
            "posting_date": posting_date,
            "posting_date_iso": posting_date_iso,
            "doc_type": clean_str(padded[6]),
            "sale_order": clean_str(padded[7]),
            "mat_doc": clean_str(padded[8]),
            "mat_doc_new": clean_str(padded[9]),
            "billing_number": clean_str(padded[10]),
            "billing_number_new": clean_str(padded[11]),
            "plnt": clean_str(padded[12]),
            "ba": clean_str(padded[13]),
            "material_code": clean_str(padded[14]),
            "description": clean_str(padded[15]),
            "su": clean_str(padded[16]),
            "quantity": int(qty) if qty.is_integer() else qty,
            "total_amount": round(amt, 4),
            "lcurr": clean_str(padded[19]),
            "clrng_doc": clean_str(padded[20]),
            "user_name": clean_str(padded[21]),
            "reference_key_3": clean_str(padded[22]),
            "remark": clean_str(padded[23]),
            "sales_division": clean_str(padded[24]),
            "deposit_unit_value": round(unit_val, 4) if unit_val is not None else None,
            "year": raw_year,
            "used_flag": clean_str(padded[27]),
            "return_ref": clean_str(padded[28]),
            "doc_date_year": raw_doc_year,
        }

        c_hash = compute_row_content_hash(rec)
        hash_counts[c_hash] += 1
        rec["row_uid"] = f"{c_hash}#{hash_counts[c_hash]}"

        rows.append(rec)
        total_qty += qty
        total_amount += amt
        if is_opening:
            opening_count += 1

    wb.close()
    return {
        "rows": rows,
        "report_as_of": report_as_of,
        "total_rows": len(rows),
        "total_qty": total_qty,
        "total_amount": round(total_amount, 2),
        "opening_count": opening_count,
    }
