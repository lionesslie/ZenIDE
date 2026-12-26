@echo off
setlocal EnableExtensions DisableDelayedExpansion
title ZenIDE - Windows Setup Build

set "PROJECT_ROOT=%~dp0"
set "OUTPUT_DIR=%PROJECT_ROOT%Build"
set "CARGO_TARGET_DIR=%PROJECT_ROOT%src-tauri\target"
set "CARGO_BUILD_TARGET="
set "BUNDLE_DIR=%CARGO_TARGET_DIR%\release\bundle\nsis"
pushd "%PROJECT_ROOT%" || exit /b 1

if not exist "%OUTPUT_DIR%\" mkdir "%OUTPUT_DIR%"
if errorlevel 1 goto failed

where node.exe >nul 2>nul
if errorlevel 1 goto missing_node
where npm.cmd >nul 2>nul
if errorlevel 1 goto missing_node
where cargo.exe >nul 2>nul
if errorlevel 1 goto missing_rust
where rustc.exe >nul 2>nul
if errorlevel 1 goto missing_rust

echo [1/5] Checking project dependencies...
set "INSTALL_DEPS=0"
call npm.cmd ls --depth=0 >nul 2>nul
if errorlevel 1 set "INSTALL_DEPS=1"
node.exe node_modules\@tauri-apps\cli\tauri.js --version >nul 2>nul
if errorlevel 1 set "INSTALL_DEPS=1"
if "%INSTALL_DEPS%"=="1" (
    call npm.cmd ci --no-audit --no-fund
    if errorlevel 1 goto failed
)

rem Local packages may be unsigned. Release signing keys always remain external.
if defined ZENIDE_SIGNING_KEY if not defined TAURI_SIGNING_PRIVATE_KEY set "TAURI_SIGNING_PRIVATE_KEY=%ZENIDE_SIGNING_KEY%"
set "UPDATER_CONFIG=%OUTPUT_DIR%\updater-build.json"
node.exe -e "const fs=require('fs');const signed=!!process.env.TAURI_SIGNING_PRIVATE_KEY;const key=fs.readFileSync('src-tauri/updater.pub','utf8').trim();if(signed&&!key)throw Error('Updater public key is missing');fs.writeFileSync(process.env.UPDATER_CONFIG,JSON.stringify({bundle:{createUpdaterArtifacts:signed},plugins:{updater:{pubkey:key}}}));"
if errorlevel 1 goto failed

echo [2/5] Checking TypeScript...
call npm.cmd run typecheck
if errorlevel 1 goto failed

echo [3/5] Building the release application...
call npm.cmd run tauri -- build --no-bundle --config "%UPDATER_CONFIG%"
if errorlevel 1 goto failed

echo [4/5] Saving the release executable in Build...
copy /y "%CARGO_TARGET_DIR%\release\zenide.exe" "%OUTPUT_DIR%\ZenIDE.exe" >nul
if errorlevel 1 goto failed

echo [5/5] Packaging the NSIS setup...
call npm.cmd run tauri -- bundle --bundles nsis --config "%UPDATER_CONFIG%"
if errorlevel 1 goto failed

set "INSTALLER="
for /f "delims=" %%F in ('dir /b /a-d /o-d "%BUNDLE_DIR%\*.exe" 2^>nul') do if not defined INSTALLER set "INSTALLER=%%F"
if not defined INSTALLER (
    echo ERROR: Tauri did not produce an NSIS setup in "%BUNDLE_DIR%".
    goto failed
)
copy /y "%BUNDLE_DIR%\%INSTALLER%" "%OUTPUT_DIR%\%INSTALLER%" >nul
if errorlevel 1 goto failed
if defined TAURI_SIGNING_PRIVATE_KEY (
    copy /y "%BUNDLE_DIR%\%INSTALLER%.sig" "%OUTPUT_DIR%\%INSTALLER%.sig" >nul
    if errorlevel 1 goto failed
    if not defined ZENIDE_RELEASE_TAG set "ZENIDE_RELEASE_TAG=auto"
    if not defined ZENIDE_UPDATE_CHANNEL set "ZENIDE_UPDATE_CHANNEL=stable"
    call :manifest
    if errorlevel 1 goto failed
)
echo.
echo Setup ready: "%OUTPUT_DIR%\%INSTALLER%"
echo Application ready: "%OUTPUT_DIR%\ZenIDE.exe"
popd
exit /b 0

:manifest
"%CARGO_TARGET_DIR%\release\zenide.exe" --write-update-manifest "%OUTPUT_DIR%\%INSTALLER%" "%ZENIDE_RELEASE_TAG%" "%ZENIDE_UPDATE_CHANNEL%"
exit /b %errorlevel%

:missing_node
echo ERROR: Install Node.js LTS with npm, then run Build.bat again.
goto failed

:missing_rust
echo ERROR: Install Rust with the MSVC toolchain and Visual Studio C++ Build Tools.
goto failed

:failed
echo.
echo ZenIDE setup build failed. Check the error above. Existing packages in Build are retained.
popd
exit /b 1
