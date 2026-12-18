import datetime
import os
import tempfile
import unittest

import openpyxl
from openpyxl.worksheet.table import Table, TableStyleInfo

from letter_generator.core import (
    format_month_folder,
    format_thai_month,
    load_workbook_data,
    parse_year_month,
    resolve_target_dir,
    sanitize_filename_part,
    to_number,
)


class TestCoreHelpers(unittest.TestCase):
    def test_to_number(self):
        self.assertEqual(to_number(None), 0)
        self.assertEqual(to_number(""), 0)
        self.assertEqual(to_number(42), 42)
        self.assertEqual(to_number(42.0), 42)
        self.assertEqual(to_number("1,250"), 1250)
        self.assertEqual(to_number("bad"), 0)

    def test_parse_year_month_and_thai_format(self):
        self.assertEqual(parse_year_month(datetime.datetime(2026, 12, 1)), (2026, 12))
        self.assertEqual(parse_year_month("2026-11-16"), (2026, 11))
        self.assertEqual(format_thai_month((2026, 12)), "ธันวาคม 2569")
        self.assertEqual(format_month_folder((2026, 12)), "ธันวาคม2569")

    def test_sanitize_filename_part(self):
        self.assertEqual(sanitize_filename_part("บจ. ก/ข:ค* "), "บจ. ก_ข_ค_")


class TestWorkbookLoading(unittest.TestCase):
    def test_load_workbook_data_maps_cylinders_and_managers(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            tpl_path = os.path.join(tmpdir, "template.xlsx")
            src_path = os.path.join(tmpdir, "source.xlsx")

            # Build minimal template
            wb_tpl = openpyxl.Workbook()
            ws_tpl = wb_tpl.active
            ws_tpl.title = "หนังสือแจ้ง"
            ws_tpl["T7"] = datetime.datetime(2026, 12, 1)
            wb_tpl.save(tpl_path)

            # Build minimal source workbook with DropDown(AM) & ประชุมจัดสรรถัง(AlloTable)
            wb_src = openpyxl.Workbook()
            ws_dd = wb_src.active
            ws_dd.title = "DropDown"
            ws_dd["C30"] = "เขตการขาย"
            ws_dd["D30"] = "ผู้จัดการเขตการขาย"
            ws_dd["C31"] = "ขส.4"
            ws_dd["D31"] = "นายมนัส ก้องเสียงสังข์"
            ws_dd["C32"] = "ใต้ 1"
            ws_dd["D32"] = "นายบรรพต กฤตยานวัช"
            am_tbl = Table(displayName="AM", ref="C30:D32")
            am_tbl.tableStyleInfo = TableStyleInfo(name="TableStyleMedium2")
            ws_dd.add_table(am_tbl)

            ws_allo = wb_src.create_sheet("ประชุมจัดสรรถัง")
            headers = [
                "ลำดับ", "รอบจัดสรร", "ส่วนขาย", "เขตขาย", "ลำดับคืนถัง", "Ship-to",
                "ชื่อผู้แทนจำหน่าย", "4kg.", "7kg.", "15kg.", "15 kgFL.", "48kg.", "48kg.L/W",
                "Total", "คลัง/โรงซ่อมที่คืน", "คลัง/โรงซ่อมรับถังใหม่",
                "4kg.Allo", "7kg.Allo", "15kg.Allo", "15 kgFL.Allo", "48kg.Allo", "48kg.L/Wallo",
            ]
            ws_allo.append(headers)
            ws_allo.append([
                1, datetime.datetime(2026, 11, 1), "ขส.", "ขส.4", "001", 10000001,
                "บจ. พฤศจิกา", 10, None, 5, None, None, None,
                15, "รซ.อย.", "รซ.อย.",
                10, None, 5, None, None, None,
            ])
            ws_allo.append([
                2, datetime.datetime(2026, 12, 1), "ขภ.", "ใต้ 1", "013", 30009330,
                "หจก. ชูติวัฒน์", 5, 6, 95, None, 100, 4,
                210, "รซ.สข.", "รซ.สข.",
                5, None, 95, None, None, 4,
            ])
            allo_tbl = Table(displayName="AlloTable", ref="A1:V3")
            allo_tbl.tableStyleInfo = TableStyleInfo(name="TableStyleMedium2")
            ws_allo.add_table(allo_tbl)
            wb_src.save(src_path)

            loaded = load_workbook_data(src_path, tpl_path)
            self.assertEqual(loaded.template_ym, (2026, 12))
            self.assertEqual(len(loaded.records), 2)
            self.assertEqual(loaded.missing_managers, [])

            dec_rec = loaded.records[1]
            self.assertEqual(dec_rec.dealer, "หจก. ชูติวัฒน์")
            self.assertEqual(dec_rec.returned, (5, 6, 95, 0, 100, 4, 0))
            self.assertEqual(dec_rec.allocated, (5, 0, 95, 0, 0, 4, 0))
            self.assertEqual(dec_rec.returned_total, 210)
            self.assertEqual(dec_rec.allocated_total, 104)
            self.assertEqual(dec_rec.remaining, (0, 6, 0, 0, 100, 0, 0))
            self.assertEqual(dec_rec.manager, "นายบรรพต กฤตยานวัช")
            self.assertEqual(
                dec_rec.base_filename,
                "หนังสือแจ้งผู้แทนมัดจำถังใหม่ทดแทนถังทำลาย_013_หจก. ชูติวัฒน์_ใต้ 1",
            )
            self.assertEqual(
                resolve_target_dir(r"C:\Out", dec_rec, True),
                os.path.join(r"C:\Out", "ธันวาคม2569"),
            )


if __name__ == "__main__":
    unittest.main()
