@echo off
setlocal enabledelayedexpansion
title Bitacora de Olla - servidor para el celular
cd /d "%~dp0"
echo.
echo  Bitacora de Olla: servidor para probar en el celular
echo  En el celular (misma red WiFi) abre:
set lista=
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4"') do (
  set ip=%%a
  set ip=!ip: =!
  echo     http://!ip!:3002
  set lista=!lista! http://!ip!:3002
)
> direccion-celular.txt echo !lista!
echo.
echo  Para apagarlo: cierra esta ventana.
echo.
call npm.cmd run dev
pause
