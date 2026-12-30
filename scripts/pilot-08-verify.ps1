$ErrorActionPreference = "Stop"
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$result = Join-Path (Get-Location) "artifacts/verification/pilot-08-results.txt"
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $result) | Out-Null
Start-Transcript -Path $result -Force
try {
    & node scripts/pilot-07-acceptance.cjs
    if ($LASTEXITCODE -ne 0) { throw "Acceptance rollback checks failed" }
    & node scripts/pilot-08-pdfs.cjs
    if ($LASTEXITCODE -ne 0) { throw "Client PDF and route checks failed" }
    & npx eslint src/lib/client-document-pdf.ts "src/app/api/admin/clients/[id]/documents/[type]/pdf/route.ts" "src/app/api/portal/[slug]/documents/[type]/pdf/route.ts"
    if ($LASTEXITCODE -ne 0) { throw "Scoped ESLint failed" }
    & npx tsc --noEmit
    if ($LASTEXITCODE -ne 0) { throw "TypeScript failed" }
    Write-Host "PASS - Pilot 08 isolated rollback and synthetic client PDF/route checks; real auth/token lifecycle, SMTP and production not exercised"
} finally {
    Stop-Transcript
}
