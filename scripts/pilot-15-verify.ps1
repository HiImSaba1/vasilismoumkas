$ErrorActionPreference="Stop"
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$result=Join-Path (Get-Location) "artifacts/verification/pilot-15-results.txt"
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $result) | Out-Null
Start-Transcript -Path $result -Force
try {
    & node scripts/pilot-15-email-visual.cjs
    if ($LASTEXITCODE -ne 0) { throw "Captured email visual evidence checks failed" }
    Write-Host "PASS - Pilot15 screenshots generated; human visual inspection and email-client acceptance pending"
} finally { Stop-Transcript }
