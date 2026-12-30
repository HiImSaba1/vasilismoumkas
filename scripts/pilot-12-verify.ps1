$ErrorActionPreference="Stop"
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$result=Join-Path (Get-Location) "artifacts/verification/pilot-12-results.txt"
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $result) | Out-Null
Start-Transcript -Path $result -Force
try {
    & node scripts/pilot-04-database.cjs
    if ($LASTEXITCODE -ne 0) { throw "Invoice approval persistence checks failed" }
    & node scripts/pilot-04-worker.cjs
    if ($LASTEXITCODE -ne 0) { throw "Worker approval checks failed" }
    & node scripts/pilot-06-offer-pricing.cjs
    if ($LASTEXITCODE -ne 0) { throw "Greek offer PDF rendering failed" }
    & npx eslint src/lib/schedule-approval.ts src/lib/offer-pricing.ts "src/app/api/admin/offers/[slug]/pdf/route.ts"
    if ($LASTEXITCODE -ne 0) { throw "Scoped ESLint failed" }
    & npx tsc --noEmit
    if ($LASTEXITCODE -ne 0) { throw "TypeScript failed" }
    & artifacts/pdf-review-venv/Scripts/python.exe scripts/pilot-10-render.py
    if ($LASTEXITCODE -ne 0) { throw "PDF page rendering failed" }
    Write-Host "PASS - Pilot 12 invoice approval fingerprints and Greek PDF rendering; visual review pending"
} finally {
    Stop-Transcript
}
