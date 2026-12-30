$ErrorActionPreference = "Stop"
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
if ($env:PLAYWRIGHT_BASE_URL) { throw "Unset PLAYWRIGHT_BASE_URL; only the isolated local server is allowed." }
$directory = Join-Path (Get-Location) "artifacts/verification"
New-Item -ItemType Directory -Force -Path $directory | Out-Null
$output = Join-Path $directory "pilot-18-results.txt"
$receipt = Join-Path $directory "pilot-18-receipt.json"
$started = (Get-Date).ToString("o")
# Tee-Object in Windows PowerShell 5.1 writes UTF-16LE. Match that encoding
# when creating the header; mixing a UTF-8 header with UTF-16 appends produces
# NUL-filled text in ordinary readers. Existing evidence is not rewritten.
"Pilot18: captured Pilot17 local verification output. No deployment or real email." | Set-Content -LiteralPath $output -Encoding Unicode
# Pipe child-process stdout through PowerShell so native output is retained even
# when Start-Transcript omits direct native-console writes. Pilot17 remains the
# source of truth for the commands and their fail-fast exit handling.
# Windows PowerShell 5.1 wraps redirected native stderr as ErrorRecord objects.
# Warnings on that stream must not terminate the wrapper before we read the
# child's exit code. This preference change affects this invocation only;
# Pilot17 is a separate process and retains its own Stop/fail-fast policy.
$previousPreference = $ErrorActionPreference
try {
    $ErrorActionPreference = "Continue"
    & powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "pilot-17-verify.ps1") 2>&1 |
        ForEach-Object { $_.ToString() } |
        Tee-Object -FilePath $output -Append -ErrorAction Stop | Out-Host
    $code = $LASTEXITCODE
} finally {
    $ErrorActionPreference = $previousPreference
}
@{
    startedAt = $started
    finishedAt = (Get-Date).ToString("o")
    exitCode = $code
    verification = "pilot-17-verify.ps1"
    scope = "Local isolated/stub and browser verification only"
    releaseApproved = $false
} | ConvertTo-Json | Set-Content -LiteralPath $receipt -Encoding UTF8
if ($code -ne 0) { throw "Pilot18 captured verification failed with exit code $code. Review $output" }
Write-Host "PASS - captured local verification completed. Review pilot-18-results.txt and pilot-18-receipt.json. Content and real-device approval remain pending."
