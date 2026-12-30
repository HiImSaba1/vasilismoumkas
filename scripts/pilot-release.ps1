[CmdletBinding()]
param(
 [Parameter(Mandatory)][ValidateRange(1,9999)][int]$Sprint,
 [switch]$Live,
 [switch]$PreflightOnly,
 [switch]$VerifyLiveOnly,
 [switch]$Apply033,
 [long]$ResumeRun=0
)
$ErrorActionPreference="Stop"
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$repo="HiImSaba1/vasilismoumkas"
$workflow="papaki-standalone-release.yml"
function Invoke-ReleaseTool([string]$Tool,[string[]]$Arguments){
 $output=& $Tool @Arguments
 if($LASTEXITCODE -ne 0){throw "$Tool failed ($LASTEXITCODE)"}
 return $output
}
function Read-ReleaseApi([string]$Path){
 (Invoke-ReleaseTool gh @("api","repos/$repo/$Path")) | ConvertFrom-Json
}
$sshTarget="c179367pav@213.158.90.80"
$sshPort=2234
if($PreflightOnly -and $Live){throw "Choose either PreflightOnly or Live."}
if($Apply033 -and ($Live -or $PreflightOnly -or $ResumeRun)){throw "Run -Apply033 separately."}
$root="/var/www/vhosts/sabaweb.gr/vasilismoumkas.com/releases/github-16-20261016-sprint47"
$verifyFunctions=@'
verify(){
  local url="$1" dir="$2" attempt health manifest match token
  for ((attempt=1; attempt<=attempts; attempt++)); do
    if [ -n "$probe" ]; then kill -0 "$probe" || return 1; fi
    token="release=$number-$(date +%s)-$attempt"
    health=$(curl -sS --max-time 10 -w '%{http_code}' "$url/api/health?$token" -o "$work/health.json") || health=error
    manifest=$(curl -sS --max-time 10 -w '%{http_code}' "$url/_next/static/$expected/_buildManifest.js?$token" -o "$work/manifest") || manifest=error
    match=no
    if [ "$manifest" = 200 ] && cmp -s "$work/manifest" "$dir/standalone/.next/static/$expected/_buildManifest.js"; then match=yes; fi
    echo "Attempt $attempt: health HTTP $health, manifest HTTP $manifest, exact match $match"
    if [ "$health" = 403 ] && [ "$manifest" = 403 ] && [ "$attempt" -ge 3 ]; then
      echo 'Both endpoints denied access; stopping repeated requests.'
      return 1
    fi
    if [ "$health" = 200 ] && [ "$match" = yes ] && grep -Eq '"ok"[[:space:]]*:[[:space:]]*true' "$work/health.json"; then
      return 0
    fi
    if [ "$attempt" -lt "$attempts" ]; then sleep 2; fi
  done
  return 1
}
'@
if($VerifyLiveOnly){
 if($Live -or $Apply033 -or $ResumeRun -or $PreflightOnly){throw "Run -VerifyLiveOnly separately."}
 $inspect=@'
cd "$active"
expected=$(cat .next/standalone/.next/BUILD_ID)
echo "Disk BUILD_ID: $expected"
[[ "$expected" =~ ^[a-zA-Z0-9_-]+$ ]]
work=$(mktemp -d)
trap 'rm -f -- "$work/health.json" "$work/manifest"; rmdir -- "$work"' EXIT
probe=''
number=verify
attempts=3
site=https://vasilismoumkas.com
status=$(curl -sS --max-time 15 -o /dev/null -w '%{http_code}' "$site/?verify=$(date +%s)")
echo "Homepage HTTP $status"
verify "$site" "$active/.next"
test "$status" = 200
echo "PASS - live health, homepage and served manifest match disk: $expected"
'@
 $body="set -euo pipefail; active='$root'`n"+$verifyFunctions+"`n"+$inspect+"`n"
 $body | ssh -p $sshPort $sshTarget "LC_ALL=C sed '1s/^\xEF\xBB\xBF//' | tr -d '\015' | bash -se"
 if($LASTEXITCODE -ne 0){throw "Live verification failed. No deployment attempted."}
 return
}
$schemaCheck=@'
echo 'Checking production schema'
"$node" --env-file="$active/.env.production.local" - <<'JS'
const {spawnSync}=require("node:child_process");
const e=process.env;
if(e.DB_NAME!=="next_vasilismoumkas" || !e.DB_USER || !e.DB_PASSWORD || !e.DB_HOST){
  console.error("Unexpected production database configuration");process.exit(1);
}
const run=(bin,args)=>spawnSync(bin,args,{encoding:"utf8",timeout:15000,
  env:{PATH:e.PATH,MYSQL_PWD:e.DB_PASSWORD}});
