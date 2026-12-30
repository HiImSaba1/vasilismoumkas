import {createHmac} from "node:crypto";
import {test,expect} from "@playwright/test";

test("pilot actual session HTTP guards",async({context,page,baseURL})=>{
  if(!baseURL||!["localhost","127.0.0.1"].includes(new URL(baseURL).hostname))throw Error("Local server required");
  const secret=process.env.ADMIN_SESSION_SECRET??process.env.ADMIN_PASSWORD;
  if(!secret||secret.length<32)throw Error("Local session secret required");
  const api="/api/admin/clients/99999999-9999-4999-8999-999999999999/documents/invoice/pdf";
  const sign=(expires:string)=>expires+"."+createHmac("sha256",secret).update("moumkas-admin:"+expires).digest("base64url");
  const valid=sign(String(Math.floor(Date.now()/1000)+3600));
  for(const token of [null,"invalid",sign(String(Math.floor(Date.now()/1000)-60)),valid+".extra"]){
    await context.clearCookies();
    if(token)await context.addCookies([{name:"moumkas_admin_session",value:token,url:baseURL,httpOnly:true,sameSite:"Strict"}]);
    const response=await context.request.get(api);
    expect(response.status()).toBe(401);
    expect(await response.json()).toEqual({message:"Unauthorized"});
    await page.goto("/admin/verification-invoice-payments");
    await expect(page).toHaveURL(/\/admin\/?$/);
  }
  await context.clearCookies();
  await context.addCookies([{name:"moumkas_admin_session",value:valid,url:baseURL,httpOnly:true,sameSite:"Strict"}]);
  const allowed=await context.request.get(api.replace("/invoice/","/unsupported/"));
  expect(allowed.status()).toBe(400);
  await page.goto("/admin/verification-invoice-payments");
  await expect(page.locator("[data-admin-invoice]")).toBeVisible();
  await context.clearCookies();
  expect((await context.request.get(api)).status()).toBe(401);
});
