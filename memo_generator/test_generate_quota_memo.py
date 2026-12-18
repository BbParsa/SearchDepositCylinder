import datetime
import os
import tempfile
import unittest

import openpyxl
from openpyxl.worksheet.table import Table, TableStyleInfo

from memo_generator.generate_quota_memo import (
    build_output_filename,
    build_quota_remaining_formula,
    build_remaining_formula,
    build_summary_formula,
    date_to_excel_serial,
    format_thai_abbr_month_year,
    load_memo_data,
    normalize_code,
    to_optional_number,
)


class TestMemoHelpers(unittest.TestCase):
    def test_date_to_excel_serial(self):
        self.assertEqual(date_to_excel_serial(datetime.date(2026, 11, 2)), 46328)
        self.assertEqual(date_to_excel_serial(datetime.date(2026, 12, 3)), 46359)
    def test_format_and_filename(self):
        self.assertEqual(format_thai_abbr_month_year((2026, 12)), "ธ.ค.69")
        self.assertEqual(format_thai_abbr_month_year((2026, 1)), "ม.ค.69")
        self.assertEqual(
            build_output_filename((2026, 12)),
            "แบบฟอร์มขออนุมัติโควต้ามัดจำถังใหม่ทดแทนถังทำลาย_ธ.ค.69.xlsx",
        )

    def test_normalize_and_optional_number(self):
        self.assertEqual(normalize_code(10004087), "10004087")
        self.assertEqual(normalize_code(10004087.0), "10004087")
        self.assertEqual(normalize_code(" 007 "), "007")
        self.assertIsNone(to_optional_number(None))
        self.assertIsNone(to_optional_number("  "))
        self.assertEqual(to_optional_number(0), 0)
        self.assertEqual(to_optional_number("1,250"), 1250)

    def test_formulas(self):
        self.assertEqual(
            build_remaining_formula("P", 16, 17),
            '=IF(P16-P17=0,"",P16-P17)',
        )
        self.assertEqual(build_quota_remaining_formula(150, 17), "=$X$14-W17")
        self.assertEqual(build_quota_remaining_formula(104, 32), "=104-W32")
        self.assertEqual(build_quota_remaining_formula(40, 35), "=40-W35")
        self.assertEqual(
            build_summary_formula("จำนวนถังทำลายที่คืน (ถัง)", "P", 60),
            '=SUMIF($N$16:$O$60,"จำนวนถังทำลายที่คืน (ถัง)",P16:P60)',
        )
        self.assertEqual(
            build_summary_formula("จำนวนถังทำลายที่คืน (ถัง)", "W", 60),
            '=SUMIF($N$16:$O$60,"จำนวนถังทำลายที่คืน (ถัง)",$W$16:$W$60)',
        )


class TestLoadMemoData(unittest.TestCase):
    def test_filter_by_x7_max_receipt_date_sort_and_quota_base(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            tpl_path = os.path.join(tmpdir, "template.xlsx")
            src_path = os.path.join(tmpdir, "source.xlsx")

            wb_tpl = openpyxl.Workbook()
            ws_tpl = wb_tpl.active
            ws_tpl.title = "ขออนุมัติภายในสุริยการ"
            ws_tpl["X7"] = datetime.datetime(2026, 12, 1)
            wb_tpl.save(tpl_path)

            wb_src = openpyxl.Workbook()
            ws_dc = wb_src.active
            ws_dc.title = "ListRecord"
            ws_dc.append(["เลขลำดับคืนถังทำลาย", "Ship-To", "วันที่จบProcess"])
            # Dealer 009 has an older Oct date and a newer Nov date -> should pick MAX (Nov 27)
            ws_dc.append(["009", 10004194, datetime.datetime(2026, 10, 20)])
            ws_dc.append(["009", 10004194, datetime.datetime(2026, 11, 27)])
            # Dealer 027 has multiple Nov dates and None -> should pick MAX non-empty (Nov 27)
            ws_dc.append(["027", 10004311, datetime.datetime(2026, 11, 3)])
            ws_dc.append(["027", 10004311, datetime.datetime(2026, 11, 27)])
            ws_dc.append(["027", 10004311, None])
            # Dealer 034 has earlier Nov 3 date -> should sort before Nov 27
            ws_dc.append(["034", 10002498, datetime.datetime(2026, 11, 3)])
            dc_tbl = Table(displayName="DamagedCylinder_Table", ref="A1:C7")
            dc_tbl.tableStyleInfo = TableStyleInfo(name="TableStyleMedium2")
            ws_dc.add_table(dc_tbl)

            ws_allo = wb_src.create_sheet("ประชุมจัดสรรถัง")
            ws_allo.append([
                "ลำดับ", "รอบจัดสรร", "ลำดับคืนถัง", "Ship-to", "ชื่อผู้แทนจำหน่าย",
                "4kg.", "7kg.", "15kg.", "15 kgFL.", "48kg.", "48kg.L/W",
                "4kg.Allo", "7kg.Allo", "15kg.Allo", "15 kgFL.Allo", "48kg.Allo", "48kg.L/Wallo",
                "Quota คงเหลือ",
            ])
            # Nov 2026 row (should be filtered out)
            ws_allo.append([
                1, datetime.datetime(2026, 11, 1), "009", 10004194, "บจ. ป.มายะการ",
                34, 12, None, None, 12, None,
                34, None, None, None, 12, None,
                104,
            ])
            # Dec 2026 row 1: 009 (date Nov 27, quota remaining 62 -> quota_base = 104)
            ws_allo.append([
                2, datetime.datetime(2026, 12, 1), "009", 10004194, "บจ. ป.มายะการ",
                None, None, 42, None, None, None,
                None, None, 42, None, None, None,
                62,
            ])
            # Dec 2026 row 2: 034 (date Nov 3, quota remaining 78 -> quota_base = 150)
            ws_allo.append([
                3, datetime.datetime(2026, 12, 1), "034", 10002498, "บจ.ลพบุรีแก๊ส",
                42, 24, 30, None, None, None,
                42, None, 30, None, None, None,
                78,
            ])
            # Dec 2026 row 3: 027 (date Nov 27, quota remaining 0 with allo 40 -> quota_base = 40)
            ws_allo.append([
                4, datetime.datetime(2026, 12, 1), "027", 10004311, "บจ.แก๊ส สมบูรณ์สตูล",
                87, 28, 160, None, 230, None,
                None, None, 40, None, None, None,
                0,
            ])
            allo_tbl = Table(displayName="AlloTable", ref="A1:R5")
            allo_tbl.tableStyleInfo = TableStyleInfo(name="TableStyleMedium2")
            ws_allo.add_table(allo_tbl)

            wb_src.save(src_path)

            ym, records = load_memo_data(src_path, tpl_path)
            self.assertEqual(ym, (2026, 12))
            self.assertEqual([r.seq for r in records], ["034", "009", "027"])
            self.assertEqual(records[0].receipt_date, datetime.date(2026, 11, 3))
            self.assertEqual(records[0].dealer_display, "บจ.ลพบุรีแก๊ส (10002498)")
            self.assertEqual(records[0].quota_base, 150)
            self.assertEqual(records[1].receipt_date, datetime.date(2026, 11, 27))
            self.assertEqual(records[1].quota_base, 104)
            self.assertEqual(records[2].receipt_date, datetime.date(2026, 11, 27))
            self.assertEqual(records[2].quota_base, 40)


if __name__ == "__main__":
    unittest.main()
