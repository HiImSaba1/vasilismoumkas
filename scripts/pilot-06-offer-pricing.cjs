const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
function compile(file,deps){
 const exports={};
 new Function("require","exports",ts.transpileModule(fs.readFileSync(file,"utf8"),{
   compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}
 }).outputText)(id=>{
   if(Object.hasOwn(deps,id))return deps[id];
   throw Error("Unexpected dependency "+id);
 },exports);
 return exports;
}
async function main(){
 const extras=compile("src/lib/extra-financials.ts",{});
 const finance=compile("src/lib/invoice-figures.ts",{"./extra-financials":extras});
 const pricing=compile("src/lib/offer-pricing.ts",{"./invoice-figures":finance});
 const pdf=require("pdf-lib");
 for(const type of ["wedding","baptism"]){
   for(const language of ["en","gr"]){
     const keys=type==="wedding"?["c1","c2","c3"]:["b1","b2"];
     const payload={type,lang:language,pricing_basis:"net",...Object.fromEntries(keys.map(key=>[key,{ph:"QA "+key,p:"1600",h:"10"}]))};
     const snapshot=JSON.stringify(payload);
     pricing.validateOfferPricing(payload);
     const terms=pricing.offerInvoiceTerms(payload,"1600");
     assert.equal(terms.manual_total,"1600");
     assert.equal(terms.total,"1984");
     assert.equal(terms.deposit_net,"400");assert.equal(terms.deposit_vat,"96");assert.equal(terms.deposit_total,"496");
     assert.equal(terms.remaining_net,"1200");
     const figures=finance.invoiceFigures(Number(terms.manual_total),terms,{net:0,gross:0},350);
     assert.equal(figures.balance,1634);assert.equal(figures.depositDue,146);
     const legacy={...payload};delete legacy.pricing_basis;
     assert.deepEqual(pricing.offerInvoiceTerms(legacy,"1600"),{});
     assert.deepEqual(pricing.offerPricingLines(legacy,"1600"),[]);
     assert.equal(pricing.offerPricing(legacy,"1600").gross,1600);
     assert.throws(()=>pricing.offerPricing(payload,"invalid"),/Invalid/);
     const lines=pricing.offerPricingLines(payload,"1600",language==="gr");
     assert.ok(lines.some(line=>line.includes("1984.00")));
     assert.ok(lines.some(line=>line.includes("496.00")));
     const brand=compile("src/lib/pdf-brand.ts",{"node:fs/promises":require("node:fs/promises"),"node:path":path,"pdf-lib":pdf});
     const route=compile("src/app/api/admin/offers/[slug]/pdf/route.ts",{
       "@/lib/pdf-brand":brand,"@/lib/offer-pricing":pricing,"node:fs/promises":require("node:fs/promises"),"node:path":path,
       "@pdf-lib/fontkit":require("@pdf-lib/fontkit"),"pdf-lib":pdf,
       "@/lib/admin-auth":{requireAdmin:async()=>{}},
       "@/lib/offers":{getAdminOffer:async()=>({eventType:type,language,clientName:"QA",status:"accepted",slug:"qa",payload})}
     });
     const response=await route.GET(new Request("http://localhost/qa"),{params:Promise.resolve({slug:"qa"})});
     assert.equal(response.status,200);
     const bytes=Buffer.from(await response.arrayBuffer());
     assert.equal((await pdf.PDFDocument.load(bytes)).getPageCount(),keys.length+1);
     const output=path.join("artifacts","verification","pilot-06");
     fs.mkdirSync(output,{recursive:true});
     fs.writeFileSync(path.join(output,type+"-"+language+".pdf"),bytes);
     assert.equal(JSON.stringify(payload),snapshot);
     for(const status of ["sent","viewed","accepted","rejected","expired"]){
       let writes=0,rolledBack=false;
       const connection={
         beginTransaction:async()=>{},
         query:async()=>[[{status}]],
         execute:async()=>{writes++;throw Error("Unexpected write")},
         rollback:async()=>{rolledBack=true},
         release:()=>{}
       };
       const records=compile("src/lib/crm-records.ts",{
         "server-only":{},"./offer-pricing":pricing,"node:fs/promises":require("node:fs/promises"),"node:path":path,
         "@/lib/database":{isDatabaseConfigured:()=>true,getDatabase:()=>({getConnection:async()=>connection})},
         "@/lib/offers":{recordOfferView:async()=>{throw Error("Unexpected view")}}
       });
       await assert.rejects(records.saveOffer("qa",payload),/immutable/);
       assert.equal(writes,0);assert.equal(rolledBack,true);
     }
     console.log("PASS",type,language,"NET acceptance terms, legacy compatibility, ledger figures and real PDF rendering");
   }
 }
 console.log("PASS - synthetic offer pricing/PDF integration; no DB, SMTP or production access.");
}
main().catch(error=>{console.error(error.stack);process.exitCode=1});
