@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Get the LTS version from https://nodejs.org then run this again. & pause & exit /b 1)
echo Installing packages...
call npm ci --no-fund || (echo Package installation failed. Check your internet connection. & pause & exit /b 1)
call npm run setup
pause
