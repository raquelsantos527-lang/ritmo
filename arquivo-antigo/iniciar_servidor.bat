@echo off
echo.
echo ╔════════════════════════════════════════════════════════════╗
echo ║  🚀 Iniciando Servidor Local - Ritmo                      ║
echo ╚════════════════════════════════════════════════════════════╝
echo.

cd /d "%~dp0"

echo ✓ Verificando Python...
python --version >nul 2>&1

if errorlevel 1 (
    echo ✗ Python não encontrado!
    echo.
    echo Instale Python de: https://www.python.org/downloads/
    pause
    exit /b 1
)

echo ✓ Python encontrado!
echo.
echo 🔗 Iniciando servidor na porta 8000...
echo.
echo ╔════════════════════════════════════════════════════════════╗
echo ║  Abra no navegador:                                        ║
echo ║  👉 http://localhost:8000                                  ║
echo ║                                                             ║
echo ║  Para AUTORIZAR no Firebase:                              ║
echo ║  1. Vá em: https://console.firebase.google.com/            ║
echo ║  2. Projeto: ritmo-fb9fe                                   ║
echo ║  3. Autenticação → Provedores → Google                    ║
echo ║  4. Autoridades JavaScript → Adicione:                     ║
echo ║     http://localhost:8000                                  ║
echo ║                                                             ║
echo ║  Pressione CTRL+C para parar o servidor                   ║
echo ╚════════════════════════════════════════════════════════════╝
echo.

python -m http.server 8000

pause
