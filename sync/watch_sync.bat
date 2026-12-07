@echo off
chcp 65001 >nul
set PYTHONUTF8=1
cd /d "%~dp0\.."
echo ============================================================
echo   Watch Mode: Auto-sync on Excel save (Ctrl+C to stop)
echo ============================================================
python sync\sync_excel.py --watch --interval 15
pause
