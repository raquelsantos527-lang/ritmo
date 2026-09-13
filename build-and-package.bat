@echo off
setlocal enabledelayedexpansion

REM Definir PATH para incluir Node.js
set PATH=C:\Program Files\nodejs;%PATH%

cd /d "C:\Users\raque\Documents\Codex\2026-08-28\eu-gostar\outputs\ritmo"

echo === LIMPANDO INSTALACOES ANTERIORES ===
rmdir /s /q node_modules >nul 2>&1
del package-lock.json >nul 2>&1

echo === INSTALANDO DEPENDENCIAS ===
npm install

if errorlevel 1 (
    echo Erro na instalacao!
    pause
    exit /b 1
)

echo.
echo === COMPILANDO INSTALADOR ===
npm run build-win

if errorlevel 1 (
    echo Erro na compilacao!
    pause
    exit /b 1
)

echo.
echo === SUCESSO! ===
echo Arquivo criado em: dist\Ritmo Setup 1.0.0.exe
echo.
pause

explorer.exe "C:\Users\raque\Documents\Codex\2026-08-28\eu-gostar\outputs\ritmo\dist\"
