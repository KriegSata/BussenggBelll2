@echo off
net session >nul 2>&1
if %errorlevel% neq 0 (
    powershell -Command "Start-Process '%~f0' -Verb RunAs"
    exit /b
)

net start postgresql-x64-18
cd /d F:\Projects\BussenggBelll2
set DATABASE_URL=postgresql://postgres:newpass123@localhost:5432/tongsbuffet

if not exist node_modules call npm install

call npm start
pause