const cli=["mariadb","mysql"].find(bin=>run(bin,["--no-defaults","--version"]).status===0);
if(!cli){console.error("No MariaDB/MySQL CLI available in SSH. Use phpMyAdmin for diagnosis.");process.exit(1)}
const required={
 invoice_payments:"id,client_id,invoice_document_id,amount,paid_at,payment_method,reference,note,voided_at,void_reason",
 email_deliveries:"id,template_id,lead_id,client_id,offer_id,recipient,rendered_subject,rendered_html,rendered_text,idempotency_key,status,attempts,failure_reason,provider_message_id,sent_at",
 automation_jobs:"id,job_key,job_type,lead_id,client_id,offer_id,template_id,send_mode,timezone,scheduled_for,preview_notified_at,status,attempts,payload,locked_at,completed_at,last_error",
 email_template_variants:"template_id,event_type,locale,name,subject,body_html,body_text,header_image,allowed_placeholders,is_active,version",
 lead_document_records:"id,lead_id,document_type,template_key,status,document_data",
 extra_service_catalog:"catalog_key",
 client_extra_services:"id,client_id,quantity,unit_price,vat_rate,price_includes_vat,status,title_el,title_en,coverage_scope",
 collaborators:"id",client_team_assignments:"client_id,collaborator_id",
 client_publications:"client_id,kind,revision,stage,content,previous_record,created_at"
};
const sql="SELECT TABLE_NAME,COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE()";
function query(statement){
const result=run(cli,["--no-defaults","--batch","--skip-column-names","--protocol=TCP",
 "--host="+e.DB_HOST,"--port="+(e.DB_PORT||3306),"--user="+e.DB_USER,"--database="+e.DB_NAME,"--execute="+statement]);
if(result.status!==0){console.error("Database query failed:",result.stderr?.match(/ERROR [0-9]+/)?.[0]||"check connection");process.exit(1)}
return new Set(result.stdout.trim().split(/\r?\n/));
}
let fields=query(sql);
const apply033=false;
if(apply033 && ![...fields].some(key=>key.startsWith("client_publications\t"))){
 if(!fields.has("clients\tid") || Object.entries(required).some(([t,cols])=>t!=="client_publications" && cols.split(",").some(c=>!fields.has(t+"\t"+c)))){
   console.error("Missing production prerequisites; migration stopped.");process.exit(1);
 }
 console.log("Applying migration 033 only");
 query(`CREATE TABLE IF NOT EXISTS client_publications (
 client_id CHAR(36) NOT NULL,
 kind ENUM('contract','portal','invoice') NOT NULL,
 revision INT UNSIGNED NOT NULL,
 stage ENUM('draft','published') NOT NULL,
 content JSON NOT NULL,
 previous_record JSON NULL,
 created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(client_id,kind,revision),
 FOREIGN KEY (client_id) REFERENCES clients(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;`);
 fields=query(sql);
}
for(const [table,list] of Object.entries(required)){
 const missing=list.split(",").filter(col=>!fields.has(table+"\t"+col));
 console.log(missing.length?"MISSING - "+table+": "+missing.join(", "):"PASS - "+table);
 if(missing.length)process.exitCode=1;
}
// A column alone does not provide delivery deduplication: require a UNIQUE
// single-column idempotency key (a composite unique index is insufficient).
const indexes=query("SELECT TABLE_NAME,INDEX_NAME,NON_UNIQUE,SEQ_IN_INDEX,COLUMN_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA=DATABASE() ORDER BY TABLE_NAME,INDEX_NAME,SEQ_IN_INDEX");
const keys=new Map();
for(const line of indexes){
 const [table,name,nonUnique,,column]=line.split("\t");
 if(table!=="email_deliveries"||nonUnique!=="0")continue;
 const key=table+"\t"+name;
 keys.set(key,[...(keys.get(key)||[]),column]);
}
const uniqueDeliveryKey=[...keys.values()].some(columns=>columns.length===1&&columns[0]==="idempotency_key");
console.log(uniqueDeliveryKey?"PASS - unique delivery idempotency index":"MISSING - UNIQUE single-column email_deliveries.idempotency_key index");
if(!uniqueDeliveryKey)process.exitCode=1;
JS
'@
if($Apply033){$schemaCheck=$schemaCheck.Replace("const apply033=false;","const apply033=true;")}
if($Live -or $PreflightOnly -or $Apply033){
 # Resolve configuration locally, before pushing or starting a build.
 $target=Invoke-ReleaseTool ssh @("-G","-p","$sshPort",$sshTarget)
 if($target -notcontains "user c179367pav" -or $target -notcontains "hostname 213.158.90.80" -or $target -notcontains "port 2234"){
  throw "Unexpected SSH configuration for the Moumkas Papaki server. Nothing pushed."
 }
 $check="set -eu; active='$root'; node=/opt/plesk/node/22/bin/node; cat '$root/.next/standalone/.next/BUILD_ID'; echo`n"+$schemaCheck+"`n"
 $check | ssh -p $sshPort $sshTarget "LC_ALL=C sed '1s/^\xEF\xBB\xBF//' | tr -d '\015' | bash -se"
 if($LASTEXITCODE -ne 0){throw "Production schema not verified. Nothing pushed or deployed."}
 if($PreflightOnly -or $Apply033){return}
}
$origin=Invoke-ReleaseTool git @("remote","get-url","--push","origin")
if($origin -notin @("https://github.com/$repo.git","https://github.com/$repo","git@github.com:$repo.git")){throw "Unexpected origin"}
if((Invoke-ReleaseTool git @("branch","--show-current")) -ne "main"){throw "Use main"}
$sha=Invoke-ReleaseTool git @("rev-parse","HEAD")
$dirty=Invoke-ReleaseTool git @("status","--porcelain","--untracked-files=normal")
foreach($entry in $dirty){
 if($entry -cmatch '^ D [^/]+\.md$|^\?\? ([^/]+\.md|deliverables/|public/email/|scripts/build-papaki-linux-release\.sh\.sprint37-backup|scripts/preview-email-design-2026-10-31\.mjs)$'){continue}
 throw "Uncommitted release changes. Review git status first."
}
if((Invoke-ReleaseTool git @("ls-files")) | Where-Object {$_ -match '(^|/)(\.env($|\.)|storage/client-files/|client_emails_as_source_of_truth\.txt|artifacts/|tmp/)' -and $_ -notmatch '\.example$'}){throw "Review tracked private files before push."}
Invoke-ReleaseTool gh @("auth","status","--active") | Out-Null
$runs="actions/workflows/$workflow/runs?branch=main&event=workflow_dispatch&per_page=30"
$runId=$ResumeRun
if(!$runId){
 $prior=@((Read-ReleaseApi $runs).workflow_runs | ForEach-Object {$_.id})
 Invoke-ReleaseTool git @("push","origin","${sha}:refs/heads/main")
 Invoke-ReleaseTool gh @("workflow","run",$workflow,"--repo",$repo,"--ref","main")
 for($i=0;$i -lt 30 -and !$runId;$i++){
  Start-Sleep -Seconds 4
  $matchesFound=@((Read-ReleaseApi $runs).workflow_runs | Where-Object {$_.head_sha -eq $sha -and $_.id -notin $prior})
  if($matchesFound.Count -gt 1){throw "Ambiguous runs. Use -ResumeRun with the intended run ID."}
  if($matchesFound.Count){$runId=$matchesFound[0].id}
 }
}
if(!$runId){throw "No matching run. Check GitHub Actions before retrying."}
Write-Host "Run $runId for $sha. Resume with -ResumeRun $runId"
$run=Read-ReleaseApi "actions/runs/$runId"
if($ResumeRun -and $run.head_sha -ne $sha){
 # Only resume an ancestor whose application tree still matches HEAD.
 $parent=$run.head_sha
 if($parent -notmatch '^[a-f0-9]{40}$'){throw "Invalid GitHub commit"}
 Invoke-ReleaseTool git @("merge-base","--is-ancestor",$parent,$sha)
 $changed=@(Invoke-ReleaseTool git @("diff","--name-only",$parent,$sha,"--"))
 if($changed.Count -ne 1 -or $changed[0] -cne "scripts/pilot-release.ps1"){throw "Application changes require a fresh build."}
 $sha=$parent
 Write-Host "Resuming verified application commit $sha with local release-script fix only."
}
if($run.path -ne ".github/workflows/$workflow" -or $run.head_sha -ne $sha -or $run.head_branch -ne "main" -or $run.event -ne "workflow_dispatch"){throw "Run mismatch"}
if($run.status -eq "completed"){
 if($run.conclusion -ne "success"){throw "Cannot deploy unsuccessful run."}
}else{
 & gh run watch $runId --repo $repo --exit-status --interval 10
 if($LASTEXITCODE -ne 0){throw "Build failed or interrupted"}
}
$number=$run.run_number
$name="moumkas-papaki-standalone-$number-$sha"
$items=@((Read-ReleaseApi "actions/runs/$runId/artifacts").artifacts | Where-Object {$_.name -eq $name -and !$_.expired})
if($items.Count -ne 1 -or $items[0].digest -notmatch '^sha256:[a-f0-9]{64}$'){throw "Missing unique verified artifact"}
$hash=$items[0].digest.Substring(7)
$folder=New-Item -ItemType Directory -Force -Path "artifacts/releases/$runId"
$zip=Join-Path $folder.FullName "$name.zip"
if((Test-Path -LiteralPath $zip -PathType Leaf) -and (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -eq $hash){
 Write-Host "Reusing verified GitHub ZIP."
}else{
# Native binary output must bypass Windows PowerShell text redirection.
$process=New-Object System.Diagnostics.Process
$process.StartInfo.FileName=(Get-Command gh.exe).Source
$process.StartInfo.Arguments="api repos/$repo/actions/artifacts/$($items[0].id)/zip"
$process.StartInfo.UseShellExecute=$false
$process.StartInfo.RedirectStandardOutput=$true
$file=[IO.File]::Create($zip)
try{
 $null=$process.Start()
 $process.StandardOutput.BaseStream.CopyTo($file)
 $process.WaitForExit()
 if($process.ExitCode -ne 0){throw "Download failed"}
}finally{$file.Dispose();$process.Dispose()}
}
if((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $hash){throw "Artifact digest mismatch"}
Write-Host "Verified $zip"
if(!$Live){return}
if("$number" -notmatch '^[0-9]+$'){throw "Invalid run number"}
$extract=Join-Path $folder.FullName ([guid]::NewGuid().ToString())
Expand-Archive -LiteralPath $zip -DestinationPath $extract
$archives=@(Get-ChildItem -LiteralPath $extract -File -Filter "moumkas-papaki-standalone-github-$number-*.tar.gz")
if($archives.Count -ne 1){throw "Expected one release archive"}
$tar=$archives[0].FullName
$digest=(Get-FileHash -LiteralPath $tar -Algorithm SHA256).Hash.ToLowerInvariant()
if(((Get-Content -Raw -LiteralPath "$tar.sha256").Trim() -split '\s+')[0] -ne $digest){throw "TAR checksum mismatch"}
$slot=".pilot-$number-$Sprint-"+[guid]::NewGuid().ToString("N")
$remoteScript=@'
set -euo pipefail
umask 077
cd "$active"
test "$(pwd -P)" = "$active"
test -d "$slot" && test ! -L "$slot"
test "$(realpath "$slot")" = "$active/$slot"
exec 9>.pilot-release.lock
flock -n 9 || { echo 'Another deployment is running'; exit 1; }
work="$active/$slot"
next="$active/.next"
portfolio='/var/www/vhosts/sabaweb.gr/vasilismoumkas.com/public/uploads/portfolio'
site=https://vasilismoumkas.com
node=/opt/plesk/node/22/bin/node
probe=''
stop_probe(){
  if [ -n "$probe" ]; then kill "$probe" 2>/dev/null || true; wait "$probe" || true; probe=''; fi
}
finish(){
  rc=$?
  trap - EXIT HUP INT TERM
  stop_probe
  if [ "$rc" != 0 ] && [ -d "$work/previous" ]; then
    echo 'Verification failed; restoring previous runtime'
    if [ -e "$next" ]; then mv -T -- "$next" "$work/failed"; fi
    mv -T -- "$work/previous" "$next"
    cp -p "$work/previous.js" start.js
    touch tmp/restart.txt
    echo 'Previous runtime restored; verify health.'
  fi
  if [ -n "$slot" ] && [[ "$slot" =~ ^\.pilot-[0-9]+-[0-9]+-[a-f0-9]{32}$ ]] &&
     [ "$(realpath "$work")" = "$active/$slot" ] && [ -f "$next/standalone/.next/BUILD_ID" ]; then
    rm -rf --one-file-system -- "$work"
  fi
  exit "$rc"
}
trap finish EXIT
trap 'exit 1' HUP INT TERM
test -x "$node"
test -f .env.production.local
test -d "$next" && test ! -L "$next"
test -f start.js && test ! -L start.js
previous=$(cat "$next/standalone/.next/BUILD_ID")
test -n "$previous"
echo "Current build: $previous"
test -d "$portfolio"
test "$(realpath "$next/standalone/public/uploads/portfolio")" = "$portfolio"
# Never discard locally stored uploads during runtime cleanup.
uploads="$next/standalone/public/uploads"
test ! -L "$uploads"
test -L "$uploads/portfolio"
other=$(find "$uploads" -path "$uploads/portfolio.packaged" -prune -o -type f -print -quit)
if [ -n "$other" ]; then
  echo 'Local uploads found inside runtime. Review before switching.'; exit 1
fi
printf '%s  %s\n' "$digest" "$work/release.tar.gz" | sha256sum -c -
tar -tzf "$work/release.tar.gz" > "$work/entries"
if grep -Eq '(^/|(^|/)\.\.(/|$)|(^|/)\.env($|[./]))' "$work/entries"; then
  echo 'Unexpected archive path or environment file'; exit 1
fi
for entry in ./start.js ./.next/standalone/server.js ./.next/standalone/.next/BUILD_ID; do
  grep -Fxq "$entry" "$work/entries"
done
mkdir "$work/new"
# Keep the private workspace at 0700, but let the packaged runtime retain
# normal web-readable permissions when moved into the Passenger app root.
(umask 022; tar -xzf "$work/release.tar.gz" -C "$work/new" --no-same-owner --no-same-permissions)
unlink "$work/release.tar.gz"
new="$work/new"
runtime="$new/.next/standalone"
expected=$(cat "$runtime/.next/BUILD_ID")
[[ "$expected" =~ ^[a-zA-Z0-9_-]+$ ]]
test "$expected" != "$previous"
grep -Fxq "Release: github-$number" "$new/PAPAKI_RELEASE_README.txt"
test -f "$new/start.js"
test -f "$runtime/.next/static/$expected/_buildManifest.js"
stat -c 'Current mode %a %n' "$next" "$next/standalone" "$next/standalone/server.js"
stat -c 'Candidate mode %a %n' "$new/.next" "$runtime" "$runtime/server.js"
for path in .next .next/standalone .next/standalone/.next .next/standalone/.next/static; do
  test ! -L "$new/$path"
  chmod --reference="$active/$path" "$new/$path"
done
mkdir -p "$runtime/public/uploads"
test "$(realpath "$runtime/public/uploads")" = "$runtime/public/uploads"
if [ -d "$runtime/public/uploads/portfolio" ]; then
  mv -T "$runtime/public/uploads/portfolio" "$work/packaged-portfolio"
fi
ln -sT "$portfolio" "$runtime/public/uploads/portfolio"
ln -sT "$active/.env.production.local" "$new/.env.production.local"
# CHECK_PRODUCTION_SCHEMA
cd "$new"
port=$("$node" -e 'const s=require("net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
HOSTNAME=127.0.0.1 PORT="$port" "$node" "$new/start.js" 9>&- >"$work/probe.log" 2>&1 &
probe=$!
# VERIFY_FUNCTIONS
attempts=20
echo "Checking candidate $expected"
verify "http://127.0.0.1:$port" "$new/.next"
curl -fsS --max-time 20 "http://127.0.0.1:$port/" -o /dev/null
stop_probe
cd "$active"
(umask 022; mkdir -p tmp)
cp -p start.js "$work/previous.js"
test "$(cat "$next/standalone/.next/BUILD_ID")" = "$previous"
mv -T "$next" "$work/previous"
mv -T "$new/.next" "$next"
cp -p "$new/start.js" start.js
touch tmp/restart.txt
echo 'Checking live release'
verify "$site" "$next"
for route in / /about /contact /portfolio/wedding; do
  status=$(curl -sS --max-time 15 -o /dev/null -w '%{http_code}' "$site$route?release=$number-$(date +%s)")
  echo "$route HTTP $status"
  test "$status" = 200
done
test "$(cat "$next/standalone/.next/BUILD_ID")" = "$expected"
test "$(realpath "$next/standalone/public/uploads/portfolio")" = "$portfolio"
echo "PASS - GitHub #$number live: $expected"
'@
$remote="active='$root'; slot='$slot'; number='$number'; digest='$digest'`n"+$remoteScript.Replace('# CHECK_PRODUCTION_SCHEMA',$schemaCheck).Replace('# VERIFY_FUNCTIONS',$verifyFunctions)
$remote | ssh -p $sshPort $sshTarget "LC_ALL=C sed '1s/^\xEF\xBB\xBF//' | tr -d '\015' | bash -n"
if($LASTEXITCODE -ne 0){throw "Remote script syntax failed"}
& ssh -p $sshPort $sshTarget "cd '$root' && test -f .next/standalone/.next/BUILD_ID && mkdir -m 700 '$slot'"
if($LASTEXITCODE -ne 0){throw "Cannot create isolated release directory"}
& scp -P $sshPort $tar "${sshTarget}:$root/$slot/release.tar.gz"
if($LASTEXITCODE -ne 0){
 & ssh -p $sshPort $sshTarget "cd '$root' && test ! -L '$slot' && rm -f -- '$slot/release.tar.gz' && rmdir -- '$slot'"
 throw "Upload failed; live runtime unchanged. Check $root/$slot if cleanup failed."
}
$remote | ssh -p $sshPort $sshTarget "LC_ALL=C sed '1s/^\xEF\xBB\xBF//' | tr -d '\015' | bash -se"
if($LASTEXITCODE -ne 0){throw "Release failed; check output and live health. Temporary path: $root/$slot"}
Write-Host "PASS - live checks and temporary release cleanup completed."
