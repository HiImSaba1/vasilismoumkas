$ErrorActionPreference="Stop"
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$result=Join-Path (Get-Location) "artifacts/verification/pilot-13-results.txt"
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $result) | Out-Null
Start-Transcript -Path $result -Force
try {
    foreach($script in @("pilot-04-database.cjs","pilot-04-worker.cjs","pilot-05-finance.cjs","pilot-06-offer-pricing.cjs")){
        & node (Join-Path $PSScriptRoot $script)
        if ($LASTEXITCODE -ne 0) { throw "$script failed" }
    }
    & npx eslint src/lib/schedule-approval.ts src/lib/automation-runner.ts "src/app/api/admin/offers/[slug]/pdf/route.ts"
    if ($LASTEXITCODE -ne 0) { throw "Scoped ESLint failed" }
    & npx tsc --noEmit
    if ($LASTEXITCODE -ne 0) { throw "TypeScript failed" }
    & artifacts/pdf-review-venv/Scripts/python.exe scripts/pilot-10-render.py
    if ($LASTEXITCODE -ne 0) { throw "Visual evidence rendering failed" }
    Write-Host "PASS - Pilot 13 extras approval context and 005 worker variable handoff; real SMTP and production not exercised"
} finally { Stop-Transcript }
