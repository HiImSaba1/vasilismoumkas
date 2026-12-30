import { createHmac } from "node:crypto";
import { expect,test } from "@playwright/test";

const secret=(()=>{const value=process.env.ADMIN_SESSION_SECRET??process.env.ADMIN_PASSWORD;if(!value||value.length<32)throw new Error("Invoice payment verification requires a valid local session secret.");return value})();

test.beforeEach(async({context,baseURL})=>{
  if(!baseURL)throw new Error("Playwright baseURL is required.");
  await context.addInitScript(()=>{
    localStorage.setItem("moumkas-tour-v1:/admin/clients/[id]","done");
    localStorage.setItem("moumkas-reminders-snoozed-until",String(Date.now()+3600000));
  });
  const expires=String(Math.floor(Date.now()/1000)+3600);
  const signature=createHmac("sha256",secret).update(`moumkas-admin:${expires}`).digest("base64url");
  await context.addCookies([{name:"moumkas_admin_session",value:`${expires}.${signature}`,url:baseURL,httpOnly:true,sameSite:"Strict"}]);
});

test("pilot net admin portal and email figures agree without sending",async({page,baseURL})=>{
  if(!baseURL||!["localhost","127.0.0.1"].includes(new URL(baseURL).hostname))throw Error("Local server required");
  let posts=0;
  await page.route("**/*",route=>{
    if(route.request().method()==="POST"){posts++;return route.abort()}
    return route.continue();
  });
  await page.goto("/admin/verification-invoice-payments?basis=net");
  const admin=page.locator("[data-admin-invoice]");
  const portal=page.locator("[data-portal-invoice]");
  await expect(admin.getByText("€1,984.00",{exact:true})).toBeVisible();
  await expect(admin.getByText("€1,634.00",{exact:true})).toBeVisible();
  await expect(admin.locator("[data-finance]")).toContainText("€496.00");
  await expect(admin.locator("[data-finance]")).toContainText("€146.00");
  await expect(portal.locator("[data-deposit-due]")).toContainText("€146.00");
  await expect(page.locator("[data-email-finance]")).toContainText("400€ + 96€ = 496€");
  await expect(page.locator("[data-email-finance]")).toContainText("1.200€");
  await admin.getByRole("button",{name:"Record payment",exact:true}).click();
  await admin.getByRole("button",{name:/Use remaining deposit/}).click();
  await expect(admin.locator('input[name="amount"]')).toHaveValue("146");
  expect(posts).toBe(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});

test("pilot publication previews stay separate and expire on edit",async({page,baseURL,isMobile})=>{
  if(!baseURL || !["localhost","127.0.0.1"].includes(new URL(baseURL).hostname)) throw new Error("Local server required");
  await page.goto("/admin/verification-invoice-payments");
  for(const kind of ["portal","contract","invoice"]){
    const editor=page.locator('[data-editor="'+kind+'"]');
    await expect(editor).toHaveAttribute("data-ready","true");
    const summary=editor.locator("summary");
    const toggle=async()=>{
      await summary.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
      if(isMobile)await summary.tap();
      else await summary.click();
    };
    await toggle();
    await expect(editor).toHaveJSProperty("open",true);
    const field=editor.locator("textarea,input").first();
    await expect(field).toBeVisible();
    await field.fill("QA "+kind);
    await editor.locator("button").nth(1).click();
    await expect(editor.locator("p[data-admin-locale-isolated]").first()).toHaveText("QA "+kind);
    await expect(editor.locator("button")).toHaveCount(3);
    await field.fill("Changed "+kind);
    await expect(editor.locator("button")).toHaveCount(2);
    await toggle();
    await expect(editor).toHaveJSProperty("open",false);
  }
  await expect(page.locator('[data-editor="portal"] textarea')).toHaveValue("Changed portal");
});

test("pilot navigation preserves unsaved input", async ({page,baseURL})=>{
  if(!baseURL || !["localhost","127.0.0.1"].includes(new URL(baseURL).hostname)) throw new Error("Local server required");
  await page.addInitScript(()=>localStorage.setItem("moumkas-tour-v1:/admin/guide","done"));
  await page.goto("/admin/guide");
  const menu=page.getByTestId("admin-menu");
  const mobile=page.viewportSize()!.width<1024;
  if(mobile) await menu.click();
  const nav=page.locator("nav:has([data-nav-group])");
  await expect(nav.locator("[data-nav-group]")).toHaveCount(6);
  await expect(nav.locator('a[href="/admin/guide"][aria-current="page"]')).toBeVisible();
  await expect(page.locator('aside a[href="/admin/dashboard"]')).toBeVisible();
  for(const path of "overview pending journeys leads offers clients onboarding calendar timelines collaborators email-templates document-templates automations portfolio pages website seo guide settings".split(" ")){
    await expect(nav.locator('a[href="/admin/'+path+'"]')).toHaveCount(1);
  }
  await nav.locator('[data-nav-group="0"] button:visible').click();
  await expect(nav.locator('button[aria-expanded="true"]:visible')).toHaveCount(mobile?1:2);
  expect(await nav.evaluate(n=>n.scrollWidth-n.clientWidth)).toBeLessThanOrEqual(1);
  await page.goto("/admin/verification-invoice-payments");
  await page.locator("[data-admin-invoice]").getByRole("button",{name:"Record payment"}).click();
  const amount=page.locator('[data-admin-invoice] input[name="amount"]');
  await amount.fill("123.45");
  const toggle=mobile?menu:page.getByRole("button",{name:/admin sidebar/i});
  await toggle.click();
  await nav.locator('[data-nav-group="1"] button:visible').click();
  await toggle.click();
  await expect(amount).toHaveValue("123.45");
});

test("invoice ledger controls and portal balance remain clear and responsive",async({page})=>{
  await page.goto("/admin/verification-invoice-payments");
  const admin=page.locator("[data-admin-invoice]");const portal=page.locator("[data-portal-invoice]");
  await expect(admin.getByText("€1,600.00",{exact:true}).first()).toBeVisible();await expect(admin.getByText("€350.00",{exact:true}).first()).toBeVisible();await expect(admin.getByText("€1,250.00",{exact:true})).toBeVisible();
  await expect(admin.getByRole("link",{name:"Compose deposit confirmation"})).toHaveAttribute("href",/email\?template=006$/);
  await admin.getByRole("button",{name:"Record payment"}).click();await expect(admin.getByRole("button",{name:"Save payment"})).toBeVisible();const amount=admin.locator('input[name="amount"]');await expect(amount).toHaveAttribute("max","1250");await admin.getByRole("button",{name:/Use remaining deposit/}).click();await expect(amount).toHaveValue("50");
  await expect(admin.locator("[data-finance]")).toContainText("€50.00");
  await expect(portal.locator("[data-deposit-due]")).toContainText("€50.00");
  await admin.getByRole("button",{name:"Cancel"}).click();await admin.getByRole("button",{name:"Delete"}).click();await expect(admin.getByRole("button",{name:"Yes, continue"})).toBeVisible();await admin.getByRole("button",{name:"Yes, continue"}).click();await expect(admin.getByLabel("Reason for deletion")).toBeVisible();
  await expect(portal.getByText("Payments are arranged directly with the studio.",{exact:false})).toBeVisible();await expect(portal.getByText("Pay Now")).toHaveCount(0);await expect(portal.getByText("Bank transfer · TEST-350")).toBeVisible();
  const reason=admin.getByLabel("Reason for deletion");
  const fits=await reason.evaluate(input=>{
    const form=input.closest("form");
    const card=form?.parentElement;
    if(!form||!card)return false;
    const bounds=card.getBoundingClientRect();
    return [form,input,...form.querySelectorAll("button")].every(el=>{
      const rect=el.getBoundingClientRect();
      return rect.left>=bounds.left-1 && rect.right<=bounds.right+1;
    });
  });
  expect(fits,"Deletion controls must fit inside the payment card").toBe(true);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
});
