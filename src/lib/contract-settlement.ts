// Display-only agreement snapshot, never a second payment ledger.
export function contractSettlementLine(data:Record<string,string>,greek=false){
  if(data.agreed_settlement_confirmed!=="yes"||!/^\d+(?:\.\d{1,2})?$/.test(data.agreed_settlement_amount??""))return "";
  const amount=Number(data.agreed_settlement_amount);
  if(!Number.isFinite(amount)||amount<0)return "";
  return (greek?"ΣΥΜΦΩΝΗΜΕΝΟ ΠΛΗΡΩΤΕΟ ΕΞΟΦΛΗΣΗΣ: ":"AGREED FINAL PAYABLE: ")+amount.toFixed(2)+" EUR";
}
