$ErrorActionPreference = "Stop"
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$result = Join-Path (Get-Location) "artifacts/verification/pilot-25-results.txt"
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $result) | Out-Null
Start-Transcript -Path $result -Force
try {
    $tokens = $null
    $parseErrors = $null
    $null = [System.Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot "pilot-release.ps1"), [ref]$tokens, [ref]$parseErrors)
    if ($parseErrors.Count -gt 0) { throw "Release script syntax errors: $($parseErrors.Message -join '; ')" }
    Write-Host "PASS - release script syntax only; release script NOT executed"
    foreach ($script in @("pilot-25-schema-contract.cjs", "pilot-25-offer-races.cjs", "pilot-07-acceptance.cjs")) {
        Write-Host "=== $script ==="
        & node (Join-Path $PSScriptRoot $script) | Out-Host
        if ($LASTEXITCODE -ne 0) { throw "$script failed. No deployment attempted." }
    }
    & npx eslint src/lib/offers.ts | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Scoped ESLint failed" }
    & npx tsc --noEmit | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "TypeScript failed" }
    Write-Host "PASS - Pilot25 guarded offer transitions, isolated DB interleavings and stub schema preflight. No real emails, migrations, SSH or production changes. Release remains pending build/allowlist/compatibility approval."
} finally { Stop-Transcript }
