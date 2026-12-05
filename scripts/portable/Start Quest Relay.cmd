@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "WEBVIEW2_USER_DATA_FOLDER=%~dp0Data"
if not exist "%WEBVIEW2_USER_DATA_FOLDER%\." mkdir "%WEBVIEW2_USER_DATA_FOLDER%"
if not exist "%WEBVIEW2_USER_DATA_FOLDER%\." (
    echo Quest Relay needs a writable folder to save your guides.
    echo Extract the whole ZIP to a folder you can write to and try again.
    pause
    exit /b 1
)
start "" /D "%~dp0App" "%~dp0App\quest-relay.exe"
