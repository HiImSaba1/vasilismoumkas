const assert=require("node:assert/strict");
const fs=require("node:fs");
const ts=require("typescript");
const exportsObject={};
new Function("exports",ts.transpileModule(fs.readFileSync("src/lib/contract-settlement.ts","utf8"),{
 compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
}).outputText)(exportsObject);
const line=exportsObject.contractSettlementLine;
assert.equal(line({remaining_net:"2400",balance_due:"2976"}),"");
assert.equal(line({agreed_settlement_amount:"2400"}),"");
assert.equal(line({agreed_settlement_amount:"2400",agreed_settlement_confirmed:"no"}),"");
assert.equal(line({agreed_settlement_amount:"2400",agreed_settlement_confirmed:"yes"}),"AGREED FINAL PAYABLE: 2400.00 EUR");
assert.ok(line({agreed_settlement_amount:"2400",agreed_settlement_confirmed:"yes"},true).endsWith("2400.00 EUR"));
assert.equal(line({agreed_settlement_amount:"-1",agreed_settlement_confirmed:"yes"}),"");
assert.equal(line({agreed_settlement_amount:"0",agreed_settlement_confirmed:"yes"}),"AGREED FINAL PAYABLE: 0.00 EUR");
console.log("PASS - contract settlement is explicit, confirmed and never derived from ledger/net remainder");
