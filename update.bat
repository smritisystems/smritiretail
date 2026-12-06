@echo off
REM =============================================================================
REM Project      : SMRITI Retail OS
REM Author       : Jawahar Ramkripal Mallah
REM Designation  : Chief Systems Architect & Creator
REM Email        : support@smritibooks.com
REM Websites     : smritibooks.com | erpnbook.com | aitdl.com
REM Version      : 3.17.0
REM Created      : 2026-09-23
REM Modified     : 2026-09-23
REM Copyright    : (c) SMRITIBooks.com. All Rights Reserved.
REM License      : Proprietary Commercial Software
REM Classification: Internal
REM =============================================================================

setlocal
cd /d "%~dp0"

echo.
echo =====================================================================
echo        SMRITI RETAIL OS - 1-CLICK SYSTEM UPDATE
echo =====================================================================
echo.
echo  This will:
echo   1. Download a clean release from the private GitHub repository
echo   2. Keep this checkout unchanged and preserve local settings/uploads
echo   3. Create a verified database backup before updating services
echo   4. Rebuild services and apply the release database bootstrap
echo   5. Verify PostgreSQL 18.x and application health
echo.

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\release_update.ps1"

if %errorlevel% neq 0 (
    echo.
    echo =====================================================================
    echo  [ERROR] Update failed with error code %errorlevel%.
    echo =====================================================================
    pause
    exit /b %errorlevel%
)

echo.
echo =====================================================================
echo  System is updated and running at http://localhost:8101
echo =====================================================================
timeout /t 5 /nobreak >nul
