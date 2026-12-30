const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { readFileSync } = require("node:fs");
const ts = require("typescript");
const mysql = require("mysql2/promise");

// Load the actual service code with a single session. No application pool,
// mail transport or environment file is available through this module loader.
function service(name, dependencies) {
  const source = readFileSync(__dirname + "/../src/lib/" + name + ".ts", "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  });
  const exports = {};
  const localRequire = id => {
    if (id === "server-only") return {};
    if (!Object.hasOwn(dependencies, id)) throw Error("Unexpected service dependency: " + id);
    return dependencies[id];
  };
  new Function("require", "exports", outputText)(localRequire, exports);
  return exports;
}

async function main() {
  const connection = await mysql.createConnection({
    host: "127.0.0.1", port: 3306, user: "root", password: "",
    database: "next_vasilismoumkas", charset: "utf8mb4"
  });
  try {
    const tables = ["clients","client_portals","lead_document_records","onboarding",
      "invoice_payments","activity_log","client_publications","email_deliveries","automation_jobs","client_extra_services"];
    // LIKE copies structure only, not rows, foreign keys or triggers.
    // A disconnected session cannot reconnect or fall through to the real tables.
    for (const table of tables) {
      await connection.query("CREATE TEMPORARY TABLE qa_" + table + " LIKE " + table);
    }
    // Route fixture and service SQL through the same temporary-table mapping.
    // Word boundaries leave column names and already-prefixed names intact.
    const names = new RegExp("\\b(" + tables.join("|") + ")\\b", "gi");
    const isolated = sql => sql.replace(names, "qa_$1");
    const db = {
      query: (sql,args) => connection.query(isolated(sql),args),
      execute: (sql,args) => connection.execute(isolated(sql),args),
      beginTransaction: () => connection.beginTransaction(),
      commit: () => connection.commit(),
      rollback: () => connection.rollback()
    };
    // MySQL cannot reopen one temporary table in the correlated revision
    // lookup. Mirror the same rows for the inner read on this session only.
    await db.query("CREATE TEMPORARY TABLE qa_revision_lookup LIKE client_publications");
    const session = {
      async query(sql,args) {
        if (sql.includes("FROM client_publications r WHERE")) {
          await db.query("DELETE FROM qa_revision_lookup");
          await db.query("INSERT INTO qa_revision_lookup SELECT * FROM client_publications");
          sql = sql.replace("FROM client_publications r WHERE","FROM qa_revision_lookup r WHERE");
        }
        return db.query(sql,args);
      },
      execute: db.execute.bind(db),
      beginTransaction: db.beginTransaction.bind(db), commit: db.commit.bind(db),
      rollback: db.rollback.bind(db), release() {}
    };
    const database = { getDatabase: () => ({ ...session, getConnection: async () => session }) };
    const extras=service("extra-financials",{});
    const finance=service("invoice-figures",{"./extra-financials":extras});
    const terms = service("client-document-overrides", {"@/lib/database": database,"./invoice-figures":finance,"./extra-financials":extras});
    const email=service("client-email-financials",{"./invoice-figures":finance,"./email-composition":service("email-composition",{zod:require("zod")})});
    const example=finance.invoiceFigures(1600,{vat_rate:24,deposit_percentage:25},{gross:0,net:0},350);
    assert.equal(example.depositDue,50);
    assert.equal(example.depositNet,322.58);
    assert.equal(example.depositVat,77.42);
    assert.equal(email.clientEmailFinancialValues(example).deposit_total_amount,"400€");
    assert.equal(finance.invoiceFigures(1600,{deposit_percentage:0},{gross:0,net:0},0).deposit,0);
    assert.equal(finance.invoiceFigures(1600,{deposit_amount:275},{gross:0,net:0},0).deposit,275);
    console.log("PASS inclusive deposit VAT, email, outstanding amount, zero and legacy deposits");
    const api = service("client-publications", {
      "./database": database, "./client-document-overrides": terms, zod: require("zod")
    });
    const one = async (sql, args = []) => (await db.query(sql, args))[0][0];
    for (const event of ["wedding","baptism"]) {
      const clientId = randomUUID(), lead = randomUUID(), invoiceId = randomUUID();
      await db.execute("INSERT INTO clients(id,lead_id,event_type,couple_names) VALUES (?,?,?,?)",[clientId,lead,event,"QA " + event]);
      await db.execute("INSERT INTO client_portals(id,client_id,public_slug) VALUES (?,?,?)",[randomUUID(),clientId,"qa-" + event]);
      await db.execute("INSERT INTO onboarding(id,client_id) VALUES (?,?)",[randomUUID(),clientId]);
      for (const kind of ["contract","invoice"]) {
        await db.execute("INSERT INTO lead_document_records(id,lead_id,document_type,template_key,status,document_data) VALUES (?,?,?,?,?,?)",
          [kind === "invoice" ? invoiceId : randomUUID(),lead,kind,event+"-"+kind,kind==="invoice"?"issued":"draft",JSON.stringify({original:event})]);
      }
      await db.execute("INSERT INTO invoice_payments(id,client_id,invoice_document_id,amount,paid_at) VALUES (?,?,?,350,CURRENT_DATE)",[randomUUID(),clientId,invoiceId]);
      const save = (kind,stage,revision,values) => {
        const form = new FormData();
        for (const [k,v] of Object.entries({clientId,kind,stage,revision,...values})) form.set(k,String(v));
        return api.writePublication(form);
      };
      const doc = async kind => JSON.parse((await one("SELECT CAST(document_data AS CHAR) AS body FROM lead_document_records WHERE lead_id=? AND document_type=?",[lead,kind])).body);
      const portal = {welcome:"Καλώς ήρθατε · "+event};
      const contract = {contractText:"QA agreement for the local publication verification only: "+event};
      const invoice = {collectionName:"QA "+event,total:"1600",vatRate:"24",depositPercentage:"25",pricingBasis:"legacy-inclusive",confirmBasisChange:"no"};
      const drafts = {portal,contract,invoice};
      for (const [kind,values] of Object.entries(drafts)) await save(kind,"draft",0,values);
      const loaded = await api.publications(clientId);
      for (const [kind,content] of Object.entries(drafts)) {
        assert.deepEqual(loaded[kind],{revision:1,stage:"draft",content});
      }
      assert.equal(await api.portalWelcome(clientId),"");
      for (const kind of ["invoice","contract"]) assert.deepEqual(await doc(kind),{original:event});
      console.log("PASS",event,"private drafts and database reload");
      await save("portal","published",1,portal);
      await assert.rejects(save("portal","published",1,{welcome:"Stale"}),/Stale revision/);
      await save("portal","draft",2,{welcome:"Not public"});
      assert.equal(await api.portalWelcome(clientId),portal.welcome);
      await assert.rejects(save("contract","published",1,{...contract,settlementAmount:"2400",confirmSettlement:"no"}),/Confirm the agreed/);
      await save("contract","published",1,{...contract,settlementAmount:"2400",confirmSettlement:"yes"});
      assert.equal((await doc("contract")).agreed_settlement_amount,"2400");
      assert.deepEqual(await doc("invoice"),{original:event});
      assert.equal((await doc("contract")).contract_text,contract.contractText);
      assert.deepEqual(await doc("invoice"),{original:event});
      await save("invoice","published",1,invoice);
      const bill = await doc("invoice");
      assert.equal(Number(bill.deposit_total),400);
      assert.equal(Number(bill.prepaid_amount),350);
      assert.equal(Number(bill.balance_due),1250);
      assert.equal((await one("SELECT invoice_status FROM onboarding WHERE client_id=?",[clientId])).invoice_status,"part-paid");
      const snapshots = await one("SELECT COUNT(*) AS n FROM client_publications WHERE client_id=? AND previous_record IS NOT NULL",[clientId]);
      assert.equal(Number(snapshots.n),2);
      console.log("PASS",event,"independent publishing, stale edits, snapshots and deposit");
      await assert.rejects(save("invoice","published",2,{...invoice,total:"349"}),/lower than/);
      for(const status of ["agreed","proposed","cancelled"]){
        await db.execute("INSERT INTO client_extra_services(id,client_id,title_el,title_en,unit_price,vat_rate,price_includes_vat,status,created_by,updated_by) VALUES (?,?,'QA','QA',100,13,0,?,'QA','QA')",[randomUUID(),clientId,status]);
      }
      await db.execute("UPDATE onboarding SET agreement_status='approved' WHERE client_id=?",[clientId]);
      await save("invoice","published",2,{...invoice,depositPercentage:"30"});
      const revised=await doc("invoice");
      assert.equal(Number(revised.total),1713);
      assert.equal(Number(revised.balance_due),1363);
      assert.equal(Number(revised.deposit_total),480);
      assert.equal(Number(revised.subtotal),1390.32);
      assert.equal(Number(revised.vat_amount),322.68);
      assert.equal((await one("SELECT booking_status FROM onboarding WHERE client_id=?",[clientId])).booking_status,"pending");
      console.log("PASS",event,"custom deposit, agreed extras only, mixed rates and booking threshold");
      await assert.rejects(save("invoice","published",3,{...invoice,pricingBasis:"net"}),/Confirm the pricing basis/);
      assert.deepEqual(await doc("invoice"),revised);
      await save("invoice","published",3,{...invoice,pricingBasis:"net",confirmBasisChange:"yes"});
      const netRevision=await doc("invoice");
      assert.equal(Number(netRevision.total),2097);
      assert.equal(Number(netRevision.deposit_total),496);
      assert.equal(Number(netRevision.balance_due),1747);
      assert.equal(Number(netRevision.prepaid_amount),350);
      assert.equal(netRevision.pricing_basis,"net");
      const previous=await one("SELECT CAST(previous_record AS CHAR) AS body FROM client_publications WHERE client_id=? AND kind='invoice' AND revision=4",[clientId]);
      assert.equal(JSON.parse(previous.body).status,"part-paid");
      console.log("PASS",event,"explicit NET revision, legacy snapshot and payments preserved");
      await db.execute("UPDATE lead_document_records SET status=IF(document_type='contract','signed','paid') WHERE lead_id=?",[lead]);
      for (const kind of ["contract","invoice"]) {
        const revision=kind==="invoice"?4:2;
        await assert.rejects(save(kind,"published",revision,drafts[kind]),/Protected document/);
        assert.equal((await api.publications(clientId))[kind].revision,revision);
      }
      assert.deepEqual(await doc("invoice"),netRevision);
      assert.equal(Number((await one("SELECT SUM(amount) AS paid FROM invoice_payments WHERE client_id=?",[clientId])).paid),350);
      console.log("PASS",event,"payment floor, protected records and unchanged payments");
    }
    for (const table of ["email_deliveries","automation_jobs"]) {
      assert.equal(Number((await one("SELECT COUNT(*) AS n FROM "+table)).n),0);
    }
    console.log("PASS - Pilot 02 isolated service persistence; no mail or jobs.");
  } finally {
    await connection.end();
  }
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; });
