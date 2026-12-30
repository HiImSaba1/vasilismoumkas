import {roundMoney as round} from "./extra-financials";

type Terms = Record<string,unknown>;
function numberField(value:unknown,fallback:number){
  const n=Number(String(value??"").trim().replace(",",".").replace(/%$/,""));
  return value!=null && String(value).trim() && Number.isFinite(n) && n>=0 ? n : fallback;
}

// Unmarked historic records retain their inclusive interpretation.
// Explicit NET terms add VAT; extras retain their own agreed rates.
export function invoiceFigures(base:number,data:Terms,extras:{net:number;gross:number},paid:number){
  const vatRate=numberField(data.vat_rate,24);
  const legacy=numberField(data.deposit_amount,0);
  const explicit=numberField(data.deposit_percentage,-1);
  const fixed=explicit<0 && legacy>0;
  const percent=fixed && base>0 ? round(legacy*100/base) : explicit<0?25:explicit;
  const pricingBasis=data.pricing_basis==="net"?"net":"legacy-inclusive";
  const target=fixed?legacy:Math.round(Math.round(base*100)*Math.round(percent*100)/10000)/100;
  const depositNet=pricingBasis==="net"&&!fixed?target:round(target/(1+vatRate/100));
  const deposit=pricingBasis==="net"&&!fixed?round(depositNet+round(depositNet*vatRate/100)):target;
  const collectionNet=pricingBasis==="net"?round(base):round(base/(1+vatRate/100));
  const collectionVat=pricingBasis==="net"?round(collectionNet*vatRate/100):round(base-collectionNet);
  const net=round(collectionNet+extras.net);
  const gross=round(collectionNet+collectionVat+extras.gross);
  return {pricingBasis,collectionNet,collectionVat,gross,net,vat:round(gross-net),vatRate,percent,deposit,depositNet,
    depositVat:round(deposit-depositNet),remainingNet:round(Math.max(0,net-depositNet)),
    depositDue:round(Math.max(0,deposit-paid)),balance:round(Math.max(0,gross-paid)),
    status:paid>=gross&&gross>0?"paid" as const:paid>0?"part-paid" as const:"issued" as const};
}
