@echo off
title AI Customer Strategy Server
cd /d "%~dp0"

echo ===================================================
echo   KHOI DONG HE THONG PHAN KHUC KHACH HANG (XGBOOST)
echo ===================================================

if not exist "venv\Scripts\activate.bat" (
    echo [1/3] Khoi tao moi truong ao Python lan dau...
    python -m venv venv
)

call venv\Scripts\activate.bat

python -c "import fastapi, uvicorn, xgboost" >nul 2>&1
if errorlevel 1 (
    echo [2/3] Dang cai dat cac thu vien can thiet...
    pip install -r requirements.txt
)

for /f "tokens=5" %%a in ('netstat -aon ^| findstr :8000 ^| findstr LISTENING') do (
    taskkill /F /PID %%a >nul 2>&1
)

echo [3/3] Dang mo trinh duyet tai http://127.0.0.1:8000 ...
start "" /b cmd /c "timeout /t 2 /nobreak >nul && start http://127.0.0.1:8000"

python -m uvicorn app:app --host 127.0.0.1 --port 8000 --reload
pause