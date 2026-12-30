$ErrorActionPreference = "Stop"
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$result = Join-Path (Get-Location) "artifacts/verification/pilot-06-results.txt"
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $result) | Out-Null
Start-Transcript -Path $result -Force
try {
    & node scripts/pilot-05-finance.cjs
    if ($LASTEXITCODE -ne 0) { throw "NET finance regression failed" }
    & node scripts/pilot-06-offer-pricing.cjs
    if ($LASTEXITCODE -ne 0) { throw "Offer pricing and PDF tests failed" }
    & npx eslint src/lib/offer-pricing.ts src/lib/offers.ts src/lib/crm-records.ts src/lib/client-document-overrides.ts src/lib/client-document-pdf.ts src/app/admin/dashboard/WeddingDashboard.tsx src/app/admin/dashboard/BaptismDashboard.tsx "src/app/admin/offers/[slug]/edit/OfferEditForm.tsx" "src/app/api/admin/offers/[slug]/pdf/route.ts" src/components/sections/OfferPage/OfferLayout.tsx src/components/sections/OfferPage/OfferChess.tsx
    if ($LASTEXITCODE -ne 0) { throw "Scoped ESLint failed" }
    & npx tsc --noEmit
    if ($LASTEXITCODE -ne 0) { throw "TypeScript failed" }
    Write-Host "PASS - Pilot 06 offer pricing and synthetic PDF integration; full acceptance transaction/browser checks pending"
} finally {
    Stop-Transcript
}
