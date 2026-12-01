@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo Lancez Fitness une premiere fois pour preparer le logiciel.
  pause
  exit /b 1
)
".venv\Scripts\python.exe" -m backend.backups
if errorlevel 1 pause
