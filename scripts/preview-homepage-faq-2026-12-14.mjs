import assert from "node:assert/strict";
import {mkdir,writeFile} from "node:fs/promises";
import {chromium} from "playwright-core";

const origin=process.env.PREVIEW_ORIGIN||"http://127.0.0.1:32763";
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin))throw Error("Use a local preview origin.");
const output="artifacts/homepage-faq-preview";
await mkdir(output,{recursive:true});
const browser=await chromium.launch({channel:"msedge",headless:true});
try{
  const catalog=await browser.newPage();
  const catalogResponse=await catalog.goto(origin+"/portfolio",{waitUntil:"domcontentloaded",timeout:120000});
  let catalogHtml=await catalogResponse.text();
  for(const category of ["wedding","editorial","engagement"]){
    const response=await catalog.request.get(origin+"/portfolio/"+category);
    if(response.ok()) catalogHtml+=await response.text();
  }
  const urls=[...new Set([...catalogHtml.matchAll(/href="(\/portfolio\/project\/[^"?#]+)"/g)].map(match=>match[1]))];
  assert.ok(urls.length,"No crawlable portfolio project links in the initial HTML");
  const titles=new Set(),descriptions=new Set(),audit=[];
  for(const url of urls){
    const response=await catalog.request.get(origin+url);
    assert.equal(response.status(),200,url);
    const html=await response.text();
    assert.equal((html.match(/<h1[\s>]/g)||[]).length,1,url+" H1 count");
    const title=html.match(/<title>([^<]+)<\/title>/)?.[1];
    const description=html.match(/<meta name="description" content="([^"]+)"/)?.[1];
    assert.ok(title&&description,url+" missing SEO metadata");
    assert.ok(!titles.has(title),url+" duplicate title");
    assert.ok(!descriptions.has(description),url+" duplicate description");
    titles.add(title);descriptions.add(description);audit.push({url,title,description});
  }
  await writeFile(output+"/portfolio-seo.json",JSON.stringify(audit,null,2));
  console.log("PASS - "+urls.length+" local portfolio URLs, crawlable links, H1s and unique SEO metadata");
  await catalog.close();
  for(const [name,width,height] of [["mobile",390,844],["tablet",820,1180],["desktop",1440,1000]]){
    const page=await browser.newPage({viewport:{width,height}});
    try{
      await page.addInitScript(()=>{sessionStorage.setItem("hasLoadedOnce","true");localStorage.setItem("vm_cookie_consent","declined");});
      const response=await page.goto(origin,{waitUntil:"domcontentloaded",timeout:120000});
      assert.equal(response.status(),200);
      const html=await response.text();
      assert.match(html,/<h1[^>]*>Destination Wedding Photographer in Greece<\/h1>/);
      assert.equal((html.match(/<h1[\s>]/g)||[]).length,1);
      await page.evaluate(()=>document.fonts.ready);
      await page.waitForTimeout(3000);
      await page.screenshot({path:`${output}/${name}-hero.png`});
      const editorial=page.getByRole("heading",{name:"Love, light & legacy",exact:true});
      await editorial.evaluate(el=>el.scrollIntoView({block:"center"}));
      await page.waitForTimeout(2000);
      await page.screenshot({path:`${output}/${name}-editorial.png`});
      for(const title of ["Documenting love","Following light","Creating legacy"]){
        const copy=page.getByRole("heading",{name:title,exact:true});
        await copy.evaluate(el=>el.scrollIntoView({block:"center"}));
        await page.waitForTimeout(1800);
        const metrics=await copy.evaluate(el=>({width:el.clientWidth,scrollWidth:el.scrollWidth,text:el.textContent}));
        assert.ok(metrics.scrollWidth<=metrics.width+2,title+" overflows horizontally");
      }
      const heading=page.getByRole("heading",{name:"Planning your wedding in Greece",exact:true});
      await heading.evaluate(el=>el.scrollIntoView({block:"start"}));
      await page.waitForTimeout(1800);
      const section=heading.locator("xpath=ancestor::section");
      const buttons=section.locator("button");
      assert.equal(await buttons.count(),8);
      await buttons.first().click();
      await page.waitForTimeout(1200);
      assert.equal(await buttons.first().getAttribute("aria-expanded"),"true");
      const panel=section.locator(`[id="${await buttons.first().getAttribute("aria-controls")}"]`);
      const sizes=await panel.evaluate(el=>({height:el.clientHeight,content:el.scrollHeight}));
      assert.ok(sizes.height>=sizes.content-2,"FAQ answer clipped");
      const hrefs=await section.locator("a").evaluateAll(links=>links.map(a=>a.getAttribute("href")));
      assert.ok(hrefs.includes("/portfolio/project/claire-thanos"));
      assert.ok(hrefs.includes("/contact"));
      await page.mouse.move(0,0);
      await page.waitForTimeout(700);
      await page.screenshot({path:`${output}/${name}-faq.png`});
      await buttons.nth(7).click();
      await page.waitForTimeout(1200);
      assert.equal(await buttons.first().getAttribute("aria-expanded"),"false");
      assert.equal(await buttons.nth(7).getAttribute("aria-expanded"),"true");
      console.log(`PASS - ${name}: initial HTML H1, eight questions, links, accordion and answer height`);
      await writeFile(`${output}/${name}-headings.json`,JSON.stringify(await page.locator("h1,h2,h3").allTextContents(),null,2));
    }finally{await page.close();}
  }
}finally{await browser.close();}
