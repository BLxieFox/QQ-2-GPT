@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>&1 || (echo Please install Node.js and npm first. & pause & exit /b 1)
if not exist "node_modules\.bin\tsc.cmd" (
  call npm.cmd ci
  if errorlevel 1 goto failed
)
call npm.cmd run build
if errorlevel 1 goto failed
call npm.cmd run setup
if errorlevel 1 goto failed
call npm.cmd run local
if errorlevel 1 goto failed
exit /b 0
:failed
echo Startup failed. See README.md.
pause
exit /b 1
