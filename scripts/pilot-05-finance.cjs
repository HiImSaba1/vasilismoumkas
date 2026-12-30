const assert=require("node:assert/strict");
const fs=require("node:fs");
const ts=require("typescript");
function load(name,deps={}){
 const exports={};
 new Function("require","exports",ts.transpileModule(fs.readFileSync("src/lib/"+name+".ts","utf8"),{
   compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
 }).outputText)(id=>{if(!Object.hasOwn(deps,id))throw Error("Unexpected dependency "+id);return deps[id]},exports);
 return exports;
}
const extras=load("extra-financials");
const {invoiceFigures:f}=load("invoice-figures",{"./extra-financials":extras});
const net=f(1600,{pricing_basis:"net",vat_rate:24,deposit_percentage:25},{net:0,gross:0},350);
assert.equal(net.net,1600);assert.equal(net.vat,384);assert.equal(net.gross,1984);
assert.equal(net.depositNet,400);assert.equal(net.depositVat,96);assert.equal(net.deposit,496);
assert.equal(net.depositDue,146);assert.equal(net.balance,1634);assert.equal(net.remainingNet,1200);
const old=f(1600,{},{net:0,gross:0},350);
assert.equal(old.gross,1600);assert.equal(old.deposit,400);assert.equal(old.balance,1250);
const mixed=f(1600,{pricing_basis:"net",vat_rate:24},{net:100,gross:113},350);
assert.equal(mixed.gross,2097);assert.equal(mixed.vat,397);assert.equal(mixed.balance,1747);assert.equal(mixed.deposit,496);
assert.equal(f(1600,{pricing_basis:"net",deposit_percentage:0},{net:0,gross:0},0).deposit,0);
assert.equal(f(1600,{pricing_basis:"net",deposit_percentage:30},{net:0,gross:0},0).deposit,595.2);
assert.equal(f(1600,{deposit_amount:275},{net:0,gross:0},0).deposit,275);
console.log("PASS - NET + VAT, legacy compatibility, partial deposit, mixed extras and custom rates");
