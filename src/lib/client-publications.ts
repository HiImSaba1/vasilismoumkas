import "server-only";
import type {RowDataPacket} from "mysql2/promise";
import {getDatabase} from "./database";
import {publishInvoiceTerms} from "./client-document-overrides";
import {z} from "zod";

export type Kind="portal"|"invoice"|"contract";
type Row=RowDataPacket&{kind:Kind;revision:number;stage:string;content:string|Record<string,string>};
export async function publications(clientId:string){
  const [rows]=await getDatabase().query<Row[]>(`SELECT p.kind,p.revision,p.stage,p.content FROM client_publications p
    WHERE client_id=? AND revision=(SELECT MAX(r.revision) FROM client_publications r WHERE r.client_id=p.client_id AND r.kind=p.kind)`,[clientId]);
  return Object.fromEntries(rows.map(r=>[r.kind,{revision:r.revision,stage:r.stage,content:typeof r.content==="string"?JSON.parse(r.content):r.content}]));
}
export async function portalWelcome(clientId:string){
  const [rows]=await getDatabase().query<Row[]>("SELECT content FROM client_publications WHERE client_id=? AND kind='portal' AND stage='published' ORDER BY revision DESC LIMIT 1",[clientId]);
  const data=rows[0]?.content;
  return String((typeof data==="string"?JSON.parse(data):data)?.welcome??"");
}
const amount=z.string().regex(/^\d+(?:\.\d{1,2})?$/).transform(Number);
export async function writePublication(form:FormData){
  const {clientId,kind,revision,stage}=z.object({clientId:z.uuid(),kind:z.enum(["portal","invoice","contract"]),revision:z.coerce.number().int().nonnegative(),stage:z.enum(["draft","published"])}).parse(Object.fromEntries(form));
  const keys=kind==="portal"?["welcome"]:kind==="contract"?["contractText"]:["collectionName","total","vatRate","depositPercentage"];
  const content=Object.fromEntries(keys.map(k=>[k,z.string().trim().max(100000).parse(form.get(k))]));
  if(kind==="contract"&&form.has("settlementAmount")){
    content.settlementAmount=z.string().trim().max(30).parse(form.get("settlementAmount"));
    content.confirmSettlement=form.get("confirmSettlement")==="yes"?"yes":"no";
  }
  if(kind==="invoice"){
    content.pricingBasis=z.enum(["net","legacy-inclusive"]).parse(form.get("pricingBasis")??"legacy-inclusive");
    content.confirmBasisChange=form.get("confirmBasisChange")==="yes"?"yes":"no";
  }
  const db=await getDatabase().getConnection();
  try{
    await db.beginTransaction();
    const [clients]=await db.query<RowDataPacket[]>("SELECT lead_id FROM clients WHERE id=? FOR UPDATE",[clientId]);
    if(!clients.length)throw Error("Client missing");
    const [latest]=await db.query<Row[]>("SELECT revision FROM client_publications WHERE client_id=? AND kind=? ORDER BY revision DESC LIMIT 1 FOR UPDATE",[clientId,kind]);
    if((latest[0]?.revision??0)!==revision)throw Error("Stale revision");
    let previous=null;
    if(stage==="published"){
      if(kind==="portal"){
        z.string().min(1).max(4000).parse(content.welcome);
        const [links]=await db.query<RowDataPacket[]>("SELECT id FROM client_portals WHERE client_id=? AND status='active' FOR UPDATE",[clientId]);
        if(!links.length)throw Error("Inactive portal");
      }else{
        const [docs]=await db.query<RowDataPacket[]>("SELECT id,status,document_data FROM lead_document_records WHERE lead_id=? AND document_type=? FOR UPDATE",[clients[0].lead_id,kind]);
        const doc=docs[0];
        if(!doc||["signed","approved","paid"].includes(doc.status))throw Error("Protected document");
        previous=JSON.stringify(doc);
        if(kind==="contract"){
          z.string().min(50).parse(content.contractText);
          const data=typeof doc.document_data==="string"?JSON.parse(doc.document_data):doc.document_data;
          if(content.settlementAmount!==undefined){
            if(content.settlementAmount!=="")amount.pipe(z.number().nonnegative().max(99999999.99)).parse(content.settlementAmount);
            if((content.settlementAmount!==String(data.agreed_settlement_amount??"")||(content.settlementAmount!==""&&data.agreed_settlement_confirmed!=="yes"))&&content.confirmSettlement!=="yes")throw Error("Confirm the agreed settlement change.");
            data.agreed_settlement_amount=content.settlementAmount;
            data.agreed_settlement_confirmed=content.settlementAmount!==""?"yes":"no";
          }
          await db.execute("UPDATE lead_document_records SET document_data=?,status=IF(status='draft','ready',status) WHERE id=?",[JSON.stringify({...data,contract_text:content.contractText}),doc.id]);
        }else{
          const percent=amount.pipe(z.number().max(100));
          const terms=z.object({collectionName:z.string().min(1).max(255),total:amount.pipe(z.number().positive().max(99999999.99)),vatRate:percent,depositPercentage:percent}).parse(content);
          await publishInvoiceTerms(db,{clientId,...terms,pricingBasis:content.pricingBasis as "net"|"legacy-inclusive",confirmBasisChange:content.confirmBasisChange==="yes"});
        }
      }
    }
    await db.execute("INSERT INTO client_publications(client_id,kind,revision,stage,content,previous_record) VALUES (?,?,?,?,?,?)",[clientId,kind,revision+1,stage,JSON.stringify(content),previous]);
    await db.execute("INSERT INTO activity_log(client_id,event_type,summary) VALUES (?,'client-publication',?)",[clientId,kind+" · "+stage+" · v"+(revision+1)]);
    await db.commit();
  }catch(error){await db.rollback();throw error}finally{db.release()}
  return {clientId,stage};
}
