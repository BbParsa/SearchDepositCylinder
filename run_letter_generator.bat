@echo off
cd /d "%~dp0"
where pythonw >nul 2>nul
if %errorlevel%==0 (
    start "" pythonw "%~dp0letter_generator\app.py"
) else (
    python "%~dp0letter_generator\app.py"
    if errorlevel 1 pause
)
