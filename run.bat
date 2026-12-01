@echo off
title HUIT AI Command Center Server
cd /d "D:\Ecommerce_Project"

echo ===================================================
echo   STARTING AI CUSTOMER STRATEGY...
echo ===================================================

:: Giai phong cong 8000 neu con tien trinh cu bi ket
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :8000 ^| findstr LISTENING') do (
    taskkill /F /PID %%a >nul 2>&1
)

:: Kich hoat moi truong ao Python
call venv\Scripts\activate

:: Mo trinh duyet sau khi server khoi dong
start "" http://127.0.0.1:8000

:: Chay server FastAPI
uvicorn app:app --host 127.0.0.1 --port 8000 --reload

pause