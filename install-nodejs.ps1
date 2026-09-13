$NodeVersion = "20.11.0"
$NodeURL = "https://nodejs.org/dist/v20.11.0/node-v20.11.0-x64.msi"
$InstallerPath = "$env:TEMP\node-installer.msi"

Write-Host "📥 Baixando Node.js v$NodeVersion..." -ForegroundColor Cyan

try {
    # Baixar Node.js
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -Uri $NodeURL -OutFile $InstallerPath -UseBasicParsing
    Write-Host "✅ Download concluído!" -ForegroundColor Green
    
    # Instalar
    Write-Host "⚙️  Instalando Node.js..." -ForegroundColor Yellow
    Start-Process msiexec.exe -ArgumentList "/i `"$InstallerPath`" /quiet /norestart" -Wait
    
    Write-Host "✅ Node.js instalado!" -ForegroundColor Green
    
    # Limpar
    Remove-Item $InstallerPath -Force -ErrorAction SilentlyContinue
    
    Write-Host "✅ Reinicie o PowerShell e execute o build-app.bat!" -ForegroundColor Green
}
catch {
    Write-Host "❌ Erro ao instalar: $_" -ForegroundColor Red
    Write-Host "Manual: Baixe em https://nodejs.org/" -ForegroundColor Yellow
}

Write-Host ""
pause
