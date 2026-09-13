#!/bin/bash

# Script para instalar dependências e preparar build
# Funciona em Windows PowerShell, macOS e Linux

echo "=================================="
echo "  🚀 Ritmo - Setup do Aplicativo"
echo "=================================="
echo ""

# Verificar se Node.js está instalado
if ! command -v node &> /dev/null; then
    echo "❌ Node.js não está instalado!"
    echo "Baixe em: https://nodejs.org/"
    exit 1
fi

echo "✅ Node.js encontrado: $(node --version)"
echo "✅ NPM encontrado: $(npm --version)"
echo ""

# Instalar dependências
echo "📦 Instalando dependências..."
npm install

if [ $? -eq 0 ]; then
    echo ""
    echo "✅ Setup completo!"
    echo ""
    echo "Próximos passos:"
    echo ""
    echo "1️⃣  Testar o app em desenvolvimento:"
    echo "   npm start"
    echo ""
    echo "2️⃣  Criar instalador Windows:"
    echo "   npm run build-win"
    echo ""
    echo "3️⃣  Criar instalador macOS:"
    echo "   npm run build-mac"
    echo ""
    echo "4️⃣  Criar instalador Linux:"
    echo "   npm run build-linux"
    echo ""
    echo "Instaladores ficarão em: dist/"
    echo ""
else
    echo "❌ Erro ao instalar dependências!"
    exit 1
fi
