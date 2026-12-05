@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not found. Install Node.js 20+ from https://nodejs.org/zh-cn
  pause
  exit /b 1
)
node -e "process.exit(Number(process.versions.node.split('.')[0])>=20?0:1)"
if errorlevel 1 (
  echo Node.js 20+ required. Download: https://nodejs.org/zh-cn
  pause
  exit /b 1
)
node "%~dp0scripts\start-windows.cjs"
if errorlevel 1 pause
endlocal