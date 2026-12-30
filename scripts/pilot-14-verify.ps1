$ErrorActionPreference="Stop"
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$result=Join-Path (Get-Location) "artifacts/verification/pilot-14-results.txt"
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $result) | Out-Null
Start-Transcript -Path $result -Force
try {
    & node scripts/pilot-14-rendered-005.cjs
    if ($LASTEXITCODE -ne 0) { throw "Rendered005 integration failed" }
    & node scripts/pilot-04-worker.cjs
    if ($LASTEXITCODE -ne 0) { throw "Worker orchestration regression failed" }
    & npx tsc --noEmit
    if ($LASTEXITCODE -ne 0) { throw "TypeScript failed" }
    Write-Host "PASS - Pilot14 rendered005 integration and worker regression; captured HTML visual review pending"
} finally { Stop-Transcript }
