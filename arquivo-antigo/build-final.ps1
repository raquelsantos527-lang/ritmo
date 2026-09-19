Write-Host "=== INSTALADOR FINAL - RITMO APP ===" -ForegroundColor Cyan
Write-Host ""

# 1. Baixar Node.js
Write-Host "Baixando Node.js..." -ForegroundColor Yellow
$NodeUrl = "https://nodejs.org/dist/v20.11.0/node-v20.11.0-x64.msi"
$InstallerPath = "$env:TEMP\node-v20.11.0-x64.msi"

try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -Uri $NodeUrl -OutFile $InstallerPath -UseBasicParsing
    Write-Host "Download concluido!" -ForegroundColor Green
} catch {
    Write-Host "Erro ao baixar: $_" -ForegroundColor Red
    exit 1
}

# 2. Instalar Node.js
Write-Host ""
Write-Host "Instalando Node.js..." -ForegroundColor Yellow
Start-Process -FilePath $InstallerPath -ArgumentList "/quiet /norestart" -Wait
Write-Host "Node.js instalado!" -ForegroundColor Green

# 3. Limpar instalador
Remove-Item $InstallerPath -Force

# 4. Atualizar PATH
$env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")

# 5. Aguardar e verificar
Write-Host ""
Write-Host "Aguardando PATH atualizar..." -ForegroundColor Yellow
Start-Sleep -Seconds 5

Write-Host "Verificando Node.js..." -ForegroundColor Green
node --version
npm --version

# 6. Fazer npm install
Write-Host ""
Write-Host "=== Instalando dependencias ===" -ForegroundColor Cyan

cd "C:\Users\raque\Documents\Codex\2026-08-28\eu-gostar\outputs\ritmo"
npm install

if ($LASTEXITCODE -ne 0) {
    Write-Host "Erro na instalacao!" -ForegroundColor Red
    pause
    exit 1
}

# 7. Build Windows
Write-Host ""
Write-Host "=== Compilando instalador (.exe) ===" -ForegroundColor Cyan
Write-Host "Isso pode levar 5-10 minutos..." -ForegroundColor Yellow

npm run build-win

if ($LASTEXITCODE -ne 0) {
    Write-Host "Erro na compilacao!" -ForegroundColor Red
    pause
    exit 1
}

# 8. Sucesso!
Write-Host ""
Write-Host "=== PRONTO! Seu app esta criado! ===" -ForegroundColor Green
Write-Host ""
Write-Host "Arquivo: dist/Ritmo Setup 1.0.0.exe" -ForegroundColor Green
Write-Host ""
Write-Host "Para usar seu app agora:" -ForegroundColor Cyan
Write-Host "1. Abra o File Explorer" -ForegroundColor White
Write-Host "2. Va para: C:\Users\raque\Documents\Codex\2026-08-28\eu-gostar\outputs\ritmo\dist\" -ForegroundColor White
Write-Host "3. Clique 2x em Ritmo Setup 1.0.0.exe" -ForegroundColor White
Write-Host "4. Siga as instrucoes de instalacao" -ForegroundColor White
Write-Host ""
Write-Host "Duracao estimada: 15-20 minutos" -ForegroundColor Yellow

Write-Host ""
Write-Host "Abrindo pasta de saida..." -ForegroundColor Cyan
Start-Sleep -Seconds 2
explorer.exe "C:\Users\raque\Documents\Codex\2026-08-28\eu-gostar\outputs\ritmo\dist\"
