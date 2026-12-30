const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const pdf=require("pdf-lib");
function compile(file,deps={}){
 const exports={};
 new Function("require","exports",ts.transpileModule(fs.readFileSync(file,"utf8"),{
   compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}
 }).outputText)(id=>{
   if(id==="server-only")return {};
   if(id.startsWith("node:"))return require(id);
   if(!Object.hasOwn(deps,id))throw Error("Unexpected dependency "+id);
   return deps[id];
 },exports);
 return exports;
}
const lib=(name,deps)=>compile("src/lib/"+name+".ts",deps);
async function main(){
 const extras=lib("extra-financials");
 const finance=lib("invoice-figures",{"./extra-financials":extras});
 const pricing=lib("offer-pricing",{"./invoice-figures":finance});
 const contracts=lib("contract-templates",{"@/lib/approved-contracts":lib("approved-contracts")});
 const questionnaire=lib("questionnaire-definitions");
 let row,reads=0;
 const brand=lib("pdf-brand",{"node:path":path,"pdf-lib":pdf});
 const documents=lib("client-document-pdf",{
   "./pdf-brand":brand,
   "node:path":path,"@pdf-lib/fontkit":require("@pdf-lib/fontkit"),"pdf-lib":pdf,
   "./contract-settlement":lib("contract-settlement"),
   "@/lib/database":{getDatabase:()=>({query:async()=>{reads++;return [[row]]}})},
   "@/lib/contract-templates":contracts,"@/lib/questionnaire-definitions":questionnaire
 });
 const dir="artifacts/verification/pilot-08";
 fs.mkdirSync(dir,{recursive:true});
 for(const event of ["wedding","baptism"])for(const language of ["en","gr"]){
   const terms=pricing.offerInvoiceTerms({pricing_basis:"net"},"1600");
   for(const type of ["contract","invoice"]){
     const data={...terms,prepaid_amount:"350",balance_due:"1634",agreed_settlement_amount:"1200",agreed_settlement_confirmed:"yes",contract_text:contracts.contractForWorkflowProfile(event,language)};
     row={couple_names:"QA / Δοκιμή",event_type:event,event_date:null,language:language==="gr"?"el":"en",status:type==="contract"?"signed":"part-paid",document_data:JSON.stringify(data)};
     const before=JSON.stringify(row);
     const result=await documents.renderClientDocumentPdf("qa",type);
     assert.ok((await pdf.PDFDocument.load(result.bytes)).getPageCount()>0);
     if(type==="contract")assert.equal((await pdf.PDFDocument.load(result.bytes)).getPageCount(),1,"Agreement must fit a readable single page");
     assert.equal(JSON.stringify(row),before,"PDF read must not mutate signed document snapshot");
     fs.writeFileSync(path.join(dir,event+"-"+language+"-"+type+".pdf"),result.bytes);
     console.log("PASS",event,language,type,"real client PDF renderer; snapshot unchanged");
   }
 }
 const adminPath="src/app/api/admin/clients/[id]/documents/[type]/pdf/route.ts";
 const denied=compile(adminPath,{
   "@/lib/admin-auth":{requireAdmin:async()=>{throw Error("Unauthorized")}},
   "@/lib/client-document-pdf":documents
 });
 const previous=reads;
 const unauthorized=await denied.GET(new Request("http://localhost/qa"),{params:Promise.resolve({id:"other",type:"invoice"})});
 assert.equal(unauthorized.status,401);
 assert.deepEqual(await unauthorized.json(),{message:"Unauthorized"});
 assert.equal(reads,previous);
 let calls=0,lastClient;
 const portal=compile("src/app/api/portal/[slug]/documents/[type]/pdf/route.ts",{
   "@/lib/client-portals":{getPortalBySlug:async slug=>slug==="valid-token"?{clientId:"token-owner"}:null},
   "@/lib/client-document-pdf":{renderClientDocumentPdf:async id=>{calls++;lastClient=id;return {bytes:Buffer.from("QA"),filename:"qa.pdf"}}}
 });
 for(const slug of ["missing","revoked"]){
   const result=await portal.GET(new Request("http://localhost/qa?clientId=other"),{params:Promise.resolve({slug,type:"invoice"})});
   assert.equal(result.status,404);
 }
 assert.equal(calls,0);
 const response=await portal.GET(new Request("http://localhost/qa?clientId=other"),{params:Promise.resolve({slug:"valid-token",type:"invoice"})});
 assert.equal(response.status,200);assert.equal(lastClient,"token-owner");
 assert.equal(response.headers.get("Cache-Control"),"private, no-store");
 const unsupported=await portal.GET(new Request("http://localhost/qa"),{params:Promise.resolve({slug:"valid-token",type:"arbitrary"})});
 assert.equal(unsupported.status,400);assert.equal(calls,1);
 console.log("PASS - PDF route orchestration: unauthorized guard, missing portal, token owner selection and private cache");
 console.log("Portal lookup and authentication are stubs here; this is not full token lifecycle or session validation proof.");
}
main().catch(error=>{console.error(error.stack);process.exitCode=1});
