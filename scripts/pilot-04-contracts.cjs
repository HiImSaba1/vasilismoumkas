const assert=require("node:assert/strict");
const fs=require("node:fs");
const ts=require("typescript");
function load(name,deps={}){
 const source=fs.readFileSync("src/lib/"+name+".ts","utf8");
 const exports={};
 new Function("require","exports",ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(id=>{
   if(Object.hasOwn(deps,id))return deps[id];
   if(id.startsWith("node:"))return require(id);
   throw Error("Unexpected dependency "+id);
 },exports);
 return exports;
}
const time=load("athens-time");
const api=load("pilot-communication",{"./athens-time":time});
const message={templateId:"001",locale:"el",eventType:"wedding",version:1,subject:"QA",bodyText:"Hello",headerImage:null};
const context={recipient:"qa@example.invalid",offer_version:"1",portal:"qa",origin:"https://example.invalid"};
const key=api.approvalKey(message,context);
assert.equal(key,api.approvalKey({...message},{...context}));
for(const patch of [{subject:"Changed"},{bodyText:"Changed"},{version:2},{locale:"en"},{headerImage:"/changed.webp"}]){
 assert.notEqual(key,api.approvalKey({...message,...patch},context));
}
for(const field of Object.keys(context))assert.notEqual(key,api.approvalKey(message,{...context,[field]:"changed"}));
for(const code of ["002","003"]){
 assert.equal(api.followupBlocked(code,true,"sent"),true);
 assert.equal(api.followupBlocked(code,false,"accepted"),true);
 assert.equal(api.followupBlocked(code,false,"viewed"),false);
}
assert.equal(api.canRetry("failed",1,false,null),true);
for(const status of ["sent","queued","processing"])assert.equal(api.canRetry(status,1,false,null),false);
assert.equal(api.canRetry("failed",1,true,null),false);
assert.equal(api.canRetry("failed",1,false,"Review required: changed"),false);
assert.equal(api.canRetry("failed",3,false,null),false);
const dates=api.proposedDates(new Date("2027-01-01T10:00:00Z"));
assert.equal(dates.days002,"2027-01-04 10:00:00");
assert.equal(dates.days003,"2027-01-11 10:00:00");
assert.equal(api.proposedMessages.length,11);
console.log("PASS - approval changes, retry locks, follow-up guards and proposed dates");
console.log("No database, SMTP, queue or production access exercised.");
