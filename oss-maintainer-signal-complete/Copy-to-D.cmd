@echo off
setlocal
cd /d "%~dp0" || exit /b 1
echo Copying the project to D:\PROJECT\oss-maintainer-signal-complete
node scripts\copy-to-d.mjs
set "copyStatus=%ERRORLEVEL%"
pause
exit /b %copyStatus%
