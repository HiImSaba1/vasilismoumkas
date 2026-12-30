$ErrorActionPreference = "Stop"
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
if ($env:PLAYWRIGHT_BASE_URL) { throw "Unset PLAYWRIGHT_BASE_URL; only the isolated local server is allowed." }
$directory = Join-Path (Get-Location) "artifacts/verification"
New-Item -ItemType Directory -Force -Path $directory | Out-Null
$result = Join-Path $directory "pilot-26-results.txt"
$receiptPath = Join-Path $directory "pilot-26-candidate.json"
$runtime = @(Get-Content -LiteralPath (Join-Path $PSScriptRoot "pilot-24-runtime-files.txt") | ForEach-Object { $_.Trim() } | Where-Object { $_ })
foreach ($path in $runtime) {
    if (!$path.StartsWith("src/") -or $path.Contains("..") -or !(Test-Path -LiteralPath $path -PathType Leaf)) { throw "Invalid candidate runtime path: $path" }
}
$changedSource = @(& git diff --name-only --diff-filter=ACMRT HEAD -- src)
if ($LASTEXITCODE -ne 0) { throw "Cannot inspect source diff" }
$newSource = @(& git ls-files --others --exclude-standard -- src)
if ($LASTEXITCODE -ne 0) { throw "Cannot inspect new source files" }
$unlisted = @(@($changedSource + $newSource) | Where-Object { $_ -notin $runtime })
if ($unlisted.Count) { throw "Review source files outside the candidate list: $($unlisted -join ', ')" }
$inputs = @($runtime + @("package.json", "package-lock.json", "next.config.ts", "scripts/pilot-release.ps1", "scripts/pilot-24-runtime-files.txt", "scripts/pilot-26-release-check.ps1", "e2e/invoice-payments.spec.ts", "e2e/pilot-access.spec.ts", "playwright.config.ts"))
$inputs += @(Get-ChildItem -LiteralPath $PSScriptRoot -File | Where-Object { $_.Name -match '^pilot-\d+.*\.(cjs|ps1)$' } | ForEach-Object { "scripts/" + $_.Name })
$inputs = @($inputs | Sort-Object -Unique)
function Read-CandidateHashes {
    @($inputs | ForEach-Object { [ordered]@{ path = $_; sha256 = (Get-FileHash -LiteralPath $_ -Algorithm SHA256).Hash.ToLowerInvariant() } })
}
$before = Read-CandidateHashes
$head = & git rev-parse HEAD
if ($LASTEXITCODE -ne 0) { throw "Cannot read base commit" }
$started = (Get-Date).ToString("o")
$passed = $false
Start-Transcript -Path $result -Force
try {
    Write-Host "=== Exact runtime diff whitespace ==="
    & git diff --check HEAD -- @runtime | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Candidate whitespace check failed" }
    Write-Host "=== All candidate runtime ESLint ==="
    & npx eslint @runtime | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Candidate runtime ESLint failed" }
    $tokens = $null; $parseErrors = $null
    $null = [System.Management.Automation.Language.Parser]::ParseFile((Join-Path $PSScriptRoot "pilot-release.ps1"), [ref]$tokens, [ref]$parseErrors)
    if ($parseErrors.Count) { throw "Release script syntax errors: $($parseErrors.Message -join '; ')" }
    foreach ($script in @(
        "pilot-25-schema-contract.cjs", "pilot-25-offer-races.cjs",
        "pilot-04-contracts.cjs", "pilot-04-worker.cjs", "pilot-04-database.cjs",
        "pilot-05-finance.cjs", "pilot-06-offer-pricing.cjs", "pilot-07-acceptance.cjs",
        "pilot-08-pdfs.cjs", "pilot-09-access.cjs", "pilot-10-contract.cjs",
        "pilot-02-persistence.cjs", "pilot-14-rendered-005.cjs", "pilot-15-email-visual.cjs"
    )) {
        Write-Host "=== $script ==="
        & node (Join-Path $PSScriptRoot $script) | Out-Host
        if ($LASTEXITCODE -ne 0) { throw "$script failed" }
    }
    & npx tsc --noEmit | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "TypeScript failed" }
    & node --env-file=.env.development.local node_modules/@playwright/test/cli.js test e2e/invoice-payments.spec.ts e2e/pilot-access.spec.ts --project=mobile-320 --project=mobile-390 --project=pilot-tablet --project=desktop --project=iphone-webkit | Out-Host
    if ($LASTEXITCODE -ne 0) { throw "Candidate browser regression failed" }
    $after = Read-CandidateHashes
    if (($before | ConvertTo-Json -Depth 4 -Compress) -cne ($after | ConvertTo-Json -Depth 4 -Compress)) { throw "Candidate files changed during verification. Review before retrying." }
    $passed = $true
    Write-Host "PASS - Pilot26 candidate checks. Source push may be reviewed next; build/artifact, actual production schema and deployment remain separate. No real emails, SSH, migrations or Git writes."
} finally {
    @{ startedAt = $started; finishedAt = (Get-Date).ToString("o"); baseCommit = "$head"; passed = $passed; productionApproved = $false; buildExercised = $false; runtimeFiles = $runtime; inputHashes = $before } |
        ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $receiptPath -Encoding UTF8
    Stop-Transcript
}
