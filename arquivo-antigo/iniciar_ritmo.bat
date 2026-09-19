@echo off
title Ritmo - Servidor Local
echo ===================================================
echo   Iniciando o Ritmo em http://localhost:8080
echo   Feche esta janela quando terminar de usar.
echo ===================================================
start http://localhost:8080
powershell -NoProfile -ExecutionPolicy Bypass -Command "$listener = New-Object System.Net.HttpListener; $listener.Prefixes.Add('http://localhost:8080/'); $listener.Start(); Write-Host 'Servidor rodando em http://localhost:8080...'; while ($listener.IsListening) { try { $context = $listener.GetContext(); $req = $context.Request; $res = $context.Response; $path = $req.Url.LocalPath.TrimStart('/'); if ([string]::IsNullOrEmpty($path)) { $path = 'index.html' }; $file = Join-Path (Get-Location) $path; if (Test-Path $file -PathType Leaf) { $bytes = [System.IO.File]::ReadAllBytes($file); $ext = [System.IO.Path]::GetExtension($file).ToLower(); $type = 'application/octet-stream'; switch ($ext) { '.html' { $type = 'text/html; charset=utf-8' } '.css' { $type = 'text/css; charset=utf-8' } '.js' { $type = 'application/javascript; charset=utf-8' } '.json' { $type = 'application/json; charset=utf-8' } '.png' { $type = 'image/png' } '.jpg' { $type = 'image/jpeg' } '.svg' { $type = 'image/svg+xml' } }; $res.ContentType = $type; $res.ContentLength64 = $bytes.Length; $res.OutputStream.Write($bytes, 0, $bytes.Length); } else { $res.StatusCode = 404 }; $res.Close(); } catch {} }"
