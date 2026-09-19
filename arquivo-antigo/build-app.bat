@echo off
cls

echo.
echo ╔════════════════════════════════════════════════════════════╗
echo ║  🚀 Ritmo - Aplicativo Desktop                            ║
echo ╚════════════════════════════════════════════════════════════╝
echo.

REM Verificar se Node.js está instalado
node --version >nul 2>&1
if errorlevel 1 (
    echo ❌ Node.js não encontrado!
    echo.
    echo Instale Node.js de: https://nodejs.org/
    echo.
    pause
    exit /b 1
)

echo ✅ Node.js encontrado: 
node --version

echo.
echo Opções:
echo ╔════════════════════════════════════════════════════════════╗
echo ║  1 - Testar app em desenvolvimento                         ║
echo ║  2 - Instalar dependências (npm install)                   ║
echo ║  3 - Criar instalador Windows (.exe)                       ║
echo ║  4 - Criar todos os instaladores (Windows, Mac, Linux)     ║
echo ║  5 - Sair                                                   ║
echo ╚════════════════════════════════════════════════════════════╝
echo.

set /p opcao="Escolha uma opção (1-5): "

if "%opcao%"=="1" (
    echo.
    echo 🚀 Iniciando app em desenvolvimento...
    echo.
    npm start
    goto end
)

if "%opcao%"=="2" (
    echo.
    echo 📦 Instalando dependências...
    echo.
    npm install
    echo.
    echo ✅ Dependências instaladas!
    echo.
    pause
    goto end
)

if "%opcao%"=="3" (
    echo.
    echo 📦 Criando instalador Windows (.exe)...
    echo. 
    echo Isso pode levar alguns minutos...
    echo.
    npm run build-win
    echo.
    echo ✅ Instalador criado em: dist/
    echo.
    pause
    goto end
)

if "%opcao%"=="4" (
    echo.
    echo 📦 Criando todos os instaladores...
    echo.
    echo Isso pode levar muitos minutos...
    echo.
    npm run build-all
    echo.
    echo ✅ Instaladores criados em: dist/
    echo.
    pause
    goto end
)

if "%opcao%"=="5" (
    exit /b 0
)

echo ❌ Opção inválida!
pause
goto :eof

:end
pause
