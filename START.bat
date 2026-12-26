@echo off
chcp 65001 >nul
title Uralsk Snake
cd /d "%~dp0"
if not exist "windows\node.exe" goto unpack
if not exist "server\server.js" goto unpack
"windows\node.exe" "server\server.js"
pause
exit /b
:unpack
echo Snachala raspakuy ves arhiv: pravaya knopka po ZIP, "Izvlech vse". Potom otkroy START.bat v novoy papke.
pause
