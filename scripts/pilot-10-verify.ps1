param([string]$PythonPath="")
$ErrorActionPreference = "Stop"
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$result=Join-Path (Get-Location) "artifacts/verification/pilot-10-results.txt"
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $result) | Out-Null
Start-Transcript -Path $result -Force
try {
    & node scripts/pilot-10-contract.cjs
    if ($LASTEXITCODE -ne 0) { throw "Contract settlement checks failed" }
    & node scripts/pilot-02-persistence.cjs
    if ($LASTEXITCODE -ne 0) { throw "Isolated publication checks failed" }
    & node scripts/pilot-06-offer-pricing.cjs
    if ($LASTEXITCODE -ne 0) { throw "Branded offer PDFs failed" }
    & node scripts/pilot-08-pdfs.cjs
    if ($LASTEXITCODE -ne 0) { throw "Client PDFs failed" }
    & npx eslint src/lib/pdf-brand.ts "src/app/api/admin/offers/[slug]/pdf/route.ts" src/lib/contract-settlement.ts src/lib/client-publications.ts src/lib/client-document-pdf.ts "src/app/admin/clients/[id]/PublicationEditor.tsx" "src/app/admin/clients/[id]/page.tsx" "src/app/portal/[slug]/page.tsx" "src/app/portal/[slug]/PortalInvoicePanel.tsx" src/components/admin/AdminLocale.tsx src/app/admin/guide/page.tsx
    if ($LASTEXITCODE -ne 0) { throw "Scoped ESLint failed" }
    & npx tsc --noEmit
    if ($LASTEXITCODE -ne 0) { throw "TypeScript failed" }
    if (!$PythonPath) {
        $bundled="C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1130-87-0_26.1130.87.0_x64__3k8sg7r9htsxt/dependencies/python/python.exe"
        if (Test-Path -LiteralPath $bundled) { $PythonPath=$bundled }
        else { $PythonPath=(Get-Command python -ErrorAction Stop).Source }
    }
    & $PythonPath scripts/pilot-10-render.py
    if ($LASTEXITCODE -ne 0) { throw "PDF page rendering failed; supply -PythonPath for an environment containing PyMuPDF" }
    Write-Host "PASS - Pilot 10 settlement checks and PDF evidence generation; visual acceptance pending"
} finally {
    Stop-Transcript
}
