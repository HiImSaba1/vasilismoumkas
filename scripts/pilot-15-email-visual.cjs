const fs=require("node:fs/promises");
const path=require("node:path");
const assert=require("node:assert/strict");
const {chromium}=require("@playwright/test");
async function main(){
 const root=process.cwd();
 const input=path.join(root,"artifacts/verification/pilot-14");
 const output=path.join(root,"artifacts/verification/pilot-15-visual");
 await fs.mkdir(output,{recursive:true});
 const browser=await chromium.launch();
 const results=[];
 try{
   for(const event of ["wedding","baptism"])for(const locale of ["el","en"])for(const kind of ["standard","edited"]){
     const name=event+"-"+locale+"-"+kind;
     const html=await fs.readFile(path.join(input,name+".html"),"utf8");
     assert.ok(!/\{\{[^}]+\}\}/.test(html),"Unresolved variables: "+name);
     for(const width of [390,1440]){
       const context=await browser.newContext({viewport:{width,height:1000}});
       const blocked=[];
       await context.route("**/*",async route=>{
         const url=new URL(route.request().url());
         if(route.request().method()!=="GET")return route.abort();
         // Resolve assets locally; never fetch email links, pixels or CDN content.
         if(["vasilismoumkas.com","www.vasilismoumkas.com"].includes(url.hostname)){
           const publicRoot=path.join(root,"public");
           const file=path.resolve(publicRoot,"."+decodeURIComponent(url.pathname));
           if(file.startsWith(publicRoot+path.sep)){
             try{return await route.fulfill({path:file})}catch{}
           }
         }
         blocked.push(url.hostname+url.pathname);
         return route.abort();
       });
       const page=await context.newPage();
       await page.setContent(html,{waitUntil:"load"});
       await page.evaluate(()=>document.fonts.ready);
       const report=await page.evaluate(()=>({
         overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,
         text:document.body.innerText,
         links:[...document.querySelectorAll("a[href]")].map(a=>a.getAttribute("href")),
         brokenImages:[...document.images].filter(img=>!img.complete||img.naturalWidth===0).map(img=>img.getAttribute("src"))
       }));
       await page.screenshot({path:path.join(output,name+"-"+width+".png"),fullPage:true});
       results.push({name,width,...report,blocked});
       assert.ok(report.text.includes("496"),"Deposit missing: "+name);
       assert.ok(report.links.some(link=>link.includes("example.invalid/portal/qa")),"Portal link missing: "+name);
       assert.ok(report.overflow<=1,"Horizontal overflow "+report.overflow+"px: "+name+" "+width);
       assert.equal(report.brokenImages.length,0,"Missing local images: "+name);
       assert.equal(blocked.length,0,"Unexpected remote or unavailable assets: "+name);
       await context.close();
       console.log("PASS",name,width,"financial copy, portal href and width; screenshot captured");
     }
   }
   assert.equal(results.length,16,"All event, language, edit and viewport combinations required");
 }finally{
   await fs.writeFile(path.join(output,"results.json"),JSON.stringify(results,null,2));
   await browser.close();
 }
 console.log("PASS - captured005 browser evidence; blocked/missing images recorded for visual review. No emails or external requests.");
}
main().catch(error=>{console.error(error.stack);process.exitCode=1});
