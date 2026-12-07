@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not found. Install Node.js 22+ from https://nodejs.org/zh-cn
  pause
  exit /b 1
)
node -e "process.exit(Number(process.versions.node.split('.')[0])>=22?0:1)"
if errorlevel 1 (
  echo Node.js 22+ required. Download: https://nodejs.org/zh-cn
  node -e "console.log('    当前版本 '+process.version+'：数据库原生模块按 N-API 10 构建，Node 20 只有 9，调用即崩溃')"
  pause
  exit /b 1
)
node "%~dp0scripts\start-windows.cjs"
rem 原生崩溃的退出码是负数（0xC0000005 -> -1073741819），if errorlevel 1 判 >=1 会漏掉，故按字符串比较。
set "RC=%errorlevel%"
if not "%RC%"=="0" pause
endlocal