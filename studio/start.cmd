@echo off
chcp 65001 >nul
cd /d "%~dp0"

set "NODEDIR=E:\ai剪辑\ADu Director\resources\resources\motion-toolchain\win32-x64\node\bin"
if exist "%NODEDIR%\node.exe" set "PATH=%NODEDIR%;%PATH%"

echo 启动阿杜剪辑台...
node server.mjs
pause
