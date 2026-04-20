@echo off
setlocal

set "ROOT=%~dp0"
set "APP_ROOT=%ROOT%hospital-appointment-pannel-master"
set "APP_RUN=%APP_ROOT%\run.py"
set "VENV_PY=%ROOT%.venv\Scripts\python.exe"

if not exist "%APP_RUN%" (
    echo Could not find "%APP_RUN%".
    exit /b 1
)

if not exist "%VENV_PY%" (
    echo Could not find "%VENV_PY%".
    echo Create the virtual environment first, then try again.
    exit /b 1
)

set "FLASK_DEBUG=0"
start "Hospital Appointment Panel" cmd /k "cd /d ""%APP_ROOT%"" && ""%VENV_PY%"" run.py"
timeout /t 3 >nul
start "" http://127.0.0.1:5000
