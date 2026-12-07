@echo off
chcp 65001 >nul
cd /d "%~dp0\.."
echo ============================================================
echo   Sync ข้อมูลรายงานเงินมัดจำถังก๊าซ (รวม ขส. ขภ.) ขึ้น Cloudflare
echo ============================================================
python sync\sync_excel.py %*
echo.
if %errorlevel% neq 0 (
  echo [ERROR] การ Sync มีปัญหา กรุณาตรวจสอบข้อความด้านบน หรือ sync\logs\sync.log
) else (
  echo [OK] เสร็จสมบูรณ์!
)
pause
