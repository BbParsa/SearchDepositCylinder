@echo off
chcp 65001 >nul
set PYTHONUTF8=1
cd /d "%~dp0\.."
echo ============================================================
echo   Sync Excel (Combined Sheet) to Cloudflare D1
echo ============================================================
python sync\sync_excel.py %*
echo.
if %errorlevel% neq 0 (
  echo [ERROR] Sync failed. Check the message above or sync\logs\sync.log
) else (
  echo [OK] Sync finished!
)
pause
