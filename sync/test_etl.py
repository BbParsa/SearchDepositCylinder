import os
import unittest

from etl import clean_float, clean_str, extract_sheet_rows, parse_excel_date

COPY_XLSX = (
    r"C:\Users\611515\.gemini\antigravity\brain\e0eb80e7-126d-41ba-8d48-bbcf2dacf7fc"
    r"\scratch\copy_test.xlsx"
)


class TestEtlHelpers(unittest.TestCase):
    def test_clean_str_strips_float_dot_zero(self) -> None:
        self.assertEqual(clean_str(8501010015.0), "8501010015")
        self.assertEqual(clean_str("0087H0620046"), "0087H0620046")
        self.assertIsNone(clean_str("#DIV/0!"))
        self.assertIsNone(clean_str("   "))

    def test_clean_float_handles_excel_errors(self) -> None:
        self.assertIsNone(clean_float("#DIV/0!", None))
        self.assertEqual(clean_float("#DIV/0!", 0.0), 0.0)
        self.assertEqual(clean_float("-1,405.50"), -1405.5)

    def test_parse_excel_date(self) -> None:
        self.assertEqual(parse_excel_date("04.01.2022"), ("04.01.2022", "2022-01-04"))
        self.assertEqual(parse_excel_date(None), (None, None))

    @unittest.skipUnless(os.path.exists(COPY_XLSX), "Scratch workbook copy not present")
    def test_extract_full_sheet_integrity(self) -> None:
        res = extract_sheet_rows(COPY_XLSX)
        self.assertEqual(res["total_rows"], 182297)
        self.assertEqual(res["report_as_of"], "30.11.2026")
        self.assertEqual(res["opening_count"], 59)
        # Ensure all row_uids are strictly unique
        uids = {r["row_uid"] for r in res["rows"]}
        self.assertEqual(len(uids), res["total_rows"])
        # Ensure no '#DIV/0!' leaked into deposit_unit_value
        for r in res["rows"]:
            if r["deposit_unit_value"] is not None:
                self.assertIsInstance(r["deposit_unit_value"], float)


if __name__ == "__main__":
    unittest.main()
