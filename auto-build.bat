@echo off
cls

echo.
echo ╔════════════════════════════════════════════════════════════╗
echo ║  🚀 RITMO - Build Automático Iniciado!                   ║
echo ╚════════════════════════════════════════════════════════════╝
echo.
echo Aguardando Node.js estar disponível...
echo.

:wait_nodejs
timeout /t 5 /nobreak >nul
node --version >nul 2>&1

if errorlevel 1 (
    echo ... ainda aguardando Node.js ...
    goto wait_nodejs
)

cls
echo.
echo ✅ Node.js detectado!
echo.
node --version
npm --version
echo.

REM Agora instalar dependências
echo ╔════════════════════════════════════════════════════════════╗
echo ║  📦 Instalando dependências (npm install)                 ║
echo ║  Isso pode levar 5-10 minutos...                          ║
echo ╚════════════════════════════════════════════════════════════╝
echo.

cd /d "%~dp0"

REM Instalar
npm install

if errorlevel 1 (
    echo.
    echo ❌ Erro ao instalar dependências!
    pause
    exit /b 1
)

cls
echo.
echo ╔════════════════════════════════════════════════════════════╗
echo ║  ✅ Tudo pronto!                                          ║
echo ╚════════════════════════════════════════════════════════════╝
echo.
echo Próximos passos:
echo.
echo 1️⃣  Testar o app:
echo   npm start
echo.
echo 2️⃣  Criar instalador:
echo   npm run build-win
echo.
echo 📁 O instalador .exe estará em: dist/
echo.
echo Pressione uma tecla para testar agora...
pause

npm start
