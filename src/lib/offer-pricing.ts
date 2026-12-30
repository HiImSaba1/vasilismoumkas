import {invoiceFigures} from "./invoice-figures";

export function offerPricing(payload:Record<string,unknown>,price:unknown){
  const raw=String(price??"").trim().replace(",",".");
  if(!/^\d+(?:\.\d{1,2})?$/.test(raw))throw Error("Invalid collection price");
  const base=Number(raw);
  if(base<=0||base>99999999.99)throw Error("Invalid collection price");
  return invoiceFigures(base,{
    pricing_basis:payload.pricing_basis==="net"?"net":"legacy-inclusive",
    vat_rate:payload.pricing_basis==="net"?24:payload.vat_rate,
    deposit_percentage:payload.deposit_percentage??25
  },{net:0,gross:0},0);
}

export function validateOfferPricing(payload:Record<string,unknown>){
  if(payload.pricing_basis!=="net")return;
  for(const key of payload.type==="baptism"?["b1","b2"]:["c1","c2","c3"]){
    const item=payload[key];
    if(!item||typeof item!=="object"||Array.isArray(item))throw Error("Missing priced collection");
    offerPricing(payload,(item as Record<string,unknown>).p);
  }
}

export function offerInvoiceTerms(payload:Record<string,unknown>,price:unknown){
  if(payload.pricing_basis!=="net")return {};
  const f=offerPricing(payload,price);
  return {pricing_basis:"net",financial_version:"2",manual_total:String(f.collectionNet),
    subtotal:String(f.net),vat_rate:String(f.vatRate),vat_amount:String(f.vat),
    total:String(f.gross),deposit_percentage:String(f.percent),deposit_net:String(f.depositNet),
    deposit_vat:String(f.depositVat),deposit_total:String(f.deposit),balance_due:String(f.gross),
    remaining_net:String(f.remainingNet)};
}

export function offerPricingLines(payload:Record<string,unknown>,price:unknown,greek=false){
  if(payload.pricing_basis!=="net")return [];
  const f=offerPricing(payload,price);
  return [
    (greek?"ΚΑΘΑΡΗ ΑΞΙΑ":"NET VALUE")+" EUR "+f.net.toFixed(2),
    (greek?"ΦΠΑ 24%":"VAT 24%")+" EUR "+f.vat.toFixed(2),
    (greek?"ΣΥΝΟΛΟ":"TOTAL")+" EUR "+f.gross.toFixed(2),
    (greek?"ΠΡΟΚΑΤΑΒΟΛΗ":"DEPOSIT")+" EUR "+f.depositNet.toFixed(2)+(greek?" + ΦΠΑ EUR ":" + VAT EUR ")+f.depositVat.toFixed(2)+" = EUR "+f.deposit.toFixed(2)
  ];
}
