$ErrorActionPreference = "Stop"
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
if ($env:PLAYWRIGHT_BASE_URL) { throw "Unset PLAYWRIGHT_BASE_URL; only the isolated local server is allowed." }
$result = Join-Path (Get-Location) "artifacts/verification/pilot-17-results.txt"
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $result) | Out-Null
Start-Transcript -Path $result -Force
try {
    foreach ($script in @(
        "pilot-04-contracts.cjs", "pilot-04-worker.cjs", "pilot-04-database.cjs",
        "pilot-05-finance.cjs", "pilot-06-offer-pricing.cjs", "pilot-07-acceptance.cjs",
        "pilot-08-pdfs.cjs", "pilot-09-access.cjs", "pilot-10-contract.cjs",
        "pilot-02-persistence.cjs", "pilot-14-rendered-005.cjs", "pilot-15-email-visual.cjs"
    )) {
        Write-Host "=== $script ==="
        & node (Join-Path $PSScriptRoot $script)
        if ($LASTEXITCODE -ne 0) { throw "$script failed. No deployment attempted." }
    }
    & npx eslint src/lib/client-email-financials.ts src/lib/schedule-approval.ts src/lib/automation-runner.ts
    if ($LASTEXITCODE -ne 0) { throw "Scoped ESLint failed" }
    & npx tsc --noEmit
    if ($LASTEXITCODE -ne 0) { throw "TypeScript failed" }
    & node --env-file=.env.development.local node_modules/@playwright/test/cli.js test e2e/invoice-payments.spec.ts e2e/pilot-access.spec.ts --project=mobile-320 --project=mobile-390 --project=pilot-tablet --project=desktop --project=iphone-webkit
    if ($LASTEXITCODE -ne 0) { throw "Combined local browser regression failed" }
    Write-Host "PASS - Pilot17 combined local regression. Content approval, real-device/email-client checks and release readiness remain pending. No deployment or real email."
} finally { Stop-Transcript }
