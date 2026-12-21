@echo off
echo ==========================================
echo   Robo - Senha da GEAP neste PC
echo ==========================================
echo.
echo Grava a senha do portal GEAP so neste computador.
echo Ela nao vai para o GitHub.
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0configurar-geap.ps1" -Raiz "%~dp0.."
pause
