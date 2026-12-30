$ErrorActionPreference = "Stop"
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$result = Join-Path (Get-Location) "artifacts/verification/pilot-20-results.txt"
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $result) | Out-Null
Start-Transcript -Path $result -Force
try {
    foreach ($script in @("pilot-14-rendered-005.cjs", "pilot-15-email-visual.cjs", "pilot-04-worker.cjs")) {
        Write-Host "=== $script ==="
        & node (Join-Path $PSScriptRoot $script) | Out-Host
        if ($LASTEXITCODE -ne 0) { throw "$script failed. No deployment attempted." }
    }
    & npx eslint src/lib/email-renderer.ts src/lib/client-email-financials.ts | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Scoped ESLint failed" }
    & npx tsc --noEmit | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "TypeScript failed" }
    Write-Host "PASS - Pilot20 final rendered CTA language and regenerated captures. Human visual acceptance pending; no real email or production access."
} finally { Stop-Transcript }
