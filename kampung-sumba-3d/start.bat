@echo off
title Kampung Adat Sumba 3D
cd /d "%~dp0"

if not exist node_modules (
  echo Menginstall dependency...
  call npm install
)

echo.
echo  Kampung Adat Sumba 3D
echo  Buka http://127.0.0.1:5188 di browser
echo  Tekan Ctrl+C untuk berhenti.
echo.

start "" cmd /c "timeout /t 3 >nul & start http://127.0.0.1:5188"
call npm run dev
pause
