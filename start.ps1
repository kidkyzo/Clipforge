$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "==========================================" -ForegroundColor Yellow
Write-Host "  ClipForge Studio - Local GPU Launcher   " -ForegroundColor Yellow
Write-Host "==========================================" -ForegroundColor Yellow

$BackendCmd = "Set-Location '$Root\backend'; uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload"
$FrontendCmd = "Set-Location '$Root\frontend'; npm run dev"

Start-Process powershell -ArgumentList "-NoExit", "-Command", $BackendCmd
Start-Process powershell -ArgumentList "-NoExit", "-Command", $FrontendCmd

Start-Sleep -Seconds 3
Write-Host "Backend API : http://127.0.0.1:8000" -ForegroundColor Green
Write-Host "Frontend UI : http://localhost:3000" -ForegroundColor Cyan
Start-Process "http://localhost:3000"
