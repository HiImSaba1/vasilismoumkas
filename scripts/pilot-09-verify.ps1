$ErrorActionPreference = "Stop"
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
if ($env:PLAYWRIGHT_BASE_URL) { throw "Unset PLAYWRIGHT_BASE_URL; local isolated server required." }
$result = Join-Path (Get-Location) "artifacts/verification/pilot-09-results.txt"
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $result) | Out-Null
Start-Transcript -Path $result -Force
try {
    & node scripts/pilot-09-access.cjs
    if ($LASTEXITCODE -ne 0) { throw "Actual session and isolated portal-token checks failed" }
    & npx eslint e2e/pilot-access.spec.ts "src/app/api/admin/clients/[id]/documents/[type]/pdf/route.ts"
    if ($LASTEXITCODE -ne 0) { throw "Scoped ESLint failed" }
    & npx tsc --noEmit
    if ($LASTEXITCODE -ne 0) { throw "TypeScript failed" }
    & node --env-file=.env.development.local node_modules/@playwright/test/cli.js test e2e/pilot-access.spec.ts --project=desktop --project=iphone-webkit
    if ($LASTEXITCODE -ne 0) { throw "Real HTTP session guard checks failed" }
    Write-Host "PASS - Pilot 09 actual auth logic, local HTTP session guards and isolated DB portal revocation; no real emails or production changes"
} finally {
    Stop-Transcript
}
