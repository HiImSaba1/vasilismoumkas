import {proposedMessages} from "@/lib/pilot-communication";
import {workflowTemplateRegistry} from "@/lib/workflow-template-registry";
import {getFollowupSettings} from "@/lib/followup-settings";

export async function CommunicationMigration(){
 const settings=await getFollowupSettings();
 return <details className="mt-6 min-w-0 border p-4">
   <summary className="cursor-pointer">Communication migration · read-only / ΜΕΤΑΒΑΣΗ ΕΠΙΚΟΙΝΩΝΙΑΣ</summary>
   <p className="mt-3 text-sm">Current follow-ups: {settings.days002}/{settings.days003} days. Proposed: 3/10 days from the same last sent offer. Not activated. / Δεν ενεργοποιήθηκε.</p>
   <div className="mt-4 grid gap-3 md:grid-cols-2">{proposedMessages.map(([en,el],index)=>{
     const code=String(index).padStart(3,"0");
     const current=workflowTemplateRegistry[code as keyof typeof workflowTemplateRegistry];
     return <div key={code} className="min-w-0 border p-3 text-sm"><strong>{code}</strong><p>Current: {current?.title??"Inactive"}</p><p>Proposed: {en} / {el}</p></div>;
   })}</div>
   <p className="mt-3 text-sm">No templates, sent history or queued jobs are changed by this comparison. Template 010 remains inactive.</p>
 </details>;
}
