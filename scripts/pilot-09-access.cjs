const assert=require("node:assert/strict");
const {randomUUID,randomBytes,createHmac}=require("node:crypto");
const fs=require("node:fs");
const ts=require("typescript");
const mysql=require("mysql2/promise");
function load(name,deps={}){
 const exports={};
 new Function("require","exports",ts.transpileModule(fs.readFileSync("src/lib/"+name+".ts","utf8"),{
   compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}
 }).outputText)(id=>{
   if(id==="server-only")return {};
   if(id.startsWith("node:"))return require(id);
   if(!Object.hasOwn(deps,id))throw Error("Unexpected dependency "+id);
   return deps[id];
 },exports);
 return exports;
}
async function main(){
 process.env.ADMIN_SESSION_SECRET=randomBytes(48).toString("hex");
 let cookie;
 const auth=load("admin-auth",{"next/headers":{cookies:async()=>({get:()=>cookie?{value:cookie}:undefined})}});
 const token=auth.createAdminSessionToken();
 assert.equal(auth.verifyAdminSessionToken(token),true);
 const expired=String(Math.floor(Date.now()/1000)-10);
 const expiredToken=expired+"."+createHmac("sha256",process.env.ADMIN_SESSION_SECRET).update("moumkas-admin:"+expired).digest("base64url");
 for(const invalid of [undefined,"",token+".extra","x.y",expiredToken,token.slice(0,-2)+"!!"]){
   assert.equal(auth.verifyAdminSessionToken(invalid),false);
   cookie=invalid;await assert.rejects(auth.requireAdmin(),/Unauthorized/);
 }
 cookie=token;await auth.requireAdmin();
 process.env.ADMIN_SESSION_SECRET=randomBytes(48).toString("hex");
 assert.equal(auth.verifyAdminSessionToken(token),false);
 console.log("PASS - actual session token verification and requireAdmin; missing, malformed, tampered, expired and rotated secret");
 const config={host:"127.0.0.1",port:3306,user:"root",password:""};
 const name="moumkas_qa_p09_"+randomUUID().replaceAll("-","");
 assert.match(name,/^moumkas_qa_p09_[a-f0-9]{32}$/);
 const admin=await mysql.createConnection(config);
 let pool,created=false;
 try{
   const tables=["clients","leads","offers","client_portals","lead_document_records","documents","questionnaires","client_extra_services","client_team_assignments","collaborators","timelines"];
   for(const table of tables)await admin.query("SELECT * FROM next_vasilismoumkas."+table+" LIMIT 0");
   await admin.query("CREATE DATABASE "+name+" CHARACTER SET utf8mb4");created=true;
   for(const table of tables)await admin.query("CREATE TABLE "+name+"."+table+" LIKE next_vasilismoumkas."+table);
   pool=mysql.createPool({...config,database:name,connectionLimit:4});
   const database={getDatabase:()=>pool};
   const extras=load("client-extras",{"@/lib/database":database,"@/lib/extra-financials":load("extra-financials")});
   const team=load("coverage-team",{"@/lib/database":database});
   const contracts=load("contract-templates",{"@/lib/approved-contracts":load("approved-contracts")});
   const forbidden=async()=>{throw Error("Unexpected notification or questionnaire mutation")};
   const portal=load("client-portals",{
     "@/lib/database":database,"@/lib/contract-templates":contracts,
     "@/lib/email-delivery":{sendInternalWorkflowNotification:forbidden},
     "@/lib/questionnaire-answer-editing":{submitNativeQuestionnaireAnswers:forbidden,submitLegacyQuestionnaireAnswers:forbidden},
     "@/lib/portal-url":load("portal-url"),"@/lib/client-extras":extras,"@/lib/coverage-team":team
   });
   const fixtures=[];
   for(const event of ["wedding","baptism"]){
     const client=randomUUID(),lead=randomUUID(),slug="QA-"+randomBytes(20).toString("hex");
     await pool.execute("INSERT INTO leads(id,event_type,couple_names) VALUES (?,?,'QA')",[lead,event]);
     await pool.execute("INSERT INTO clients(id,lead_id,event_type,couple_names) VALUES (?,?,?,'QA')",[client,lead,event]);
     await pool.execute("INSERT INTO client_portals(id,client_id,public_slug,status) VALUES (?,?,?,'active')",[randomUUID(),client,slug]);
     await pool.execute("INSERT INTO lead_document_records(id,lead_id,document_type,template_key,document_data) VALUES (?,?,'invoice','qa',?)",[randomUUID(),lead,JSON.stringify({client_marker:client})]);
     fixtures.push({client,slug});
     const result=await portal.getPortalBySlug(slug);
     assert.equal(result.clientId,client);
     assert.equal(result.documents.find(d=>d.type==="invoice").data.client_marker,client);
     assert.equal((await portal.getPortalBySlug(encodeURIComponent(slug))).clientId,client);
     for(const invalid of [slug.toLowerCase(),slug+"-wrong","missing-token"]){
       assert.equal(await portal.getPortalBySlug(invalid),null);
     }
     console.log("PASS",event,"actual active-token lookup, exact case and client-scoped documents");
   }
   assert.notEqual(fixtures[0].client,fixtures[1].client);
   for(const {client,slug} of fixtures){
     await pool.execute("UPDATE client_portals SET status='revoked' WHERE client_id=?",[client]);
     assert.equal(await portal.getPortalBySlug(slug),null);
     await pool.execute("UPDATE client_portals SET status='active',public_slug=? WHERE client_id=?",[slug+"-rotated",client]);
     assert.equal(await portal.getPortalBySlug(slug),null);
     assert.equal((await portal.getPortalBySlug(slug+"-rotated")).clientId,client);
     console.log("PASS - actual DB revocation and token replacement invalidate old link");
   }
   console.log("PASS - real auth logic and isolated token lookup; no email or production access.");
 }finally{
   if(pool)await pool.end();
   if(created){assert.match(name,/^moumkas_qa_p09_[a-f0-9]{32}$/);await admin.query("DROP DATABASE "+name);console.log("Removed isolated QA database "+name)}
   await admin.end();
 }
}
main().catch(error=>{console.error(error.stack);process.exitCode=1});
