import "server-only";
import {contractSettlementLine} from "./contract-settlement";
import {pdfBrand,pdfFontFor,pdfUpper} from "./pdf-brand";

import fontkit from "@pdf-lib/fontkit";
import { PDFDocument,PDFFont,PDFPage } from "pdf-lib";
import type { RowDataPacket } from "mysql2/promise";
import { getDatabase } from "@/lib/database";
import { resolveContractForWorkflowProfile } from "@/lib/contract-templates";
import { questionnaireFieldLabel,questionnaireFields } from "@/lib/questionnaire-definitions";

export type DownloadableDocumentType="contract"|"questionnaire"|"invoice";
type Language="gr"|"en";

const safe=(value:string)=>value.normalize("NFKD").replace(/[^a-zA-Z0-9-]+/g,"-").replace(/^-|-$/g,"").slice(0,70)||"client";
const clean=(value:unknown)=>String(value??"").normalize("NFC").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g,"");
const parse=(value:unknown):Record<string,string>=>{
  if(value&&typeof value==="object"&&!Array.isArray(value))return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,clean(item)]));
  if(typeof value!=="string")return{};
  try{return parse(JSON.parse(value))}catch{return{content:clean(value)}}
};
const wrap=(value:string,font:PDFFont,size:number,width:number)=>{
  const output:string[]=[];
  for(const paragraph of clean(value).replace(/\r/g,"").split("\n")){
    if(!paragraph.trim()){output.push("");continue}
    let line="";
    for(const word of paragraph.split(/\s+/)){
      const next=line?`${line} ${word}`:word;
      if(line&&font.widthOfTextAtSize(next,size)>width){output.push(line);line=word}else line=next;
    }
    if(line)output.push(line);
  }
  return output;
};

const titles:Record<DownloadableDocumentType,Record<Language,string>>={
  questionnaire:{gr:"ΕΡΩΤΗΜΑΤΟΛΟΓΙΟ",en:"QUESTIONNAIRE"},
  contract:{gr:"ΣΥΜΦΩΝΗΤΙΚΟ",en:"AGREEMENT"},
  invoice:{gr:"ΟΙΚΟΝΟΜΙΚΗ ΣΥΝΟΨΗ",en:"PAYMENT SUMMARY"},
};
const eventLabels={wedding:{gr:"ΓΑΜΟΣ",en:"WEDDING"},baptism:{gr:"ΒΑΠΤΙΣΗ",en:"BAPTISM"}} as const;
const statusLabels:Record<Language,Record<string,string>>={
  gr:{draft:"ΠΡΟΣΧΕΔΙΟ",ready:"ΕΤΟΙΜΟ",sent:"ΑΠΕΣΤΑΛΜΕΝΟ",completed:"ΟΛΟΚΛΗΡΩΘΗΚΕ",signed:"ΥΠΟΓΕΓΡΑΜΜΕΝΟ",issued:"ΕΚΔΟΘΗΚΕ","part-paid":"ΜΕΡΙΚΩΣ ΠΛΗΡΩΜΕΝΟ",paid:"ΠΛΗΡΩΜΕΝΟ"},
  en:{draft:"DRAFT",ready:"READY",sent:"SENT",completed:"COMPLETED",signed:"SIGNED",issued:"ISSUED","part-paid":"PART PAID",paid:"PAID"},
};
const invoiceLabels:Record<Language,Record<string,string>>={
  gr:{client_name:"ΠΕΛΑΤΗΣ",client_email:"EMAIL",client_phone:"ΤΗΛΕΦΩΝΟ",client_address:"ΔΙΕΥΘΥΝΣΗ",collection_name:"ΕΠΙΛΕΓΜΕΝΗ ΣΥΛΛΟΓΗ",collection_details:"ΠΕΡΙΓΡΑΦΗ ΣΥΛΛΟΓΗΣ",collection_hours:"ΩΡΕΣ ΚΑΛΥΨΗΣ",collection_photographers:"ΦΩΤΟΓΡΑΦΟΙ",collection_images:"ΕΠΕΞΕΡΓΑΣΜΕΝΕΣ ΦΩΤΟΓΡΑΦΙΕΣ",collection_album_prints:"ΑΛΜΠΟΥΜ / ΕΚΤΥΠΩΣΕΙΣ",collection_extras:"ΕΠΙΠΛΕΟΝ ΠΑΡΟΧΕΣ",remaining_net:"ΥΠΟΛΟΙΠΟ ΚΑΘΑΡΗΣ ΑΞΙΑΣ",subtotal:"ΚΑΘΑΡΗ ΑΞΙΑ",vat_rate:"ΦΠΑ %",vat_amount:"ΠΟΣΟ ΦΠΑ",deposit_percentage:"ΠΡΟΚΑΤΑΒΟΛΗ %",deposit_net:"ΚΑΘΑΡΗ ΑΞΙΑ ΠΡΟΚΑΤΑΒΟΛΗΣ",deposit_vat:"ΦΠΑ ΠΡΟΚΑΤΑΒΟΛΗΣ",deposit_total:"ΣΥΝΟΛΟ ΠΡΟΚΑΤΑΒΟΛΗΣ",prepaid_amount:"ΚΑΤΑΧΩΡΗΜΕΝΕΣ ΠΛΗΡΩΜΕΣ",total:"ΣΥΝΟΛΟ",balance_due:"ΥΠΟΛΟΙΠΟ"},
  en:{client_name:"CLIENT",client_email:"EMAIL",client_phone:"PHONE",client_address:"ADDRESS",collection_name:"SELECTED COLLECTION",collection_details:"COLLECTION DETAILS",collection_hours:"COVERAGE HOURS",collection_photographers:"PHOTOGRAPHERS",collection_images:"EDITED IMAGES",collection_album_prints:"ALBUMS / PRINTS",collection_extras:"ADDITIONAL SERVICES",remaining_net:"REMAINING NET",subtotal:"NET VALUE",vat_rate:"VAT %",vat_amount:"VAT AMOUNT",deposit_percentage:"RETAINER %",deposit_net:"RETAINER NET VALUE",deposit_vat:"RETAINER VAT",deposit_total:"RETAINER TOTAL",prepaid_amount:"PAYMENTS RECORDED",total:"TOTAL",balance_due:"BALANCE DUE"},
};
const hiddenInvoiceKeys=new Set(["remaining_net","agreed_settlement_amount","agreed_settlement_confirmed","pricing_basis","financial_version","manual_total","installment_1_status","installment_1_amount","installment_1_due","payment_url","custom_questions","contract_text"]);

