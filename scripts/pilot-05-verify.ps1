$ErrorActionPreference = "Stop"
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$result = Join-Path (Get-Location) "artifacts/verification/pilot-05-results.txt"
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $result) | Out-Null
Start-Transcript -Path $result -Force
try {
    & node scripts/pilot-05-finance.cjs
    if ($LASTEXITCODE -ne 0) { throw "NET finance contracts failed" }
    & npx eslint src/lib/invoice-figures.ts src/lib/invoice-payments.ts src/lib/client-document-overrides.ts src/lib/client-publications.ts "src/app/admin/clients/[id]/PublicationEditor.tsx" "src/app/admin/clients/[id]/page.tsx"
    if ($LASTEXITCODE -ne 0) { throw "Scoped ESLint failed" }
    & npx tsc --noEmit
    if ($LASTEXITCODE -ne 0) { throw "TypeScript failed" }
    & node scripts/pilot-02-persistence.cjs
    if ($LASTEXITCODE -ne 0) { throw "Local isolated persistence failed" }
    Write-Host "PASS - Pilot 05 invoice NET-basis foundation; offer/PDF/browser integration pending"
} finally {
    Stop-Transcript
}
