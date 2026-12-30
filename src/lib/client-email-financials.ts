import {invoiceFigures} from "./invoice-figures";
import type { EmailTemplate } from "@/lib/email-templates";
import { readEmailComposition,serializeEmailComposition } from "./email-composition";

const euro=(value:number)=>`${new Intl.NumberFormat("el-GR",{minimumFractionDigits:Number.isInteger(value)?0:2,maximumFractionDigits:2}).format(value)}€`;
export function clientEmailFinancialValues(figures?:ReturnType<typeof invoiceFigures>){
  const f=figures??invoiceFigures(0,{},{net:0,gross:0},0);
  return {deposit_percent:f.percent+"%",vat_rate:f.vatRate+"%",deposit_net_amount:euro(f.depositNet),
    deposit_vat_amount:euro(f.depositVat),deposit_total_amount:euro(f.deposit),remaining_net_amount:euro(f.remainingNet)};
}
export function withClientFinancialParagraph(template:EmailTemplate):EmailTemplate{
  if(template.id!=="005")return template;
  const structured=readEmailComposition(template.bodyText);
  if(structured){
    const updated=withClientFinancialParagraph({...template,bodyText:structured.introduction});
    const buttonLabel=template.locale==="el"&&structured.buttonLabel.trim()==="View Client Portal"
      ?"Προβολή Client Portal":structured.buttonLabel;
    return{...updated,bodyText:serializeEmailComposition({...structured,buttonLabel,introduction:updated.bodyText})};
  }
  const greek=template.locale==="el";
  const paragraph=greek
    ?`Για την οριστική κράτηση της ημερομηνίας απαιτείται προκαταβολή {{deposit_percent}} επί της συλλογής, η οποία υπολογίζεται ως εξής:\n\nΚαθαρή αξία προκαταβολής: {{deposit_net_amount}}\n\nΦΠΑ {{vat_rate}}: {{deposit_vat_amount}}\n\nΣυνολικό ποσό προκαταβολής: {{deposit_total_amount}}\n\nΜπορείτε να δείτε τις καταχωρημένες πληρωμές και το τρέχον υπόλοιπο στο προσωπικό σας Client Portal.`
    :`To reserve your date, a {{deposit_percent}} deposit on the collection is required and is calculated as follows:\n\nNet deposit amount: {{deposit_net_amount}}\n\nVAT {{vat_rate}}: {{deposit_vat_amount}}\n\nTotal deposit amount: {{deposit_total_amount}}\n\nYou can view recorded payments and your current balance in your personal Client Portal.`;
  const body=template.bodyText;
  const starts=["Για την οριστική κράτηση της ημερομηνίας","To reserve your date, a"];
  const start=starts.map(value=>body.indexOf(value)).filter(index=>index>=0).sort((a,b)=>a-b)[0]??-1;
  const anchors=["Μπορείτε να συμπληρώσετε το ερωτηματολόγιο","Δεν χρειάζεται να βιαστείτε","You can complete the questionnaire","You can review the questionnaire","Kind regards","Με εκτίμηση"];
  const next=anchors.map(value=>body.indexOf(value,start>=0?start:0)).filter(index=>index>=0).sort((a,b)=>a-b)[0]??-1;
  let bodyText=body;
  if(start>=0&&next>start)bodyText=`${body.slice(0,start)}${paragraph}\n\n${body.slice(next)}`;
  else if(next>=0)bodyText=`${body.slice(0,next)}${paragraph}\n\n${body.slice(next)}`;
  else bodyText=`${body.trim()}\n\n${paragraph}`;
  return{...template,bodyText,allowedPlaceholders:[...new Set([...template.allowedPlaceholders,"deposit_percent","vat_rate","deposit_net_amount","deposit_vat_amount","deposit_total_amount","remaining_net_amount"])]};
}
