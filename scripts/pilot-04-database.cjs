const assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");
const fs=require("node:fs");
const ts=require("typescript");
const mysql=require("mysql2/promise");
function load(name,deps={}){
 const source=fs.readFileSync(__dirname+"/../src/lib/"+name+".ts","utf8");
 const exports={};
 new Function("require","exports",ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText)(id=>{
   if(id==="server-only")return {};
   if(id.startsWith("node:"))return require(id);
   if(!Object.hasOwn(deps,id))throw Error("Unexpected dependency "+id);
   return deps[id];
 },exports);
 return exports;
}
async function main(){
 // Fixed localhost endpoint; never reads an environment file or production credentials.
 const config={host:"127.0.0.1",port:3306,user:"root",password:""};
 const name="moumkas_qa_p04_"+randomUUID().replaceAll("-","");
 assert.match(name,/^moumkas_qa_p04_[a-f0-9]{32}$/);
 const admin=await mysql.createConnection(config);
 let pool,created=false;
 try{
   const tables=["leads","clients","offers","client_portals","timelines","automation_jobs","email_deliveries","activity_log","lead_document_records","client_extra_services"];
   for(const table of tables)await admin.query("SELECT * FROM next_vasilismoumkas."+table+" LIMIT 0");
   try{
     await admin.query("SELECT send_mode,timezone,preview_notified_at FROM next_vasilismoumkas.automation_jobs LIMIT 0");
   }catch(error){
     if(error.code==="ER_BAD_FIELD_ERROR")throw Error("Local queue schema incomplete. Run node scripts/pilot-11-local-prerequisite.cjs (025 columns) and, if needed, node scripts/pilot-07-local-prerequisite.cjs (023 preview column).");
     throw error;
   }
   await admin.query("CREATE DATABASE "+name+" CHARACTER SET utf8mb4");
   created=true;
   for(const table of tables)await admin.query("CREATE TABLE "+name+"."+table+" LIKE next_vasilismoumkas."+table);
   pool=mysql.createPool({...config,database:name,connectionLimit:4});
   const database={getDatabase:()=>pool};
   const time=load("athens-time");
   const policy=load("pilot-communication",{"./athens-time":time});
   const approval=load("schedule-approval",{"./database":database,"./pilot-communication":policy});
   let calls=0,mode="success",mimeHook=null;
   const transport={createTransport:()=>({sendMail:async()=>{
     calls++;
     if(mode==="timeout")throw Error("QA ambiguous timeout after simulated acceptance");
     return {messageId:"qa-"+randomUUID()};
   }})};
   const external={hasExternalProposal:async()=>false,externalEmailHoldReason:"QA external"};
   const delivery=load("email-delivery",{
     "./external-email":external,"./email-inline-assets":{inlineEmailBrandAssets:async html=>{if(mimeHook)await mimeHook();return {html,attachments:[]}}},
     "./email-composition":{assertRenderedEmail:()=>{}},
     nodemailer:transport,"@/lib/database":database
   });
   // Synthetic values only; nodemailer is replaced, and cannot open a socket.
   process.env.SMTP_HOST="smtp.example.invalid";
   process.env.SMTP_USERNAME="qa@example.invalid";
   process.env.SMTP_PASSWORD="synthetic";
   process.env.SMTP_FROM_EMAIL="qa@example.invalid";
   process.env.INTERNAL_NOTIFICATION_EMAIL="qa@example.invalid";
   const jobs=load("automations",{
     "./schedule-approval":approval,"./pilot-communication":policy,
     "./followup-settings":{getFollowupSettings:async()=>({days002:2,days003:6})},
     "./athens-time":time,"@/lib/external-email":external,"@/lib/database":database,
     "@/lib/email-delivery":{sendAutomationPreviewNotification:async()=>{throw Error("Unexpected notification")}},
     "@/lib/workflow-template-registry":{automaticTemplateIds:["002","003","007","009"]}
   });
   const row=async(sql,args=[])=>(await pool.query(sql,args))[0][0];
   for(const eventType of ["wedding","baptism"]){
     const leadId=randomUUID(),clientId=randomUUID();
     await pool.execute("INSERT INTO leads(id,event_type,couple_names,email,status) VALUES (?,?,?,'qa@example.invalid','qualified')",[leadId,eventType,"QA "+eventType]);
     await pool.execute("INSERT INTO clients(id,lead_id,event_type,couple_names,email) VALUES (?,?,?,?,'qa@example.invalid')",[clientId,leadId,eventType,"QA "+eventType]);
     const input={leadId,clientId,templateId:"004",locale:"el",eventType,version:1,recipient:"qa@example.invalid",subject:"QA",bodyText:"QA body",scheduledFor:"2099-01-01 10:00:00"};
     await jobs.scheduleManualEmail(input);
     let job=await row("SELECT * FROM automation_jobs WHERE client_id=?",[clientId]);
     const saved=typeof job.payload==="string"?JSON.parse(job.payload):job.payload;
     assert.equal(saved.approval,await approval.scheduleApproval(input,input,input.recipient));
     const invoiceId=randomUUID();
     await pool.execute("INSERT INTO lead_document_records(id,lead_id,document_type,template_key,document_data) VALUES (?,?,'invoice','qa',?)",[invoiceId,leadId,JSON.stringify({total:"1984",deposit_total:"496",pricing_basis:"net"})]);
     const invoiceApproval=await approval.scheduleApproval(input,input,input.recipient);
     assert.notEqual(saved.approval,invoiceApproval,"Creating invoice invalidates prior approval");
     await pool.execute("UPDATE lead_document_records SET document_data=JSON_SET(document_data,'$.total','2480') WHERE id=?",[invoiceId]);
     assert.notEqual(invoiceApproval,await approval.scheduleApproval(input,input,input.recipient),"Invoice amount revision invalidates approval");
     console.log("PASS",eventType,"invoice creation and financial revision invalidate actual persisted approval context");
     const extraId=randomUUID();
     const baseApproval=await approval.scheduleApproval(input,input,input.recipient);
     await pool.execute("INSERT INTO client_extra_services(id,client_id,title_el,title_en,unit_price,status,created_by,updated_by) VALUES (?,?,'QA','QA',100,'proposed','QA','QA')",[extraId,clientId]);
     assert.equal(baseApproval,await approval.scheduleApproval(input,input,input.recipient));
     await pool.execute("UPDATE client_extra_services SET status='agreed' WHERE id=?",[extraId]);
     const agreedApproval=await approval.scheduleApproval(input,input,input.recipient);
     assert.notEqual(baseApproval,agreedApproval);
     await pool.execute("UPDATE client_extra_services SET unit_price=200 WHERE id=?",[extraId]);
     assert.notEqual(agreedApproval,await approval.scheduleApproval(input,input,input.recipient));
     await pool.execute("UPDATE client_extra_services SET status='cancelled' WHERE id=?",[extraId]);
     assert.equal(baseApproval,await approval.scheduleApproval(input,input,input.recipient));
     console.log("PASS",eventType,"only agreed extras affect approval; price edits and cancellation invalidate approved context");
     await pool.execute("UPDATE clients SET couple_names='Changed QA' WHERE id=?",[clientId]);
     assert.notEqual(saved.approval,await approval.scheduleApproval(input,input,input.recipient));
     await jobs.scheduleManualEmail({...input,bodyText:"Reapproved"});
     job=await row("SELECT * FROM automation_jobs WHERE client_id=?",[clientId]);
     const claims=await Promise.all([1,2].map(()=>pool.execute("UPDATE automation_jobs SET status='processing',attempts=attempts+1 WHERE id=? AND status='scheduled'",[job.id])));
     assert.equal(claims.reduce((n,[r])=>n+r.affectedRows,0),1);
     await assert.rejects(jobs.scheduleManualEmail(input),/Review required/);
     const request={templateId:"004",leadId,clientId,recipient:"qa@example.invalid",subject:"QA",html:"<p>QA</p>",text:"QA",idempotencyKey:job.id};
     const before=calls;
     const results=await Promise.all([delivery.sendTrackedEmail(request),delivery.sendTrackedEmail(request)]);
     assert.equal(calls-before,1,"Expected one stub SMTP call; delivery results: "+JSON.stringify(results));
     assert.equal(results.filter(r=>!r.duplicate).length,1);
     assert.equal((await row("SELECT COUNT(*) n FROM email_deliveries WHERE idempotency_key=?",[job.id])).n,1);
     assert.equal((await delivery.sendTrackedEmail(request)).success,true);
     assert.equal(calls-before,1);
     await pool.execute("UPDATE automation_jobs SET status='failed' WHERE id=?",[job.id]);
     await jobs.retryAutomationJob(job.id);
     assert.equal((await row("SELECT status FROM automation_jobs WHERE id=?",[job.id])).status,"failed");
     await assert.rejects(jobs.scheduleManualEmail(input),/Review required/);
     console.log("PASS",eventType,"approval persistence, single claim, concurrent delivery identity, replay and retry lock");
     mode="timeout";
     const timeout={...request,idempotencyKey:randomUUID()};
     const count=calls;
     assert.equal((await delivery.sendTrackedEmail(timeout)).success,false);
     assert.equal((await delivery.sendTrackedEmail(timeout)).duplicate,true);
     assert.equal(calls-count,1);
     assert.equal((await row("SELECT status FROM email_deliveries WHERE idempotency_key=?",[timeout.idempotencyKey])).status,"failed");
     mode="success";
     const queued={...request,idempotencyKey:randomUUID()};
     await pool.execute("INSERT INTO email_deliveries(id,template_id,recipient,rendered_subject,idempotency_key,status) VALUES (?,'004','qa@example.invalid','QA',?,'queued')",[randomUUID(),queued.idempotencyKey]);
     const noSend=calls;
     assert.equal((await delivery.sendTrackedEmail(queued)).duplicate,true);
     assert.equal(calls,noSend);
     await pool.execute("UPDATE automation_jobs SET last_error='Review required: changed',attempts=1 WHERE id=?",[job.id]);
     await jobs.retryAutomationJob(job.id);
     assert.equal((await row("SELECT status FROM automation_jobs WHERE id=?",[job.id])).status,"failed");
     console.log("PASS",eventType,"unknown outcome persisted; failed and queued replays never send again");
     const retryId=randomUUID();
     await pool.execute("INSERT INTO automation_jobs(id,job_key,job_type,template_id,status,scheduled_for,attempts) VALUES (?,?,'manual-email','004','failed',CURRENT_TIMESTAMP,1)",[retryId,"qa-retry-"+retryId]);
     await jobs.retryAutomationJob(retryId);
     assert.equal((await row("SELECT status FROM automation_jobs WHERE id=?",[retryId])).status,"scheduled");
     await pool.execute("UPDATE automation_jobs SET status='failed',attempts=3 WHERE id=?",[retryId]);
     await jobs.retryAutomationJob(retryId);
     assert.equal((await row("SELECT status FROM automation_jobs WHERE id=?",[retryId])).status,"failed");
     console.log("PASS",eventType,"clean failure can retry; maximum attempts remain locked");
     // Pause the real tracked-delivery implementation after its durable claim
     // but before provider handoff. Mutate the isolated DB from another pool
     // operation, then release the barrier. No timers and no real transport.
     for(const change of ["none","invoice","extra","cancel"]){
       await pool.execute("UPDATE automation_jobs SET status='processing' WHERE id=?",[job.id]);
       await pool.execute("UPDATE client_extra_services SET status='agreed' WHERE id=?",[extraId]);
       const approved=await approval.scheduleApproval(input,input,input.recipient);
       let entered,release;
       const prepared=new Promise(resolve=>{entered=resolve});
       const resume=new Promise(resolve=>{release=resolve});
       mimeHook=async()=>{entered();await resume};
       let guardCalls=0;
       const guarded={...request,idempotencyKey:randomUUID(),beforeSend:async()=>{
         guardCalls++;
         assert.equal((await row("SELECT status FROM automation_jobs WHERE id=?",[job.id])).status,"processing","Review required: cancelled before handoff");
         assert.equal(await approval.scheduleApproval(input,input,input.recipient),approved,"Review required: financial approval changed before handoff");
       }};
       const prior=calls;
       const pending=delivery.sendTrackedEmail(guarded);
       // A broken delivery must reject the barrier wait rather than hang.
       await Promise.race([prepared,pending.then(()=>{throw Error("Delivery ended before preparation barrier")})]);
       let mutationError;
       try{
         const replay=await delivery.sendTrackedEmail(guarded);
         assert.equal(replay.duplicate,true);
         assert.equal(calls,prior,"Queued replay must not contact stub provider");
         if(change==="invoice")await pool.execute("UPDATE lead_document_records SET document_data=JSON_SET(document_data,'$.total','3100') WHERE id=?",[invoiceId]);
         if(change==="extra")await pool.execute("UPDATE client_extra_services SET unit_price=unit_price+25 WHERE id=?",[extraId]);
         if(change==="cancel")await pool.execute("UPDATE automation_jobs SET status='cancelled' WHERE id=?",[job.id]);
       }catch(error){mutationError=error}finally{release()}
       const result=await pending;
       mimeHook=null;
       if(mutationError)throw mutationError;
       assert.equal(guardCalls,1,"Only the delivery owner evaluates the handoff guard");
       assert.equal(result.success,change==="none");
       assert.equal(calls-prior,change==="none"?1:0,"Changed context must make zero provider calls");
       const stored=await row("SELECT status,failure_reason FROM email_deliveries WHERE idempotency_key=?",[guarded.idempotencyKey]);
       assert.equal(stored.status,change==="none"?"sent":"failed");
       if(change!=="none")assert.match(stored.failure_reason,/Review required/);
       await delivery.sendTrackedEmail(guarded);
       assert.equal(calls-prior,change==="none"?1:0,"Replay cannot hand off again");
       console.log("PASS",eventType,"barrier handoff",change,"actual isolated DB + tracked delivery; replay suppressed");
     }
   }
   console.log("PASS - isolated local database integration; SMTP stub only, no real email.");
 }finally{
   if(pool)await pool.end();
   if(created){
     // Only the freshly created random QA schema is ever eligible for cleanup.
     assert.match(name,/^moumkas_qa_p04_[a-f0-9]{32}$/);
     await admin.query("DROP DATABASE "+name);
     console.log("Removed isolated QA database "+name+"; CRM records unchanged.");
   }
   await admin.end();
 }
}
main().catch(error=>{console.error(error.stack);process.exitCode=1});
