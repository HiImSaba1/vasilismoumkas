const assert=require("node:assert/strict");
const fs=require("node:fs");
const ts=require("typescript");
const source=fs.readFileSync("src/lib/automation-runner.ts","utf8");
const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;

async function scenario(label,options={}){
 const job={id:"qa-job",status:"scheduled",template_id:"002",job_type:"offer-followup",
   send_mode:"automatic",recipient:"qa@example.invalid",event_type:"wedding",workflow_locale:"el",
   offer_status:"sent",event_date:"2020-01-01",timeline_slug:"qa-timeline",couple_names:"QA",
   payload:null,...options.job};
 let calls=0,finalized=0,approvalChecks=0,transportPreparation=false;
 const records=new Map();
 const db={
   async query(sql){
     if(sql.startsWith("SELECT id FROM automation_jobs WHERE status="))return [[...(job.status==="scheduled"?[{id:job.id}]:[])]];
     if(sql.startsWith("SELECT j.id"))return [[{...job}]];
     if(sql.startsWith("SELECT id FROM automation_jobs WHERE id="))return [[...(job.status==="processing"?[{id:job.id}]:[])]];
     if(sql.startsWith("SELECT id,payload,template_id"))return [[...(job.status==="processing"?[{...job}]:[])]];
     throw Error("Unexpected query: "+sql);
   },
   async execute(sql,args){
     if(sql.includes("SET status='processing'")){
       const affectedRows=job.status==="scheduled"?1:0;
       if(affectedRows)job.status="processing";
       return [{affectedRows}];
     }
     for(const status of ["cancelled","failed","sent"]){
       if(sql.includes("SET status='"+status+"'")){
         if(sql.includes("AND status='processing'")&&job.status!=="processing")return [{affectedRows:0}];
         job.status=status;
         if(status==="failed")job.error=args[0];
         return [{affectedRows:1}];
       }
     }
     throw Error("Unexpected update: "+sql);
   }
 };
 const dependencies={
   "./email-composition":{resolveEmailBody:(body,values)=>body.replace(/{{\s*([a-z0-9_]+)\s*}}/gi,(match,key)=>values[key]||match)},
   "./invoice-payments":{getInvoicePaymentSummary:async()=>options.noInvoice?null:{figures:{deposit:496}}},
   "./client-email-financials":{clientEmailFinancialValues:()=>({deposit_total_amount:"496€"})},
   "server-only":{},
   "./schedule-approval":{scheduleApproval:async()=>{
     approvalChecks++;
     return options.changed||(options.lateChanged&&transportPreparation)?"changed":"approved";
   }},
   "./pilot-communication":{followupBlocked:(id,replied,status)=>["002","003"].includes(id)&&(replied||!["sent","viewed"].includes(status))},
   "@/lib/external-email":{hasExternalProposal:async()=>!!options.external,externalEmailHoldReason:"External proposal"},
   "@/lib/database":{getDatabase:()=>db},
   "@/lib/email-delivery":{
     smtpConfigured:()=>!options.disabled,
     sendTrackedEmail:async input=>{
       if(records.has(input.idempotencyKey))return records.get(input.idempotencyKey);
       transportPreparation=true;
       if(options.cancelDuringPreparation)job.status="cancelled";
       if(options.changePayloadDuringPreparation)job.payload={...job.payload,bodyText:"Changed during preparation"};
       if(input.beforeSend)await input.beforeSend();
       calls++;
       const result=options.timeout?{success:false,error:"Unknown SMTP outcome"}:{success:true,archiveSent:!options.archiveFailure};
       records.set(input.idempotencyKey,result);
       if(options.timeout)throw Error("Unknown SMTP outcome");
       return result;
     }
   },
   "@/lib/email-templates":{
     getEmailTemplate:async(id,eventType,locale)=>({id,eventType,locale,version:options.reviseDuringPreparation&&transportPreparation?2:1,isActive:!options.paused&&!(options.pauseDuringPreparation&&transportPreparation),name:"QA"}),
     renderTemplate:()=>({subject:"QA",html:"<p>QA</p>",text:"QA"}),
     renderEditedEmail:(_subject,_body,_locale,values)=>{
       if(job.template_id==="005")assert.equal(values.deposit_total_amount,"496€");
       if(job.template_id==="005")assert.ok(!_body.includes("{{"),"Worker must resolve scheduled financial placeholders");
       return {subject:"Edited",html:"<p>Edited</p>",text:"Edited"};
     }
   },
   "@/lib/automations":{
     finalizeAutomationDelivery:async()=>{finalized++},
     offerFollowupsStopped:async()=>!!options.reply,
     reconcileAutomationAfterDeliveredTemplate:async()=>{
       if(options.delivered){job.status="cancelled";return true}
       return false;
     }
   }
 };
 const exports={};
 new Function("require","exports",code)(id=>{
   if(!Object.hasOwn(dependencies,id))throw Error("Unexpected dependency "+id);
   return dependencies[id];
 },exports);
 if(options.concurrent)await Promise.all([exports.runDueAutomations(),exports.runDueAutomations()]);
 else await exports.runDueAutomations();
 assert.equal(job.status,options.expected??"sent",label);
 assert.equal(calls,options.calls??1,label+" send count");
 if(options.replay){
   job.status="scheduled";
   await exports.runDueAutomations();
   assert.equal(calls,options.calls??1,label+" replay must not contact provider again");
 }
 if(job.status==="sent")assert.ok(finalized>0);
 if(options.lateChanged)assert.equal(approvalChecks,2,"Approval must be rechecked at provider boundary");
 console.log("PASS - "+label);
}
async function main(){
 const guardedJob={template_id:"005",client_id:"qa-client",job_type:"manual-email",send_mode:"manual",payload:{approval:"approved",templateId:"005",subject:"QA",bodyText:"Deposit {{deposit_total_amount}}"}};
 await scenario("financial approval changes during preparation block handoff",{job:guardedJob,lateChanged:true,expected:"failed",calls:0});
 await scenario("template paused during preparation blocks handoff",{job:guardedJob,pauseDuringPreparation:true,expected:"failed",calls:0});
 await scenario("template revised during preparation blocks handoff",{job:guardedJob,reviseDuringPreparation:true,expected:"failed",calls:0});
 await scenario("job cancelled during preparation blocks handoff",{job:guardedJob,cancelDuringPreparation:true,expected:"cancelled",calls:0});
 await scenario("job payload edited during preparation blocks handoff",{job:guardedJob,changePayloadDuringPreparation:true,expected:"failed",calls:0});
 await scenario("005 shared financial variables reach edited renderer",{job:{template_id:"005",client_id:"qa-client",job_type:"manual-email",send_mode:"manual",payload:{approval:"approved",templateId:"005",subject:"QA",bodyText:"Deposit {{deposit_total_amount}}"}}});
 await scenario("005 missing invoice blocks delivery",{noInvoice:true,job:{template_id:"005",client_id:"qa-client",job_type:"manual-email",send_mode:"manual",payload:{templateId:"005"}},expected:"failed",calls:0});
 await scenario("automatic legacy follow-up");
 await scenario("reply stops follow-up",{reply:true,expected:"cancelled",calls:0});
 await scenario("accepted offer stops follow-up",{job:{offer_status:"accepted"},expected:"cancelled",calls:0});
 await scenario("external proposal stops follow-up",{external:true,expected:"cancelled",calls:0});
 await scenario("manual delivery already recorded",{delivered:true,expected:"cancelled",calls:0});
 await scenario("approved manual schedule",{job:{template_id:"004",job_type:"manual-email",send_mode:"manual",payload:{approval:"approved",templateId:"004",subject:"QA",bodyText:"QA",locale:"en"}}});
 await scenario("changed approval prevents delivery",{changed:true,job:{template_id:"004",job_type:"manual-email",send_mode:"manual",payload:{approval:"approved",templateId:"004"}},expected:"failed",calls:0});
 await scenario("legacy manual schedule retained",{job:{template_id:"004",job_type:"manual-email",send_mode:"manual",payload:{templateId:"004",subject:"QA",bodyText:"QA"}}});
 await scenario("010 stays inactive",{job:{template_id:"010",send_mode:"manual"},expected:"failed",calls:0});
 await scenario("paused template stops delivery",{paused:true,expected:"failed",calls:0});
 await scenario("concurrent workers claim once",{concurrent:true});
 await scenario("replay uses same delivery identity",{replay:true});
 await scenario("unknown provider outcome is failed, no replay send",{timeout:true,replay:true,expected:"failed"});
 await scenario("archive failure does not resend client mail",{archiveFailure:true,replay:true});
 await scenario("SMTP disabled does not claim queue",{disabled:true,expected:"scheduled",calls:0});
 console.log("PASS - worker orchestration integration; database and tracked delivery are stubs, no real sends.");
}
main().catch(error=>{console.error(error.stack);process.exitCode=1});