export async function getClientDocumentPdfData(clientId:string,type:DownloadableDocumentType){
  const[rows]=await getDatabase().query<(RowDataPacket&{couple_names:string;event_type:"wedding"|"baptism";event_date:string|null;language:"gr"|"en"|"el"|null;status:string|null;document_data:unknown})[]>("SELECT c.couple_names,c.event_type,DATE_FORMAT(c.event_date,'%Y-%m-%d') event_date,COALESCE(l.workflow_locale,o.language) language,d.status,d.document_data FROM clients c LEFT JOIN lead_document_records d ON d.lead_id=c.lead_id AND d.document_type=? LEFT JOIN leads l ON l.id=c.lead_id LEFT JOIN offers o ON o.id=c.accepted_offer_id WHERE c.id=? ORDER BY d.updated_at DESC LIMIT 1",[type,clientId]);
  const row=rows[0];
  if(!row)return null;
  const language:Language=row.language==="en"?"en":"gr";
  const data=parse(row.document_data);
  if(type==="contract")data.contract_text=resolveContractForWorkflowProfile(data.contract_text,row.event_type,language);
  return{coupleNames:clean(row.couple_names),eventType:row.event_type,eventDate:row.event_date,language,status:row.status??"draft",data};
}

export async function renderClientDocumentPdf(clientId:string,type:DownloadableDocumentType){
  const document=await getClientDocumentPdfData(clientId,type);
  if(!document)return null;
  const pdf=await PDFDocument.create();pdf.registerFontkit(fontkit);
  const brand=await pdfBrand(pdf);
  const {ink,paper,muted}=brand;
  const title=pdfUpper(titles[type][document.language]);
  const allText=Object.values(document.data).join("\n")+" "+document.coupleNames;
  const font=pdfFontFor(brand.body,brand.fallback,allText);
  let page:PDFPage;let y=0;
  // Full agreements use one A3 sheet to preserve readable text and padding.
  // Payment summaries/questionnaires remain A4.
  const pageWidth=type==="contract"?841.89:595.28;
  const pageHeight=type==="contract"?1190.55:841.89;
  const margin=36,width=pageWidth-margin*2;
  const addPage=()=>{
    page=pdf.addPage([pageWidth,pageHeight]);
    page.drawRectangle({x:0,y:0,width:pageWidth,height:pageHeight,color:paper});
    page.drawText("VASILIS MOUMKAS PHOTOGRAPHY",{x:margin,y:pageHeight-31,size:7,font:brand.body,color:ink});
    page.drawLine({start:{x:margin,y:pageHeight-43},end:{x:pageWidth-margin,y:pageHeight-43},thickness:.5,color:muted});
    y=pageHeight-67;
  };
  const line=(value:string,size=9,color=ink)=>{
    for(const text of wrap(value,font,size,width)){
      if(y<48)addPage();
      if(text)page.drawText(text,{x:margin,y,size,font,color});
      y-=text?size+3:4;
    }
  };
  addPage();
  const headingFont=pdfFontFor(brand.heading,brand.fallback,title);
  const titleSize=Math.min(32,32*width/Math.max(width,headingFont.widthOfTextAtSize(title,32)));
  page!.drawText(title,{x:margin,y,size:titleSize,font:headingFont,color:ink});
  y-=35;
  line(pdfUpper(document.coupleNames),11);
  const event=eventLabels[document.eventType][document.language];
  const status=pdfUpper(statusLabels[document.language][document.status]??document.status);
  line(event+" · "+(document.eventDate??(document.language==="gr"?"ΗΜΕΡΟΜΗΝΙΑ ΣΕ ΑΝΑΜΟΝΗ":"DATE PENDING"))+" · "+status,7,muted);
  y-=10;
  if(type==="contract"){
    const blocks=[document.data.contract_text||(document.language==="gr"?"Το συμφωνητικο προετοιμαζεται απο το studio.":"The agreement is being prepared by the studio.")];
    if(document.data.pricing_basis==="net")blocks.push(
      document.language==="gr"?"ΣΥΜΦΩΝΗΜΕΝΑ ΟΙΚΟΝΟΜΙΚΑ":"AGREED FINANCIAL SNAPSHOT",
      (document.language==="gr"?"ΠΡΟΚΑΤΑΒΟΛΗ: ":"DEPOSIT: ")+document.data.deposit_net+(document.language==="gr"?" EUR + ΦΠΑ ":" EUR + VAT ")+document.data.deposit_vat+" EUR = "+document.data.deposit_total+" EUR"
    );
    const settlement=contractSettlementLine(document.data,document.language==="gr");
    if(settlement)blocks.push(settlement);
    if(document.data.signed_name){
      blocks.push((document.language==="gr"?"ΑΠΟΔΟΧΗ ΑΠΟ: ":"ACCEPTED BY: ")+document.data.signed_name);
      if(document.data.signed_at)blocks.push(document.data.signed_at);
    }
    const content=blocks.join("\n\n");
    let chosen:{size:number;lines:string[]}|null=null;
    for(const size of [9,8.75,8.5,8.25,8]){
      const lines=wrap(content,font,size,width);
      const height=lines.reduce((sum,text)=>sum+(text?size+1.5:2.5),0);
      if(height<=y-48){chosen={size,lines};break}
    }
    if(!chosen)throw Error("Agreement exceeds the readable one-page layout. Review the content; no text was truncated.");
    for(const text of chosen.lines){
      if(text)page!.drawText(text,{x:margin,y,size:chosen.size,font,color:ink});
      y-=text?chosen.size+1.5:2.5;
    }
  }else if(type==="questionnaire"){
    for(const field of questionnaireFields(document.eventType,document.language,document.data)){
      if(y<90)addPage();
      line(pdfUpper(questionnaireFieldLabel(document.eventType,document.language,field.name,document.data)),7,muted);
      line(document.data[field.name]||"—");y-=6;
    }
  }else{
    line(document.language==="gr"?"Οικονομική σύνοψη / αίτημα πληρωμής, όχι φορολογικό παραστατικό.":"Studio payment summary / request, not a fiscal invoice.",8,muted);y-=12;
    const monetary=new Set(["subtotal","vat_amount","deposit_net","deposit_vat","deposit_total","total","prepaid_amount","balance_due"]);
    const entries=Object.entries(document.data).filter(([key,value])=>!key.startsWith("signed_")&&!hiddenInvoiceKeys.has(key)&&value!=="");
    for(const [key,value]of entries.filter(([key])=>!monetary.has(key))){
      if(y<90)addPage();
      line(pdfUpper(invoiceLabels[document.language][key]??key.replaceAll("_"," ")),7,muted);line(value);y-=5;
    }
    const amounts=entries.filter(([key])=>monetary.has(key));
    for(let i=0;i<amounts.length;i+=2){
      const cells=amounts.slice(i,i+2).map(([key,value])=>({
        key,label:wrap(pdfUpper(invoiceLabels[document.language][key]??key),font,7,239),
        value:wrap(value+" EUR",font,14,239)
      }));
      const height=Math.max(...cells.map(cell=>cell.label.length*9+cell.value.length*17+22));
      if(y-height<48)addPage();
      cells.forEach((cell,index)=>{
        const x=margin+index*267.64;
        page!.drawRectangle({x,y:y-height,width:255.64,height,borderColor:muted,borderWidth:.4});
        let cy=y-14;
        for(const label of cell.label){page!.drawText(label,{x:x+8,y:cy,size:7,font,color:muted});cy-=9}
        cy-=7;
        for(const value of cell.value){page!.drawText(value,{x:x+8,y:cy,size:14,font,color:ink});cy-=17}
      });
      y-=height+8;
    }
  }
  const pages=pdf.getPages();
  pages.forEach((item,index)=>item.drawText("vasilismoumkas.com · "+(index+1)+"/"+pages.length,{x:36,y:25,size:7,font:brand.body,color:muted}));
  return {bytes:await pdf.save(),filename:"vasilis-moumkas-"+type+"-"+safe(document.coupleNames)+".pdf"};
}
