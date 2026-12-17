from __future__ import annotations

import argparse
import json
import logging
import os
import sqlite3
import sys
import time
import urllib.error
import urllib.request
from typing import Any

from etl import DEFAULT_EXCEL_PATH, compute_file_sha256, copy_with_retry, extract_sheet_rows

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATE_DB_PATH = os.path.join(BASE_DIR, "state", "sync_state.sqlite")
TMP_XLSX_PATH = os.path.join(BASE_DIR, "tmp", "source_copy.xlsx")
LOG_DIR = os.path.join(BASE_DIR, "logs")
LOG_PATH = os.path.join(LOG_DIR, "sync.log")
CONFIG_PATH = os.path.join(BASE_DIR, "config.json")


def setup_logging() -> logging.Logger:
    os.makedirs(LOG_DIR, exist_ok=True)
    logger = logging.getLogger("sync_excel")
    logger.setLevel(logging.INFO)
    if not logger.handlers:
        fmt = logging.Formatter("%(asctime)s [%(levelname)s] %(message)s")
        fh = logging.FileHandler(LOG_PATH, encoding="utf-8")
        fh.setFormatter(fmt)
        sh = logging.StreamHandler(sys.stdout)
        sh.setFormatter(fmt)
        logger.addHandler(fh)
        logger.addHandler(sh)
    return logger


def load_config() -> dict[str, str]:
    cfg: dict[str, str] = {}
    if os.path.exists(CONFIG_PATH):
        with open(CONFIG_PATH, "r", encoding="utf-8") as f:
            cfg = json.load(f)
    return {
        "worker_url": os.environ.get("WORKER_URL", cfg.get("worker_url", "")).rstrip("/"),
        "sync_api_key": os.environ.get("SYNC_API_KEY", cfg.get("sync_api_key", "")),
        "excel_path": os.environ.get("EXCEL_PATH", cfg.get("excel_path", DEFAULT_EXCEL_PATH)),
    }


def init_state_db() -> sqlite3.Connection:
    os.makedirs(os.path.dirname(STATE_DB_PATH), exist_ok=True)
    conn = sqlite3.connect(STATE_DB_PATH)
    conn.execute("CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT)")
    conn.execute("CREATE TABLE IF NOT EXISTS synced_uids (row_uid TEXT PRIMARY KEY)")
    conn.commit()
    return conn


def get_kv(conn: sqlite3.Connection, key: str) -> str | None:
    cur = conn.execute("SELECT value FROM kv WHERE key = ?", (key,))
    row = cur.fetchone()
    return row[0] if row else None


def set_kv(conn: sqlite3.Connection, key: str, value: str) -> None:
    conn.execute("INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)", (key, value))


def get_json(
    url: str, retries: int = 3, timeout: int = 30
) -> dict[str, Any]:
    headers = {"User-Agent": "Mozilla/5.0 SearchDepositCylinder-Sync/1.0"}
    is_local = url.startswith("http://127.0.0.1") or url.startswith("http://localhost")
    opener = (
        urllib.request.build_opener(urllib.request.ProxyHandler({}))
        if is_local
        else urllib.request.build_opener()
    )
    last_err: Exception | None = None
    for attempt in range(1, retries + 1):
        req = urllib.request.Request(url, headers=headers, method="GET")
        try:
            with opener.open(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError) as exc:
            last_err = exc
            if attempt < retries:
                time.sleep(1.5 * attempt)
    raise RuntimeError(f"ไม่สามารถดึงสถานะจาก Worker ได้ ({url}): {last_err}")


