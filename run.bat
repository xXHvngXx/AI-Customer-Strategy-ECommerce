@echo off
title HUIT AI Command Center Server
cd /d "%~dp0"

echo ===================================================
echo   STARTING AI CUSTOMER STRATEGY...
echo ===================================================

:: Giai phong cong 8000 neu con tien trinh cu bi ket
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :8000 ^| findstr LISTENING') do (
    taskkill /F /PID %%a >nul 2>&1
)

:: Kich hoat moi truong ao Python (CMD khong bi chan ExecutionPolicy nhu PowerShell)
call venv\Scripts\activate.bat

:: Cho 2 giay cho server san sang roi tu dong mo trinh duyet
start "" /b cmd /c "timeout /t 2 /nobreak >nul && start http://127.0.0.1:8000"

:: Chay server FastAPI voi che do tu dong nap lai khi sua code
uvicorn app:app --host 127.0.0.1 --port 8000 --reload

pause