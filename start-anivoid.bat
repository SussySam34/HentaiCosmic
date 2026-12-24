@echo off
set "ANIME_COSMIC_PORT=8790"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-voidanime.ps1" -StartPort %ANIME_COSMIC_PORT%
if errorlevel 1 (
    echo.
    echo HentaiCosmic could not start. See the startup details above.
    pause
)