def post_json(
    url: str, api_key: str, payload: dict[str, Any], retries: int = 4, timeout: int = 120
) -> dict[str, Any]:
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    headers = {
        "Content-Type": "application/json; charset=utf-8",
        "Authorization": f"Bearer {api_key}",
        "User-Agent": "Mozilla/5.0 SearchDepositCylinder-Sync/1.0",
    }
    is_local = url.startswith("http://127.0.0.1") or url.startswith("http://localhost")
    opener = (
        urllib.request.build_opener(urllib.request.ProxyHandler({}))
        if is_local
        else urllib.request.build_opener()
    )
    last_err: Exception | None = None
    for attempt in range(1, retries + 1):
        req = urllib.request.Request(url, data=data, headers=headers, method="POST")
        try:
            with opener.open(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except (urllib.error.HTTPError, urllib.error.URLError, TimeoutError) as exc:
            last_err = exc
            if isinstance(exc, urllib.error.HTTPError) and exc.code in (400, 401, 403, 429):
                detail = exc.read().decode("utf-8", errors="ignore")
                raise RuntimeError(f"API error {exc.code}: {detail}") from exc
            if attempt < retries:
                time.sleep(2.0 * attempt)
    raise RuntimeError(f"เชื่อมต่อ Worker ล้มเหลว ({url}): {last_err}")


def sql_literal(val: Any) -> str:
    if val is None:
        return "NULL"
    if isinstance(val, bool):
        return "1" if val else "0"
    if isinstance(val, (int, float)):
        return str(val)
    s = str(val).replace("'", "''")
    return f"'{s}'"


def export_seed_sql(rows: list[dict[str, Any]], report_as_of: str | None, source_hash: str, out_dir: str) -> list[str]:
    """Writes chunked SQL files (~15,000 rows per file) for fast wrangler d1 execute seeding."""
    os.makedirs(out_dir, exist_ok=True)
    cols = [
        "row_uid", "excel_row_num", "is_opening_balance", "sales_area",
        "customer_code", "customer_name", "document_number", "doc_date", "doc_date_iso",
        "posting_date", "posting_date_iso", "doc_type", "sale_order", "mat_doc",
        "mat_doc_new", "billing_number", "billing_number_new", "plnt", "ba",
        "material_code", "description", "su", "quantity", "total_amount",
        "lcurr", "clrng_doc", "user_name", "reference_key_3", "remark",
        "sales_division", "deposit_unit_value", "year", "used_flag",
        "return_ref", "doc_date_year",
    ]
    col_sql = ", ".join(cols)
    files: list[str] = []

    # File 000: clear existing rows
    f0 = os.path.join(out_dir, "000_reset.sql")
    with open(f0, "w", encoding="utf-8") as fp:
        fp.write("DELETE FROM deposits;\n")
    files.append(f0)

    ROWS_PER_FILE = 12000
    ROWS_PER_INSERT = 250
    part = 1
    for i in range(0, len(rows), ROWS_PER_FILE):
        chunk = rows[i : i + ROWS_PER_FILE]
        fpath = os.path.join(out_dir, f"{part:03d}_data.sql")
        with open(fpath, "w", encoding="utf-8") as fp:
            for j in range(0, len(chunk), ROWS_PER_INSERT):
                sub = chunk[j : j + ROWS_PER_INSERT]
                vals_list = [
                    "(" + ", ".join(sql_literal(r.get(c)) for c in cols) + ")"
                    for r in sub
                ]
                fp.write(f"INSERT INTO deposits ({col_sql}) VALUES\n" + ",\n".join(vals_list) + ";\n")
        files.append(fpath)
        part += 1

    # Final file: rebuild FTS + summary tables + metadata
    f_end = os.path.join(out_dir, f"{part:03d}_finalize.sql")
    with open(f_end, "w", encoding="utf-8") as fp:
        fp.write("INSERT INTO deposits_fts(deposits_fts) VALUES('rebuild');\n")
        fp.write("DELETE FROM customers_summary;\n")
        fp.write(
            """INSERT INTO customers_summary (
  customer_code, customer_name, sales_area, sales_division,
  opening_qty, opening_amount, movement_qty, movement_amount,
  net_qty, net_amount, tx_count, return_count, latest_posting_date
)
SELECT
  COALESCE(customer_code, 'UNKNOWN'),
  MAX(COALESCE(customer_name, '-')),
  MAX(sales_area),
  MAX(sales_division),
  SUM(CASE WHEN is_opening_balance = 1 THEN quantity ELSE 0 END),
  SUM(CASE WHEN is_opening_balance = 1 THEN total_amount ELSE 0 END),
  SUM(CASE WHEN is_opening_balance = 0 THEN quantity ELSE 0 END),
  SUM(CASE WHEN is_opening_balance = 0 THEN total_amount ELSE 0 END),
  SUM(quantity),
  SUM(total_amount),
  COUNT(*),
  SUM(CASE WHEN return_ref IS NOT NULL AND return_ref != '' THEN 1 ELSE 0 END),
  MAX(posting_date_iso)
FROM deposits
WHERE customer_code IS NOT NULL AND customer_code != ''
GROUP BY customer_code;\n"""
        )
        fp.write("DELETE FROM filter_options;\n")
        fp.write("INSERT INTO filter_options (option_type, option_value, option_label, row_count) SELECT 'sales_division', sales_division, sales_division, COUNT(*) FROM deposits WHERE sales_division IS NOT NULL AND sales_division != '' GROUP BY sales_division;\n")
        fp.write("INSERT INTO filter_options (option_type, option_value, option_label, row_count) SELECT 'sales_area', sales_area, sales_area, COUNT(*) FROM deposits WHERE sales_area IS NOT NULL AND sales_area != '' GROUP BY sales_area;\n")
        fp.write("INSERT INTO filter_options (option_type, option_value, option_label, row_count) SELECT 'year', year, year, COUNT(*) FROM deposits WHERE year IS NOT NULL AND year != '' GROUP BY year;\n")
        fp.write("INSERT INTO filter_options (option_type, option_value, option_label, row_count) SELECT 'doc_type', doc_type, doc_type, COUNT(*) FROM deposits WHERE doc_type IS NOT NULL AND doc_type != '' GROUP BY doc_type;\n")
        fp.write("INSERT INTO filter_options (option_type, option_value, option_label, row_count) SELECT 'material', material_code, COALESCE(MAX(description), material_code), COUNT(*) FROM deposits WHERE material_code IS NOT NULL AND material_code != '' GROUP BY material_code;\n")
        fp.write(
            f"""INSERT OR REPLACE INTO sync_metadata (key, value)
SELECT 'total_rows', CAST(COUNT(*) AS TEXT) FROM deposits;
INSERT OR REPLACE INTO sync_metadata (key, value)
SELECT 'total_qty', CAST(COALESCE(SUM(quantity), 0) AS TEXT) FROM deposits;
INSERT OR REPLACE INTO sync_metadata (key, value)
SELECT 'total_amount', CAST(COALESCE(SUM(total_amount), 0) AS TEXT) FROM deposits;
INSERT OR REPLACE INTO sync_metadata (key, value)
SELECT 'opening_count', CAST(SUM(CASE WHEN is_opening_balance = 1 THEN 1 ELSE 0 END) AS TEXT) FROM deposits;
INSERT OR REPLACE INTO sync_metadata (key, value)
SELECT 'return_count', CAST(SUM(CASE WHEN return_ref IS NOT NULL AND return_ref != '' THEN 1 ELSE 0 END) AS TEXT) FROM deposits;
INSERT OR REPLACE INTO sync_metadata (key, value) VALUES ('last_synced_at', datetime('now'));
INSERT OR REPLACE INTO sync_metadata (key, value) VALUES ('source_hash', {sql_literal(source_hash)});\n"""
        )
        if report_as_of:
            fp.write(f"INSERT OR REPLACE INTO sync_metadata (key, value) VALUES ('report_as_of', {sql_literal(report_as_of)});\n")
        fp.write(
            f"INSERT INTO sync_logs (sync_type, status, report_as_of, source_hash, total_rows, inserted_rows, deleted_rows, duration_ms, message) VALUES ('seed_sql', 'success', {sql_literal(report_as_of)}, {sql_literal(source_hash)}, {len(rows)}, {len(rows)}, 0, 0, 'Seeded via SQL dump');\n"
        )
    files.append(f_end)
    return files


def sync_once(mode: str, force: bool, export_sql_dir: str | None, logger: logging.Logger) -> None:
    cfg = load_config()
    excel_path = cfg["excel_path"]
    if not os.path.exists(excel_path):
        raise FileNotFoundError(f"ไม่พบไฟล์ Excel ต้นทาง: {excel_path}")

    t0 = time.time()
    logger.info("กำลังคัดลอกไฟล์ Excel เพื่ออ่านข้อมูลอย่างปลอดภัย...")
    copy_with_retry(excel_path, TMP_XLSX_PATH)
    source_hash = compute_file_sha256(TMP_XLSX_PATH)

    conn = init_state_db()
    prev_hash = get_kv(conn, "source_hash")
    remote_total = 0
    if cfg["worker_url"]:
        try:
            remote_meta = get_json(f"{cfg['worker_url']}/api/meta")
            remote_total = int(remote_meta.get("metadata", {}).get("total_rows", "0") or "0")
        except Exception:
            remote_total = -1

    if not force and not export_sql_dir and prev_hash == source_hash and remote_total > 0:
        logger.info("ข้อมูลเป็นปัจจุบันแล้ว (ไฟล์ Excel ยังไม่มีการเปลี่ยนแปลง)")
        conn.close()
        return

    logger.info("กำลังอ่านข้อมูล Sheet 'รวม ขส. ขภ.' ...")
    extracted = extract_sheet_rows(TMP_XLSX_PATH)
    rows: list[dict[str, Any]] = extracted["rows"]
    report_as_of = extracted["report_as_of"]
    logger.info(
        "อ่านข้อมูลสำเร็จ: %d แถว | ยอดยกมา %d แถว | ข้อมูล ณ %s | รวม Quantity=%.0f, Amount=%.2f",
        extracted["total_rows"],
        extracted["opening_count"],
        report_as_of or "-",
        extracted["total_qty"],
        extracted["total_amount"],
    )

    if export_sql_dir:
        files = export_seed_sql(rows, report_as_of, source_hash, export_sql_dir)
        conn.close()
        logger.info("สร้างไฟล์ SQL สำหรับ Seed จำนวน %d ไฟล์ไว้ที่ %s", len(files), export_sql_dir)
        return

    worker_url = cfg["worker_url"]
    api_key = cfg["sync_api_key"]
    if not worker_url or not api_key:
        conn.close()
        raise RuntimeError("กรุณาตั้งค่า worker_url และ sync_api_key ใน sync/config.json ก่อนเริ่ม Sync")

    if remote_total <= 0:
        remote_meta = get_json(f"{worker_url}/api/meta")
        remote_total = int(remote_meta.get("metadata", {}).get("total_rows", "0") or "0")

    old_uids = {row[0] for row in conn.execute("SELECT row_uid FROM synced_uids").fetchall()}
    new_uid_map = {r["row_uid"]: r for r in rows}
    new_uids = set(new_uid_map.keys())

    delete_uids = list(old_uids - new_uids)
    upsert_rows = [r for uid, r in new_uid_map.items() if uid not in old_uids]

    total_changes = len(delete_uids) + len(upsert_rows)
    use_full_staging = (
        mode == "full"
        or remote_total == 0
        or len(old_uids) == 0
        or total_changes > max(5000, int(len(rows) * 0.25))
    )

    if use_full_staging:
        logger.info("กำลังทำ Full Staging Sync (%d แถว) ขึ้น %s ...", len(rows), worker_url)
        post_json(f"{worker_url}/api/sync/begin", api_key, {})
        CHUNK = 300
        for i in range(0, len(rows), CHUNK):
            batch = rows[i : i + CHUNK]
            post_json(f"{worker_url}/api/sync/chunk", api_key, {"rows": batch})
            if (i // CHUNK + 1) % 25 == 0 or i + CHUNK >= len(rows):
                logger.info("  อัปโหลดแล้ว %d / %d แถว", min(i + CHUNK, len(rows)), len(rows))

        logger.info("กำลังสลับข้อมูลจากตารางพักเข้าสู่ตารางหลักทีละช่วง...")
        swap_info = post_json(f"{worker_url}/api/sync/swap-start", api_key, {}, retries=1)
        min_id = int(swap_info["minId"])
        max_id = int(swap_info["maxId"])
        SWAP_STEP = 10000
        for start_id in range(min_id, max_id + 1, SWAP_STEP):
            end_id = min(start_id + SWAP_STEP - 1, max_id)
            post_json(
                f"{worker_url}/api/sync/swap-range",
                api_key,
                {"startId": start_id, "endId": end_id},
            )
        post_json(
            f"{worker_url}/api/sync/swap-finish",
            api_key,
            {"reportAsOf": report_as_of, "sourceHash": source_hash},
        )

        logger.info("กำลังสร้าง Summary และ FTS5 Search Index...")
        post_json(f"{worker_url}/api/sync/rebuild", api_key, {"mode": "customers"})
        post_json(
            f"{worker_url}/api/sync/rebuild",
            api_key,
            {"mode": "options", "reportAsOf": report_as_of, "sourceHash": source_hash},
        )
        fts_info = post_json(f"{worker_url}/api/sync/fts-start", api_key, {})
        fts_min = int(fts_info["minId"])
        fts_max = int(fts_info["maxId"])
        if fts_info.get("cnt", 0) > 0:
            FTS_STEP = 20000
            for start_id in range(fts_min, fts_max + 1, FTS_STEP):
                end_id = min(start_id + FTS_STEP - 1, fts_max)
                post_json(
                    f"{worker_url}/api/sync/fts-range",
                    api_key,
                    {"startId": start_id, "endId": end_id},
                )
    else:
        if total_changes == 0:
            logger.info("เนื้อหาใน Sheet 'รวม ขส. ขภ.' ไม่เปลี่ยนแปลง (อัปเดตเฉพาะ Hash)")
        else:
            logger.info(
                "กำลังทำ Incremental Diff Sync: เพิ่ม/แก้ %d แถว, ลบ %d แถว",
                len(upsert_rows),
                len(delete_uids),
            )
            CHUNK = 150
            # Send deletes first if no upserts, or chunk upserts
            if not upsert_rows:
                post_json(
                    f"{worker_url}/api/sync/diff",
                    api_key,
                    {
                        "deleteUids": delete_uids,
                        "upsertRows": [],
                        "reportAsOf": report_as_of,
                        "sourceHash": source_hash,
                        "finalize": True,
                    },
                )
            else:
                for i in range(0, len(upsert_rows), CHUNK):
                    is_last = i + CHUNK >= len(upsert_rows)
                    post_json(
                        f"{worker_url}/api/sync/diff",
                        api_key,
                        {
                            "deleteUids": delete_uids if i == 0 else [],
                            "upsertRows": upsert_rows[i : i + CHUNK],
                            "reportAsOf": report_as_of,
                            "sourceHash": source_hash,
                            "finalize": is_last,
                        },
                    )

    conn.execute("DELETE FROM synced_uids")
    conn.executemany("INSERT INTO synced_uids (row_uid) VALUES (?)", [(uid,) for uid in new_uids])
    set_kv(conn, "source_hash", source_hash)
    conn.commit()
    conn.close()
    logger.info("Sync เสร็จสมบูรณ์ภายใน %.1f วินาที!", time.time() - t0)


def main() -> None:
    parser = argparse.ArgumentParser(description="Sync Excel Sheet 'รวม ขส. ขภ.' to Cloudflare D1")
    parser.add_argument("--mode", choices=["auto", "full"], default="auto")
    parser.add_argument("--force", action="store_true", help="Force sync even if SHA-256 unchanged")
    parser.add_argument("--watch", action="store_true", help="Watch file mtime continuously")
    parser.add_argument("--interval", type=int, default=15, help="Watch poll interval in seconds")
    parser.add_argument("--export-sql", help="Export chunked SQL files instead of calling Worker API")
    args = parser.parse_args()

    logger = setup_logging()
    cfg = load_config()

    if not args.watch:
        sync_once(args.mode, args.force, args.export_sql, logger)
        return

    logger.info("เริ่มโหมดเฝ้าดูไฟล์ Excel: %s (ตรวจทุก %d วินาที)", cfg["excel_path"], args.interval)
    last_mtime = 0.0
    while True:
        try:
            if os.path.exists(cfg["excel_path"]):
                mtime = os.path.getmtime(cfg["excel_path"])
                if mtime != last_mtime:
                    last_mtime = mtime
                    sync_once(args.mode, args.force, None, logger)
        except Exception as exc:
            logger.error("เกิดข้อผิดพลาดระหว่างเฝ้าดูไฟล์: %s", exc)
        time.sleep(args.interval)


if __name__ == "__main__":
    main()
