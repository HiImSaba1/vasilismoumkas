const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");

// Execute only the embedded JS metadata preflight with a fake process/CLI.
// Never execute PowerShell, SSH, mysql, environment loading or migrations.
const source=fs.readFileSync("scripts/pilot-release.ps1","utf8");
const match=source.match(/"\$node" --env-file=.* - <<'JS'\r?\n([\s\S]*?)\r?\nJS/);
assert.ok(match,"Embedded schema preflight must exist");
const code=match[1];
const contract=code.match(/const required=(\{[\s\S]*?\n\});/);
assert.ok(contract,"Explicit metadata contract required");
const required=vm.runInNewContext("("+contract[1]+")");
const allFields=Object.entries(required).flatMap(([table,list])=>list.split(",").map(column=>table+"\t"+column));
function run({omit,indexes="email_deliveries\tuq_deliveries_idempotency\t0\t1\tidempotency_key"}={}){
 const logs=[],queries=[];
 const fake={env:{DB_NAME:"next_vasilismoumkas",DB_USER:"qa",DB_PASSWORD:"synthetic",DB_HOST:"127.0.0.1",PATH:""},exitCode:0,exit:code=>{throw Error("Unexpected process.exit "+code)}};
 new Function("require","process","console",code)(id=>{
   assert.equal(id,"node:child_process");
   return {spawnSync:(_bin,args)=>{
     if(args.includes("--version"))return {status:0,stdout:"QA CLI"};
     const statement=args.find(arg=>arg.startsWith("--execute="))?.slice(10);
     assert.ok(statement,"Metadata query required");
     assert.match(statement,/^SELECT .* FROM information_schema\.(COLUMNS|STATISTICS) WHERE TABLE_SCHEMA=DATABASE\(\)/,"Read-only metadata only; no DDL/data queries");
     queries.push(statement);
     return {status:0,stdout:statement.includes("information_schema.COLUMNS")?allFields.filter(field=>field!==omit).join("\n"):indexes};
   }};
 },fake,{log:(...args)=>logs.push(args.join(" ")),error:(...args)=>logs.push(args.join(" "))});
 return {exitCode:fake.exitCode,logs,queries};
}
assert.equal(run().exitCode,0);
for(const field of [
 "email_deliveries\trendered_html","email_deliveries\trendered_text","email_deliveries\tidempotency_key",
 "automation_jobs\tsend_mode","automation_jobs\ttimezone","automation_jobs\tpreview_notified_at",
 "automation_jobs\tlocked_at","client_publications\trevision","client_extra_services\tcoverage_scope"
]){
 assert.ok(allFields.includes(field),"Required field omitted from contract: "+field);
 const result=run({omit:field});assert.equal(result.exitCode,1,"Missing field must fail: "+field);
 assert.ok(result.logs.some(line=>line.startsWith("MISSING - ")&&line.includes(field.split("\t")[1])));
}
assert.equal(run({indexes:""}).exitCode,1,"Absent dedupe index must fail");
assert.equal(run({indexes:"email_deliveries\tordinary\t1\t1\tidempotency_key"}).exitCode,1,"Nonunique index must fail");
assert.equal(run({indexes:"email_deliveries\tcomposite\t0\t1\tidempotency_key\nemail_deliveries\tcomposite\t0\t2\trecipient"}).exitCode,1,"Composite unique index does not protect key alone");
assert.equal(run({indexes:"email_deliveries\talternate_name\t0\t1\tidempotency_key"}).exitCode,0,"Compatible index need not have a fixed name");
assert.equal(run().queries.length,2,"Default preflight should only query columns/indexes");
console.log("PASS - production preflight metadata contract: missing communication columns and invalid dedupe indexes rejected; compatible schema passes. Fake CLI only, no SSH/DB/migration.");
