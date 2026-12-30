const assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");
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
 const config={host:"127.0.0.1",port:3306,user:"root",password:""};
 const name="moumkas_qa_p07_"+randomUUID().replaceAll("-","");
 assert.match(name,/^moumkas_qa_p07_[a-f0-9]{32}$/);
 const admin=await mysql.createConnection(config);
 let pool,created=false;
 try{
   const tables=["leads","offers","clients","onboarding","client_portals","document_templates","lead_document_records","offer_events","automation_jobs","invoice_payments","activity_log","client_extra_services"];
   for(const table of tables)await admin.query("SELECT * FROM next_vasilismoumkas."+table+" LIMIT 0");
   try{
     await admin.query("SELECT preview_notified_at FROM next_vasilismoumkas.automation_jobs LIMIT 0");
   }catch(error){
     if(error.code==="ER_BAD_FIELD_ERROR")throw Error("Local migration 023 missing. Run node scripts/pilot-07-local-prerequisite.cjs, then rerun verification.");
     throw error;
   }
   await admin.query("CREATE DATABASE "+name+" CHARACTER SET utf8mb4");created=true;
   for(const table of tables)await admin.query("CREATE TABLE "+name+"."+table+" LIKE next_vasilismoumkas."+table);
   pool=mysql.createPool({...config,database:name,connectionLimit:4,timezone:"Z"});
   const database={getDatabase:()=>pool};
   const extras=load("extra-financials");
   const finance=load("invoice-figures",{"./extra-financials":extras});
   const pricing=load("offer-pricing",{"./invoice-figures":finance});
   const clientExtras=load("client-extras",{"@/lib/database":database,"@/lib/extra-financials":extras});
   const ledger=load("invoice-payments",{"@/lib/database":database,"./invoice-figures":finance,"@/lib/client-extras":clientExtras});
   const contracts=load("contract-templates",{"@/lib/approved-contracts":load("approved-contracts")});
   const offers=load("offers",{
     "./offer-pricing":pricing,"@/lib/database":database,
     "@/lib/automations":{cancelOfferAutomationsBySlug:async()=>{throw Error("Unexpected cancellation")},scheduleOfferFollowups:async()=>{throw Error("Unexpected scheduling")}},
     "@/lib/email-delivery":{sendInternalOfferAcceptance:async()=>{throw Error("Real notification forbidden")}},
     "@/lib/contract-templates":contracts,"@/lib/event-date-lock":load("event-date-lock")
   });
   const row=async(sql,args=[])=>(await pool.query(sql,args))[0][0];
   for(const eventType of ["wedding","baptism"])for(const language of ["en","gr"])for(const basis of ["net","legacy"]){
     const locale=language==="gr"?"el":"en";
     for(const kind of ["contract","invoice","questionnaire"]){
       await pool.execute("INSERT IGNORE INTO document_templates(id,template_key,document_type,event_type,locale,name,content) VALUES (?,?,?,?,?,'QA','{}')",[randomUUID(),eventType+"-"+locale+"-"+kind,kind,eventType,locale]);
     }
     const lead=randomUUID(),slug="qa-"+randomUUID(),key=eventType==="wedding"?"c1":"b1";
     const payload={type:eventType,lang:language,[key]:{ph:"QA selected",p:"1600"},...(basis==="net"?{pricing_basis:"net",vat_rate:24,deposit_percentage:25}:{})};
     await pool.execute("INSERT INTO leads(id,event_type,couple_names,email) VALUES (?,?,'QA family','qa@example.invalid')",[lead,eventType]);
     await pool.execute("INSERT INTO offers(slug,lead_id,event_type,language,status,payload) VALUES (?,?,?,?,'sent',?)",[slug,lead,eventType,language,JSON.stringify(payload)]);
     const input={action:"accept",name:"QA family",email:"qa@example.invalid",packageName:"QA selected"};
     await offers.respondToOffer(slug,input,{suppressNotification:true});
     const accepted=await row("SELECT status,CAST(payload AS CHAR) payload FROM offers WHERE slug=?",[slug]);
     assert.equal(accepted.status,"accepted");
     const client=await row("SELECT id FROM clients WHERE lead_id=?",[lead]);
     const invoice=await row("SELECT CAST(document_data AS CHAR) data FROM lead_document_records WHERE lead_id=? AND document_type='invoice'",[lead]);
     const data=JSON.parse(invoice.data);
     assert.equal(Number(data.total),basis==="net"?1984:1600);
     const contract=JSON.parse((await row("SELECT CAST(document_data AS CHAR) data FROM lead_document_records WHERE lead_id=? AND document_type='contract'",[lead])).data);
     if(basis==="net"){assert.equal(contract.deposit_total,"496");assert.equal(contract.remaining_net,"1200")}
     assert.equal((await row("SELECT COUNT(*) n FROM client_portals WHERE client_id=?",[client.id])).n,1);
     await assert.rejects(offers.respondToOffer(slug,input,{suppressNotification:true}),/already accepted/);
     await ledger.addInvoicePayment(client.id,{amount:350,paidAt:"2026-01-01",paymentMethod:"QA transfer"});
     const summary=await ledger.getInvoicePaymentSummary(client.id);
     assert.equal(summary.totalPaid,350);
     assert.equal(summary.balanceDue,basis==="net"?1634:1250);
     assert.equal(summary.requiredDeposit,basis==="net"?496:400);
     assert.equal(summary.figures.depositDue,basis==="net"?146:50);
     assert.equal((await row("SELECT CAST(payload AS CHAR) payload FROM offers WHERE slug=?",[slug])).payload,accepted.payload);
     assert.equal((await row("SELECT COUNT(*) n FROM clients WHERE lead_id=?",[lead])).n,1);
     assert.equal((await row("SELECT COUNT(*) n FROM invoice_payments WHERE client_id=?",[client.id])).n,1);
     console.log("PASS",eventType,language,basis,"actual acceptance, portal creation, replay guard, payment and immutable accepted payload");
   }
   for(const eventType of ["wedding","baptism"]){
     const lead=randomUUID(),slug="qa-missing-"+randomUUID();
     await pool.execute("UPDATE document_templates SET is_active=0 WHERE event_type=? AND locale='en' AND document_type='invoice'",[eventType]);
     await pool.execute("INSERT INTO leads(id,event_type,couple_names,email) VALUES (?,?,'QA missing template','qa@example.invalid')",[lead,eventType]);
     await pool.execute("INSERT INTO offers(slug,lead_id,event_type,language,status,payload) VALUES (?,?,?,'en','sent',?)",[slug,lead,eventType,JSON.stringify({pricing_basis:"net",c1:{ph:"QA",p:"1600"},b1:{ph:"QA",p:"1600"}})]);
     await assert.rejects(offers.respondToOffer(slug,{action:"accept",name:"QA",email:"qa@example.invalid",packageName:"QA"},{suppressNotification:true}),/not configured/);
     assert.equal((await row("SELECT status FROM offers WHERE slug=?",[slug])).status,"sent");
     assert.equal((await row("SELECT COUNT(*) n FROM clients WHERE lead_id=?",[lead])).n,0);
     assert.equal((await row("SELECT COUNT(*) n FROM lead_document_records WHERE lead_id=?",[lead])).n,0);
     assert.equal((await row("SELECT status FROM leads WHERE id=?",[lead])).status,"new");
     console.log("PASS",eventType,"missing-template acceptance rolls back without partial client/documents");
   }
   console.log("PASS - isolated acceptance database integration; notifications suppressed; no real emails.");
 }finally{
   if(pool)await pool.end();
   if(created){assert.match(name,/^moumkas_qa_p07_[a-f0-9]{32}$/);await admin.query("DROP DATABASE "+name);console.log("Removed isolated QA database "+name)}
   await admin.end();
 }
}
main().catch(error=>{console.error(error.stack);process.exitCode=1});
