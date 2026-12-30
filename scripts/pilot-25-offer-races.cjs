const assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");
const fs=require("node:fs");
const ts=require("typescript");
const mysql=require("mysql2/promise");
function load(name,deps={}){
 const exports={};
 new Function("require","exports",ts.transpileModule(fs.readFileSync("src/lib/"+name+".ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText)(id=>{
   if(id==="server-only")return {};
   if(id.startsWith("node:"))return require(id);
   if(!Object.hasOwn(deps,id))throw Error("Unexpected dependency "+id);
   return deps[id];
 },exports);
 return exports;
}
const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}};
async function bounded(promise){
 let timer;
 try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("QA barrier timeout")),15000)})])}
 finally{clearTimeout(timer)}
}
async function main(){
 const config={host:"127.0.0.1",port:3306,user:"root",password:""};
 const name="moumkas_qa_p25_"+randomUUID().replaceAll("-","");
 assert.match(name,/^moumkas_qa_p25_[a-f0-9]{32}$/);
 const admin=await mysql.createConnection(config);let pool,created=false;
 try{
   const tables=["leads","offers","clients","onboarding","client_portals","document_templates","lead_document_records","offer_events","automation_jobs","email_deliveries"];
   for(const table of tables)await admin.query("SELECT * FROM next_vasilismoumkas."+table+" LIMIT 0");
   await admin.query("CREATE DATABASE "+name+" CHARACTER SET utf8mb4");created=true;
   for(const table of tables)await admin.query("CREATE TABLE "+name+"."+table+" LIKE next_vasilismoumkas."+table);
   pool=mysql.createPool({...config,database:name,connectionLimit:6,timezone:"Z"});
   const extras=load("extra-financials");
   const finance=load("invoice-figures",{"./extra-financials":extras});
   const pricing=load("offer-pricing",{"./invoice-figures":finance});
   const contracts=load("contract-templates",{"@/lib/approved-contracts":load("approved-contracts")});
   const row=async(sql,args=[])=>(await pool.query(sql,args))[0][0];
   function moduleFor(hooks={},sideEffects={scheduled:0}){
     const wrap=connection=>new Proxy(connection,{get(target,key){
       if(key==="query")return async(sql,args)=>{
         const offerRead=sql.startsWith("SELECT * FROM offers WHERE slug=?");
         if(offerRead&&hooks.requireLock)assert.match(sql,/FOR UPDATE/,"Offer state must be read under row lock");
         const pending=target.query(sql,args);
         if(offerRead)hooks.issued?.();
         const result=await pending;
         if(offerRead&&hooks.locked)await hooks.locked();
         return result;
       };
       if(key==="execute"&&hooks.failAudit)return async(sql,args)=>{
         if(sql.startsWith("INSERT INTO offer_events"))throw Error("QA audit failure");
         return target.execute(sql,args);
       };
       const value=Reflect.get(target,key);return typeof value==="function"?value.bind(target):value;
     }});
     const database={getDatabase:()=>({
       query:wrap(pool).query,
       execute:pool.execute.bind(pool),
       getConnection:async()=>{
         const connection=await pool.getConnection();
         await connection.query("SET SESSION innodb_lock_wait_timeout=5");
         return wrap(connection);
       }
     })};
     return load("offers",{"./offer-pricing":pricing,"@/lib/database":database,
       "@/lib/automations":{cancelOfferAutomationsBySlug:async()=>{throw Error("Unexpected cancellation")},scheduleOfferFollowups:async()=>{sideEffects.scheduled++}},
       "@/lib/email-delivery":{sendInternalOfferAcceptance:async()=>{throw Error("Real notifications forbidden")}},
       "@/lib/contract-templates":contracts,"@/lib/event-date-lock":load("event-date-lock")});
   }
   for(const eventType of ["wedding","baptism"]){
     for(const kind of ["contract","invoice","questionnaire"])await pool.execute("INSERT INTO document_templates(id,template_key,document_type,event_type,locale,name,content) VALUES (?,?,?,?,'en','QA','{}')",[randomUUID(),eventType+"-qa-"+kind,kind,eventType]);
     const payload=(price="1600")=>({type:eventType,lang:"en",pricing_basis:"net",vat_rate:24,deposit_percentage:25,...Object.fromEntries((eventType==="wedding"?["c1","c2","c3"]:["b1","b2"]).map((key,i)=>[key,{ph:i===0?"QA selected":"QA other "+i,p:price}]))});
     const seed=async(status,leadStatus="qualified")=>{
       const lead=randomUUID(),slug="qa25-"+randomUUID();
       await pool.execute("INSERT INTO leads(id,event_type,couple_names,email,status) VALUES (?,?,'QA family','qa@example.invalid',?)",[lead,eventType,leadStatus]);
       await pool.execute("INSERT INTO offers(slug,lead_id,event_type,language,status,payload) VALUES (?,?,?,'en',?,?)",[slug,lead,eventType,status,JSON.stringify(payload())]);
       const offer=await row("SELECT id FROM offers WHERE slug=?",[slug]);return {lead,slug,id:offer.id};
     };
     const snapshot=async x=>({
       offer:await row("SELECT status,CAST(payload AS CHAR) payload,sent_at,expires_at,accepted_at FROM offers WHERE id=?",[x.id]),
       lead:await row("SELECT status FROM leads WHERE id=?",[x.lead]),
       events:(await row("SELECT COUNT(*) n FROM offer_events WHERE offer_id=?",[x.id])).n
     });
     const input={action:"accept",name:"QA family",email:"qa@example.invalid",packageName:"QA selected"};
     const accept=(api,x)=>api.respondToOffer(x.slug,input,{suppressNotification:true});
     const normal=moduleFor({requireLock:true});
     for(const status of ["draft","revoked"]){
       const x=await seed(status);await normal.updateOffer(x.slug,payload("1900"));
       assert.equal(JSON.parse((await snapshot(x)).offer.payload)[eventType==="wedding"?"c1":"b1"].p,"1900");
       assert.equal((await snapshot(x)).events,1);
     }
     for(const status of ["accepted","rejected","expired","sent","viewed"]){
       const x=await seed(status),before=await snapshot(x);
       await assert.rejects(normal.updateOffer(x.slug,payload("1900")),/revised private link/);
       assert.deepEqual(await snapshot(x),before);
     }
     for(const status of ["draft","sent","viewed"]){
       const x=await seed(status);await normal.markOfferSent(x.slug);
       const first=await snapshot(x);assert.equal(first.offer.status,"sent");assert.equal(first.lead.status,"offer-sent");
       assert.equal((first.offer.expires_at-first.offer.sent_at)/86400000,30);
       await normal.markOfferSent(x.slug);
       const second=await snapshot(x);assert.deepEqual(second.offer,first.offer,"Repeat marking preserves original date/expiry/payload");
     }
     for(const status of ["accepted","rejected","expired","revoked"]){
       const x=await seed(status),before=await snapshot(x),effects={scheduled:0};
       await assert.rejects(moduleFor({requireLock:true},effects).markOfferSent(x.slug),/cannot be marked as sent/);
       assert.deepEqual(await snapshot(x),before);assert.equal(effects.scheduled,0);
     }
     for(const leadStatus of ["converted","accepted","completed","lost"]){
       const x=await seed("sent",leadStatus);await normal.markOfferSent(x.slug);
       assert.equal((await snapshot(x)).lead.status,leadStatus,"Terminal lead status must survive marking sent");
     }
     const historical=await seed("draft");
     await pool.execute("INSERT INTO email_deliveries(id,template_id,offer_id,recipient,rendered_subject,status,sent_at) VALUES (?,'001',?,'qa@example.invalid','QA history','sent','2026-01-01 10:00:00')",[randomUUID(),historical.id]);
     await normal.markOfferSent(historical.slug);
     const historicalDates=await row("SELECT DATE_FORMAT(sent_at,'%Y-%m-%d %H:%i:%s') sent,DATE_FORMAT(expires_at,'%Y-%m-%d %H:%i:%s') expires FROM offers WHERE id=?",[historical.id]);
     assert.equal(historicalDates.sent,"2026-01-01 10:00:00");assert.equal(historicalDates.expires,"2026-01-31 10:00:00");
     for(const method of ["updateOffer","markOfferSent"]){
       const x=await seed("draft"),before=await snapshot(x),effects={scheduled:0};
       const failing=moduleFor({requireLock:true,failAudit:true},effects);
       await assert.rejects(method==="updateOffer"?failing.updateOffer(x.slug,payload("1900")):failing.markOfferSent(x.slug),/QA audit failure/);
       assert.deepEqual(await snapshot(x),before,"Audit failure rolls back offer and lead changes");assert.equal(effects.scheduled,0);
     }
     console.log("PASS",eventType,"normal edit/sent paths, terminal states, date preservation and audit rollback");
     for(const loserMethod of ["updateOffer","markOfferSent"]){
       const x=await seed("sent"),locked=deferred(),resume=deferred(),issued=deferred(),effects={scheduled:0};
       const winner=moduleFor({requireLock:true,locked:async()=>{locked.resolve();await resume.promise}});
       const loser=moduleFor({requireLock:true,issued:()=>issued.resolve()},effects);
       const accepting=accept(winner,x);
       let attempted;
       try{
         await bounded(Promise.race([locked.promise,accepting.then(()=>{throw Error("Acceptance completed before barrier")})]));
         attempted=(loserMethod==="updateOffer"?loser.updateOffer(x.slug,payload("1900")):loser.markOfferSent(x.slug)).then(()=>({ok:true}),error=>({ok:false,error}));
         await bounded(Promise.race([issued.promise,attempted.then(()=>{throw Error("Loser ended before lock request")})]));
       }finally{resume.resolve()}
       await accepting;
       const result=await attempted;assert.equal(result.ok,false);assert.match(result.error.message,/revised private link|cannot be marked as sent/);
       const final=await snapshot(x);assert.equal(final.offer.status,"accepted");assert.equal(final.lead.status,"converted");assert.equal(final.events,1);
       assert.equal(effects.scheduled,0);
       assert.equal(JSON.parse(final.offer.payload)[eventType==="wedding"?"c1":"b1"].p,"1600");
       assert.equal((await row("SELECT COUNT(*) n FROM clients WHERE lead_id=?",[x.lead])).n,1);
       console.log("PASS",eventType,"acceptance holds row; concurrent",loserMethod,"rejects without state/payload/audit side effects");
     }
     for(const firstMethod of ["updateOffer","markOfferSent"]){
       const x=await seed("draft"),locked=deferred(),resume=deferred(),issued=deferred();
       const first=moduleFor({requireLock:true,locked:async()=>{locked.resolve();await resume.promise}});
       const second=moduleFor({requireLock:true,issued:()=>issued.resolve()});
       const pending=firstMethod==="updateOffer"?first.updateOffer(x.slug,payload("1900")):first.markOfferSent(x.slug);
       let next;
       try{
         await bounded(Promise.race([locked.promise,pending.then(()=>{throw Error("Writer completed before barrier")})]));
         // Editing commits before sending; marking sent commits before acceptance.
         next=firstMethod==="updateOffer"?second.markOfferSent(x.slug):accept(second,x);
         next.catch(()=>{});
         await bounded(Promise.race([issued.promise,next.then(()=>{throw Error("Second writer completed before lock request")})]));
       }finally{resume.resolve()}
       await Promise.all([pending,next]);
       if(firstMethod==="updateOffer")await accept(normal,x);
       const final=await snapshot(x);assert.equal(final.offer.status,"accepted");assert.equal(final.lead.status,"converted");
       const expected=firstMethod==="updateOffer"?"1900":"1600";
       assert.equal(JSON.parse(final.offer.payload)[eventType==="wedding"?"c1":"b1"].p,expected);
       const invoice=await row("SELECT CAST(document_data AS CHAR) data FROM lead_document_records WHERE lead_id=? AND document_type='invoice'",[x.lead]);
       assert.equal(Number(JSON.parse(invoice.data).total),Number(expected)*1.24,"Acceptance documents must use the committed NET offer version");
       assert.equal(final.events,firstMethod==="updateOffer"?3:2);
       console.log("PASS",eventType,firstMethod,"wins row first; later transition/acceptance sees committed version");
     }
   }
   console.log("PASS - Pilot25 actual isolated offer transitions; no real emails, notifications, queue execution or production access.");
 }finally{
   if(pool)await pool.end();
   if(created){assert.match(name,/^moumkas_qa_p25_[a-f0-9]{32}$/);await admin.query("DROP DATABASE "+name);console.log("Removed isolated QA database "+name+"; CRM records unchanged.")}
   await admin.end();
 }
}
main().catch(error=>{console.error(error.stack);process.exitCode=1});
