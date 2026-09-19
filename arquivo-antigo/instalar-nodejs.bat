@echo off
cls

echo.
echo ╔════════════════════════════════════════════════════════════╗
echo ║  📥 Instalador de Node.js                                 ║
echo ╚════════════════════════════════════════════════════════════╝
echo.
echo Este script vai:
echo 1. Baixar Node.js v20.11.0
echo 2. Instalar automaticamente
echo 3. Configurar para Ritmo
echo.
echo Pressione qualquer tecla para continuar...
pause

REM URL do instalador Node.js 64-bit
set NodeURL=https://nodejs.org/dist/v20.11.0/node-v20.11.0-x64.msi
set InstallerPath=%TEMP%\node-installer.msi

echo.
echo 📥 Baixando Node.js...
echo.

REM Usar PowerShell para download (mais confiável)
powershell -Command "^
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; ^
  try { ^
    Write-Host 'Baixando...' -ForegroundColor Cyan; ^
    Invoke-WebRequest -Uri '%NodeURL%' -OutFile '%InstallerPath%' -UseBasicParsing; ^
    Write-Host 'Download OK!' -ForegroundColor Green ^
  } catch { ^
    Write-Host 'Erro ao baixar!' -ForegroundColor Red; ^
    exit 1 ^
  } ^
"

if %ERRORLEVEL% NEQ 0 (
    echo.
    echo ❌ Erro ao baixar Node.js
    echo.
    echo Download manual em: https://nodejs.org/
    echo.
    pause
    exit /b 1
)

echo.
echo ⚙️  Instalando Node.js...
echo.

REM Instalar Node.js silenciosamente
msiexec.exe /i "%InstallerPath%" /quiet /norestart

echo.
echo ✅ Node.js instalado!
echo.
echo 📝 Próximos passos:
echo 1. Feche todas as janelas do PowerShell/CMD
echo 2. Abra uma NOVA janela do PowerShell
echo 3. Execute: build-app.bat
echo.
pause
