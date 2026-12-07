@echo off
chcp 65001 >nul
cd /d "%~dp0\.."
echo ============================================================
echo   Watch Mode: ตรวจจับการแก้ไขไฟล์ Excel อัตโนมัติ (กด Ctrl+C เพื่อหยุด)
echo ============================================================
python sync\sync_excel.py --watch --interval 15
pause
