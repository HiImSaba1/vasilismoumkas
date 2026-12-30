$ErrorActionPreference = "Stop"
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$result = Join-Path (Get-Location) "artifacts/verification/pilot-22-results.txt"
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $result) | Out-Null
Start-Transcript -Path $result -Force
try {
    foreach ($script in @("pilot-04-contracts.cjs", "pilot-04-worker.cjs", "pilot-04-database.cjs")) {
        Write-Host "=== $script ==="
        & node (Join-Path $PSScriptRoot $script) | Out-Host
        if ($LASTEXITCODE -ne 0) { throw "$script failed. No deployment attempted." }
    }
    & npx eslint src/lib/automation-runner.ts src/lib/email-delivery.ts | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Scoped ESLint failed" }
    & npx tsc --noEmit | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "TypeScript failed" }
    Write-Host "PASS - Pilot22 optimistic provider-boundary guards, deterministic isolated DB barriers and worker stubs. No real emails or production changes. Atomic DB/SMTP delivery is not claimed."
} finally { Stop-Transcript }
