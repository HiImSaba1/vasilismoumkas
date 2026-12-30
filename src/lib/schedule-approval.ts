import "server-only";
import type {RowDataPacket} from "mysql2/promise";
import {getDatabase} from "./database";
import {approvalKey,type ApprovalInput} from "./pilot-communication";

type Scope={leadId?:string|null;clientId?:string|null;offerId?:number|null};
export async function scheduleApproval(scope:Scope,message:ApprovalInput,recipient:string){
 const [rows]=await getDatabase().query<RowDataPacket[]>(`SELECT
   c.id client_id,l.id lead_id,o.id offer_id,c.email client_email,l.email lead_email,
   o.client_email offer_email,o.slug, SHA2(o.payload,256) offer_version,o.language,
   o.expires_at, o.event_type offer_type,c.event_type client_type,l.event_type lead_type,
   COALESCE(o.client_name,c.couple_names,l.couple_names) names,
   COALESCE(c.event_date,l.event_date) event_date,l.workflow_locale,
   COALESCE(c.ceremony_location,l.ceremony_location) ceremony,
   COALESCE(c.reception_location,l.reception_location) reception,
   (SELECT SHA2(d.document_data,256) FROM lead_document_records d
     WHERE d.lead_id=COALESCE(c.lead_id,l.id) AND d.document_type='invoice' LIMIT 1) invoice_snapshot,
   (SELECT public_slug FROM client_portals WHERE client_id=c.id AND status='active' LIMIT 1) portal,
   (SELECT slug FROM timelines WHERE client_id=c.id AND status='published' ORDER BY updated_at DESC LIMIT 1) timeline
   FROM (SELECT 1 anchor) a LEFT JOIN clients c ON c.id=? LEFT JOIN leads l ON l.id=?
   LEFT JOIN offers o ON o.id=?`,[scope.clientId??null,scope.leadId??null,scope.offerId??null]);
 const row=rows[0];
 const current=scope.clientId?row.client_email:row.lead_email;
 if(!current||current.toLowerCase()!==recipient.toLowerCase()||(scope.offerId&&!row.offer_id)){
   throw Error("Review required: recipient or offer changed. Compose again.");
 }
 const [extras]=await getDatabase().query<RowDataPacket[]>(
   "SELECT id,quantity,unit_price,vat_rate,price_includes_vat,title_el,title_en,coverage_scope FROM client_extra_services WHERE client_id=? AND status='agreed' ORDER BY id",
   [scope.clientId??row.client_id??null]);
 return approvalKey(message,{...row,agreed_extras:extras,origin:process.env.NEXT_PUBLIC_SITE_URL, gallery:process.env.NEXT_PUBLIC_RECENT_GALLERY_URL});
}
