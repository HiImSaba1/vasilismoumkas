const assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const mysql=require("mysql2/promise");
async function main(){
 const config={host:"127.0.0.1",port:3306,user:"root",password:""};
 const name="moumkas_qa_p14_"+randomUUID().replaceAll("-","");
 const admin=await mysql.createConnection(config);let pool,created=false;
 try{
   const tables=["clients","leads","offers","lead_document_records","invoice_payments","client_extra_services"];
   for(const table of tables)await admin.query("SELECT * FROM next_vasilismoumkas."+table+" LIMIT 0");
   assert.match(name,/^moumkas_qa_p14_[a-f0-9]{32}$/);
   await admin.query("CREATE DATABASE "+name+" CHARACTER SET utf8mb4");created=true;
   for(const table of tables)await admin.query("CREATE TABLE "+name+"."+table+" LIKE next_vasilismoumkas."+table);
   pool=mysql.createPool({...config,database:name,connectionLimit:3,timezone:"Z"});
   const cache={};
   const allowed=new Set(["invoice-payments","invoice-figures","extra-financials","client-extras","client-email-financials","email-templates","email-composition","approved-email-layout","email-renderer","structured-email-renderer"]);
   function load(module){
     if(cache[module])return cache[module];
     if(!allowed.has(module))throw Error("Forbidden module "+module);
     const exports={};cache[module]=exports;
     new Function("require","exports",ts.transpileModule(fs.readFileSync("src/lib/"+module+".ts","utf8"),{
       compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}
     }).outputText)(id=>{
       if(id==="server-only")return {};
       if(id.startsWith("node:"))return require(id);
       if(id==="zod")return require("zod");
       if(id==="@/lib/database")return {getDatabase:()=>pool};
       if(id.startsWith("@/lib/"))return load(id.slice(6));
       if(id.startsWith("./"))return load(id.slice(2));
       throw Error("Forbidden dependency "+id);
     },exports);return exports;
   }
   const ledger=load("invoice-payments"),financial=load("client-email-financials"),templates=load("email-templates");
   const output="artifacts/verification/pilot-14";fs.mkdirSync(output,{recursive:true});
   for(const event of ["wedding","baptism"])for(const locale of ["el","en"]){
     // Read only approved-source template rows, never operational client data.
     const [rows]=await admin.query("SELECT * FROM next_vasilismoumkas.email_template_variants WHERE template_id='005' AND event_type=? AND locale=?",[event,locale]);
     assert.equal(rows.length,1,"Need one actual stored005 variant per event/language");
     const source=rows[0];
     const client=randomUUID(),lead=randomUUID(),doc=randomUUID();
     await pool.execute("INSERT INTO leads(id,event_type,couple_names) VALUES (?,?,'QA family')",[lead,event]);
     await pool.execute("INSERT INTO clients(id,lead_id,event_type,couple_names) VALUES (?,?,?,'QA family')",[client,lead,event]);
     await pool.execute("INSERT INTO lead_document_records(id,lead_id,document_type,template_key,document_data) VALUES (?,?,'invoice','qa',?)",[doc,lead,JSON.stringify({pricing_basis:"net",manual_total:"1600",total:"1984",vat_rate:"24",deposit_percentage:"25"})]);
     await pool.execute("INSERT INTO invoice_payments(id,client_id,invoice_document_id,amount,paid_at) VALUES (?,?,?,350,CURRENT_DATE)",[randomUUID(),client,doc]);
     await pool.execute("INSERT INTO client_extra_services(id,client_id,title_el,title_en,unit_price,vat_rate,price_includes_vat,status,created_by,updated_by) VALUES (?,?,'QA','QA',100,13,0,'agreed','QA','QA')",[randomUUID(),client]);
     const summary=await ledger.getInvoicePaymentSummary(client);
     assert.equal(summary.invoiceTotal,2097);assert.equal(summary.balanceDue,1747);assert.equal(summary.requiredDeposit,496);
     const values={...financial.clientEmailFinancialValues(summary.figures),couple_names:"QA family",parents_names:"QA family",child_name:"QA child",first_name:"QA",event_date:"01/01/2027",wedding_date:"01/01/2027",ceremony_location:"QA venue",reception_location:"QA venue",portal_url:"https://example.invalid/portal/qa",questionnaire_url:"https://example.invalid/portal/qa?tab=questionnaire",agreement_url:"https://example.invalid/portal/qa?tab=contract",invoice_url:"https://example.invalid/portal/qa?tab=invoice",offer_url:"https://example.invalid/offer/qa",timeline_url:"https://example.invalid/timeline/qa",email_event_type:event};
     const template={id:"005",eventType:event,locale,name:source.name,purpose:source.purpose??"",subject:source.subject,bodyText:source.body_text,bodyHtml:source.body_html,headerImage:source.header_image,allowedPlaceholders:typeof source.allowed_placeholders==="string"?JSON.parse(source.allowed_placeholders):source.allowed_placeholders,triggerDescription:"QA",isActive:true,version:source.version,updatedAt:"QA"};
     const adjusted=financial.withClientFinancialParagraph(template);
     const composition=load("email-composition");
     const adjustedContent=composition.readEmailComposition(adjusted.bodyText);
     const introduction=adjustedContent?.introduction??adjusted.bodyText;
     assert.ok(!introduction.includes("{{remaining_net_amount}}"),"Generated005 must not claim a planned remainder as the balance");
     assert.ok(introduction.includes(locale==="el"?"τρέχον υπόλοιπο":"current balance"),"Direct clients to the portal balance");
     if(locale==="el"&&adjustedContent){
       assert.notEqual(adjustedContent.buttonLabel,"View Client Portal","Greek default CTA must be localized");
       const custom={...template,bodyText:composition.serializeEmailComposition({...composition.readEmailComposition(template.bodyText),buttonLabel:"QA custom CTA"})};
       assert.equal(composition.readEmailComposition(financial.withClientFinancialParagraph(custom).bodyText).buttonLabel,"QA custom CTA","Preserve personalized CTA wording");
     }
     // No source objects or stored templates are changed by the overlay.
     assert.equal(template.bodyText,source.body_text);
     const standard=templates.renderTemplate(adjusted,values);
     // Composer edits start from the resolved template preview, not master placeholders.
     const edited=templates.renderEditedEmail(standard.subject,standard.bodyText,locale,values);
     for(const [kind,result]of Object.entries({standard,edited})){
       assert.ok(!/\{\{[^}]+\}\}/.test(result.html+result.text+result.subject),"No unresolved placeholders");
       assert.ok(result.text.includes("496"),"Deposit total496 must appear");
       assert.ok(result.text.includes("96"),"Deposit VAT96 must appear");
       assert.ok(result.html.includes("example.invalid/portal/qa"),"Correct synthetic portal URL");
       assert.ok(result.html.includes(locale==="el"?"Προβολή Client Portal":"View Client Portal"),"Final rendered portal CTA must match language in plain and structured rendering");
       assert.ok(!result.text.includes("The remaining net amount is"));
       assert.ok(!result.text.includes("Το υπόλοιπο της καθαρής αξίας ανέρχεται"));
       fs.writeFileSync(path.join(output,event+"-"+locale+"-"+kind+".html"),result.html);
       fs.writeFileSync(path.join(output,event+"-"+locale+"-"+kind+".txt"),result.text);
     }
     console.log("PASS",event,locale,"actual DB summary + agreed extras + stored005 copy + standard/edited render; captured locally");
   }
   console.log("PASS - rendered005 composition integration; SMTP module never loaded. Worker orchestration tested separately.");
 }finally{
   if(pool)await pool.end();
   if(created){assert.match(name,/^moumkas_qa_p14_[a-f0-9]{32}$/);await admin.query("DROP DATABASE "+name);console.log("Removed isolated QA database "+name)}
   await admin.end();
 }
}
main().catch(error=>{console.error(error.stack);process.exitCode=1});
