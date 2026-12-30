import {invoiceFigures} from "./invoice-figures";
import type { EmailTemplate } from "@/lib/email-templates";
import { readEmailComposition,serializeEmailComposition } from "./email-composition";

const euro=(value:number)=>`${new Intl.NumberFormat("el-GR",{minimumFractionDigits:Number.isInteger(value)?0:2,maximumFractionDigits:2}).format(value)}€`;
// Confirmed production005/el paragraph (wedding v5). Match the complete
// paragraph only: agreement-reading/signing instructions and custom copy stay.
const stale005Paragraph="Η προκαταβολή για την κράτηση της ημερομηνίας σας είναι το 25% της συνολικής συμφωνημένης αμοιβής. Το ακριβές ποσό, ο ΦΠΑ και το υπόλοιπο αναφέρονται στο προσωπικό σας συμφωνητικό.";
const portal005Paragraph="Το ακριβές ποσό της προκαταβολής, ο ΦΠΑ, οι καταχωρημένες πληρωμές και το τρέχον υπόλοιπο εμφανίζονται στο προσωπικό σας Client Portal.";
const stale005EnglishParagraph="The deposit to reserve your date is 25% of the total agreed fee. The exact amount, VAT and remaining balance are set out in your personal agreement.";
const portal005EnglishParagraph="The exact deposit amount, VAT, recorded payments and current balance are available in your personal Client Portal.";
function correct005Paragraph(value:string,locale:"el"|"en"){
  const stale=locale==="el"?stale005Paragraph:stale005EnglishParagraph;
  const replacement=locale==="el"?portal005Paragraph:portal005EnglishParagraph;
  return value.split(/(\r?\n[\t ]*\r?\n)/).map(block=>block===stale?replacement:block).join("");
}
export function clientEmailFinancialValues(figures?:ReturnType<typeof invoiceFigures>){
  const f=figures??invoiceFigures(0,{},{net:0,gross:0},0);
  return {deposit_percent:f.percent+"%",vat_rate:f.vatRate+"%",deposit_net_amount:euro(f.depositNet),
    deposit_vat_amount:euro(f.depositVat),deposit_total_amount:euro(f.deposit),remaining_net_amount:euro(f.remainingNet)};
}
export function withClientFinancialParagraph(template:EmailTemplate):EmailTemplate{
  if(template.id!=="005")return template;
  const structured=readEmailComposition(template.bodyText);
  if(structured){
    const correct=(value:string)=>correct005Paragraph(value,template.locale);
    const updated=withClientFinancialParagraph({...template,bodyText:correct(structured.introduction)});
    const buttonLabel=template.locale==="el"&&structured.buttonLabel.trim()==="View Client Portal"
      ?"Προβολή Client Portal":structured.buttonLabel;
    const sections=structured.sections.map(section=>{
      if(section.type==="text"||section.type==="columns")return {...section,title:correct(section.title),text:correct(section.text)};
      return section;
    });
    return{...updated,bodyText:serializeEmailComposition({...structured,buttonLabel,sections,title:correct(structured.title),greeting:correct(structured.greeting),closing:correct(structured.closing),introduction:updated.bodyText,
      gallery:{...structured.gallery,title:correct(structured.gallery.title),text:correct(structured.gallery.text)},video:{...structured.video,title:correct(structured.video.title),text:correct(structured.video.text),disclaimer:correct(structured.video.disclaimer)}})};
  }
  const greek=template.locale==="el";
  const paragraph=greek
    ?`Για την οριστική κράτηση της ημερομηνίας απαιτείται προκαταβολή {{deposit_percent}} επί της συλλογής, η οποία υπολογίζεται ως εξής:\n\nΚαθαρή αξία προκαταβολής: {{deposit_net_amount}}\n\nΦΠΑ {{vat_rate}}: {{deposit_vat_amount}}\n\nΣυνολικό ποσό προκαταβολής: {{deposit_total_amount}}\n\nΜπορείτε να δείτε τις καταχωρημένες πληρωμές και το τρέχον υπόλοιπο στο προσωπικό σας Client Portal.`
    :`To reserve your date, a {{deposit_percent}} deposit on the collection is required and is calculated as follows:\n\nNet deposit amount: {{deposit_net_amount}}\n\nVAT {{vat_rate}}: {{deposit_vat_amount}}\n\nTotal deposit amount: {{deposit_total_amount}}\n\nYou can view recorded payments and your current balance in your personal Client Portal.`;
  const body=correct005Paragraph(template.bodyText,template.locale);
  const starts=["Για την οριστική κράτηση της ημερομηνίας","To reserve your date, a"];
  const start=starts.map(value=>body.indexOf(value)).filter(index=>index>=0).sort((a,b)=>a-b)[0]??-1;
  const anchors=["Μπορείτε να συμπληρώσετε το ερωτηματολόγιο","Δεν χρειάζεται να βιαστείτε","You can complete the questionnaire","You can review the questionnaire","Kind regards","Με εκτίμηση"];
  const next=anchors.map(value=>body.indexOf(value,start>=0?start:0)).filter(index=>index>=0).sort((a,b)=>a-b)[0]??-1;
  let bodyText=body;
  if(body.includes(paragraph))bodyText=body;
  else if(start>=0&&next>start)bodyText=`${body.slice(0,start)}${paragraph}\n\n${body.slice(next)}`;
  else if(next>=0)bodyText=`${body.slice(0,next)}${paragraph}\n\n${body.slice(next)}`;
  else bodyText=`${body.trim()}\n\n${paragraph}`;
  return{...template,bodyText,allowedPlaceholders:[...new Set([...template.allowedPlaceholders,"deposit_percent","vat_rate","deposit_net_amount","deposit_vat_amount","deposit_total_amount","remaining_net_amount"])]};
}
