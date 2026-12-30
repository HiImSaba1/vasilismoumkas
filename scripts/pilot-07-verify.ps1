$ErrorActionPreference = "Stop"
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
if ($env:PLAYWRIGHT_BASE_URL) { throw "Unset PLAYWRIGHT_BASE_URL; local isolated server required." }
$result = Join-Path (Get-Location) "artifacts/verification/pilot-07-results.txt"
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $result) | Out-Null
Start-Transcript -Path $result -Force
try {
    & node scripts/pilot-07-acceptance.cjs
    if ($LASTEXITCODE -ne 0) { throw "Isolated acceptance integration failed" }
    & npx eslint src/app/admin/verification-invoice-payments/page.tsx e2e/invoice-payments.spec.ts
    if ($LASTEXITCODE -ne 0) { throw "Scoped ESLint failed" }
    & npx tsc --noEmit
    if ($LASTEXITCODE -ne 0) { throw "TypeScript failed" }
    & node --env-file=.env.development.local node_modules/@playwright/test/cli.js test e2e/invoice-payments.spec.ts --grep "pilot net|invoice ledger controls" --project=mobile-320 --project=mobile-390 --project=pilot-tablet --project=desktop --project=iphone-webkit
    if ($LASTEXITCODE -ne 0) { throw "Browser finance checks failed" }
    Write-Host "PASS - Pilot 07 isolated acceptance/ledger DB and fixture browser consistency; no real emails or production changes"
} finally {
    Stop-Transcript
}
