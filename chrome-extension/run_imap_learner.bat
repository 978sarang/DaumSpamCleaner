@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion
cd /d "%~dp0"
set "PY="

rem 1) 지난번에 직접 알려준 경로
if exist "python_path.txt" (
  set /p PY=<"python_path.txt"
  if not exist "!PY!" set "PY="
)
rem 2) py 실행기 / PATH의 python (Windows의 빈 python 껍데기는 제외)
if not defined PY (
  py -3 -c "import sys" >nul 2>nul && for /f "delims=" %%P in ('py -3 -c "import sys;print(sys.executable)"') do set "PY=%%P"
)
if not defined PY (
  python -c "import sys" >nul 2>nul && for /f "delims=" %%P in ('python -c "import sys;print(sys.executable)"') do set "PY=%%P"
)
rem 3) 레지스트리에 등록된 Python
if not defined PY (
  for %%K in (HKCU HKLM) do if not defined PY (
    for /f "tokens=2,*" %%A in ('reg query "%%K\Software\Python\PythonCore" /s /v ExecutablePath 2^>nul ^| findstr /i "ExecutablePath"') do if not defined PY if exist "%%B" set "PY=%%B"
  )
)
rem 4) 흔한 설치 위치
if not defined PY (
  for %%R in ("%LOCALAPPDATA%\Programs\Python" "%ProgramFiles%" "%ProgramFiles(x86)%" "C:" "%USERPROFILE%") do (
    for /d %%D in ("%%~R\Python3*") do if not defined PY if exist "%%D\python.exe" set "PY=%%D\python.exe"
  )
)
if not defined PY (
  for %%D in ("%USERPROFILE%\anaconda3" "%USERPROFILE%\miniconda3" "%ProgramData%\anaconda3" "%ProgramData%\miniconda3" "%LOCALAPPDATA%\anaconda3" "%LOCALAPPDATA%\miniconda3") do if not defined PY if exist "%%~D\python.exe" set "PY=%%~D\python.exe"
)
rem 5) 그래도 없으면 직접 물어보고 기억
if not defined PY (
  echo.
  echo  Python 위치를 자동으로 찾지 못했습니다.
  echo  python.exe 파일을 이 창으로 끌어다 놓거나, 전체 경로를 붙여넣고 Enter를 누르세요.
  echo  예^) C:\Users\me\AppData\Local\Programs\Python\Python312\python.exe
  set /p PY=python.exe 경로: 
  set "PY=!PY:"=!"
)
if not exist "!PY!" (
  echo.
  echo  python.exe를 찾을 수 없습니다: !PY!
  pause
  exit /b 1
)
"!PY!" -c "import sys; assert sys.version_info>=(3,9), sys.version" >nul 2>nul
if errorlevel 1 (
  echo.
  echo  이 Python은 버전이 너무 낮거나 실행되지 않습니다 ^(3.9 이상 필요^): !PY!
  pause
  exit /b 1
)
>"python_path.txt" echo !PY!
echo  Python: !PY!
"!PY!" -X utf8 imap_body_learner.py
pause
