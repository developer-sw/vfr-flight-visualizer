@echo off
setlocal
cd /d "%~dp0"
where npm.cmd >nul 2>&1
if errorlevel 1 goto :nodeNeeded
node -e "const [major,minor]=process.versions.node.split('.').map(Number);process.exit(major>22||(major===22&&minor>=12)?0:1)"
if errorlevel 1 goto :nodeNeeded
if not exist node_modules\.bin\vite.cmd (
  call npm.cmd ci
  if errorlevel 1 goto :failed
)
if not exist .env.local (
  copy /-Y .env.example .env.local >nul
  if errorlevel 1 goto :failed
  echo Set VITE_CESIUM_ION_TOKEN in .env.local, save it, and run this file again.
  start "" notepad.exe ".env.local"
  pause
  exit /b 0
)
call npm.cmd run build
if errorlevel 1 goto :failed
echo Editor: http://localhost:4173/?mode=editor
echo Stop the server with Ctrl+C.
call npm.cmd run preview -- --open "/?mode=editor"
if errorlevel 1 goto :failed
exit /b 0

:nodeNeeded
echo Install Node.js 22.12 or later with npm and run this file again.
:failed
pause
exit /b 1
