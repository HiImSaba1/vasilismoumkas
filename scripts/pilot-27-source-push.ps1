[CmdletBinding()]
param([switch]$ResumeStaged)
$ErrorActionPreference = "Stop"
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
function Invoke-Git([string[]]$Arguments) {
    $value = & git @Arguments
    if ($LASTEXITCODE -ne 0) { $value | Out-Host; throw "Git command failed: $($Arguments -join ' '). Stop and send the output; do not force-push." }
    return $value
}
$receiptPath = "artifacts/verification/pilot-26-candidate.json"
$candidate = Get-Content -LiteralPath $receiptPath -Raw | ConvertFrom-Json
if ($candidate.passed -ne $true) { throw "Pilot26 did not pass." }
if ((Invoke-Git @("branch", "--show-current")) -cne "main") { throw "Expected branch main." }
if ((Invoke-Git @("rev-parse", "HEAD")) -cne $candidate.baseCommit) { throw "HEAD changed since Pilot26. Review before committing." }
$origin = Invoke-Git @("remote", "get-url", "--push", "origin")
if ($origin -cne "https://github.com/HiImSaba1/vasilismoumkas.git") { throw "Unexpected push remote." }
$initialStaged = @(Invoke-Git @("diff", "--cached", "--name-only"))
if ($initialStaged.Count -and !$ResumeStaged) { throw "Index is not empty. Use -ResumeStaged only for the reviewed interrupted staging attempt." }
function Assert-CandidateHashes {
    foreach ($entry in $candidate.inputHashes) {
        if (!(Test-Path -LiteralPath $entry.path -PathType Leaf)) { throw "Missing verified input: $($entry.path)" }
        $actual = (Get-FileHash -LiteralPath $entry.path -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($actual -cne $entry.sha256) {
            # Reviewed follow-up: remove only the extra EOF blank line that
            # staged diff --check found in this newly added module. Preserve
            # the original test receipt; accept no other bytes or file here.
            $reviewedEofFix = $entry.path -ceq "src/lib/pilot-communication.ts" -and
                $entry.sha256 -ceq "9d8a388fdb4d44c284cd04fee760b9301676b61f881682b4ae828f71846293b5" -and
                $actual -ceq "07d4159e14f4d9598d54141a5bdbf373f5f332cde757da13e82c940b86de63c4"
            if (!$reviewedEofFix) { throw "Verified input changed: $($entry.path)" }
            Write-Host "Accepted reviewed EOF-only fix: $($entry.path)"
        }
    }
}
Assert-CandidateHashes
# Only paths recorded in the verified receipt, plus this Git-only helper.
# No wildcard staging; the unrelated deletions and local extras are preserved.
$files = @(@($candidate.inputHashes | ForEach-Object { $_.path }) + @("scripts/pilot-27-source-push.ps1") | Sort-Object -Unique)
if (@($initialStaged | Where-Object { $_ -notin $files }).Count) { throw "Unrelated staged paths found. Stop; they were not modified by this helper." }
if (@(Invoke-Git @("diff", "--cached", "--name-only", "--diff-filter=D")).Count) { throw "Staged deletions require separate review." }
foreach ($path in $files) {
    if ($path -match '(^|/)(\.env($|\.)|artifacts/|tmp/|storage/|node_modules/|\.git/)' -or $path.Contains("..") -or [IO.Path]::IsPathRooted($path)) { throw "Unsafe staging path: $path" }
}
$changedSource = @(Invoke-Git @("diff", "--name-only", "--diff-filter=ACMRT", "HEAD", "--", "src"))
$newSource = @(Invoke-Git @("ls-files", "--others", "--exclude-standard", "--", "src"))
$unlisted = @(@($changedSource + $newSource) | Where-Object { $_ -notin $candidate.runtimeFiles })
if ($unlisted.Count) { throw "Unverified source changes: $($unlisted -join ', ')" }
Write-Host "=== STAGE VERIFIED SOURCE/TEST INPUTS ONLY ==="
Invoke-Git (@("--literal-pathspecs", "add", "--") + $files) | Out-Host
$staged = @(Invoke-Git @("diff", "--cached", "--name-only"))
if (!$staged.Count) { throw "No candidate changes staged." }
if (@($staged | Where-Object { $_ -notin $files }).Count) { throw "Unexpected staged paths. Stop and review; nothing committed or pushed." }
if (@(Invoke-Git @("diff", "--cached", "--name-only", "--diff-filter=D")).Count) { throw "Unexpected staged deletions. Stop and review." }
Invoke-Git @("diff", "--cached", "--check") | Out-Host
Invoke-Git @("diff", "--cached", "--stat") | Out-Host
Assert-CandidateHashes
Write-Host "=== COMMIT SOURCE ONLY ==="
Invoke-Git @("commit", "-m", "Complete CRM pilot finance, publication and communication safeguards") | Out-Host
Write-Host "=== PUSH SOURCE ONLY: NO WORKFLOW DISPATCH OR DEPLOYMENT ==="
Invoke-Git @("push", "origin", "HEAD:refs/heads/main") | Out-Host
Invoke-Git @("log", "-1", "--format=%H %s") | Out-Host
Write-Host "PASS - source committed and pushed. No build dispatch, SSH, migrations, emails or deployment invoked."
Write-Host "Unrelated local files/deletions intentionally remain. If push failed, keep the commit and send output; do not rerun or force-push."
