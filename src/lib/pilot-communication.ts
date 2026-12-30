import {createHash} from "node:crypto";
import {addAthensCalendarDays} from "./athens-time";

export const proposedMessages=[
 ["Introduction · missing details","Γνωριμία · ελλιπή στοιχεία"],
 ["Proposal","Προσφορά"],["Follow-up · day 3","Υπενθύμιση · ημέρα 3"],
 ["Final follow-up · day 10","Τελευταία υπενθύμιση · ημέρα 10"],
 ["Welcome","Καλωσόρισμα"],["Agreement","Συμφωνητικό"],
 ["Deposit request","Αίτημα προκαταβολής"],["Confirmed receipt only","Μόνο επιβεβαιωμένη είσπραξη"],
 ["Timeline","Χρονοδιάγραμμα"],["Thank you / delivery · undecided","Ευχαριστήριο / παράδοση · εκκρεμεί"],
 ["Receipt · inactive","Απόδειξη · ανενεργό"]
] as const;

export function proposedDates(lastSent:Date){
 return {days002:addAthensCalendarDays(lastSent,3),days003:addAthensCalendarDays(lastSent,10)};
}

export type ApprovalInput={
 templateId:string;locale:"el"|"en";eventType:"wedding"|"baptism";version:number;
 subject:string;bodyText:string;headerImage?:string|null;
};
export function approvalKey(message:ApprovalInput,context:Record<string,unknown>){
 const {templateId,locale,eventType,version,subject,bodyText,headerImage}=message;
 const fields=Object.keys(context).sort().map(key=>[key,context[key]]);
 return createHash("sha256").update(JSON.stringify([1,templateId,locale,eventType,version,subject,bodyText,headerImage??null,fields])).digest("hex");
}
export function followupBlocked(code:string,replied:boolean,status:string|null){
 return ["002","003"].includes(code)&&(replied||!["sent","viewed"].includes(status??""));
}
export function canRetry(status:string,attempts:number,recorded:boolean,reason:string|null){
 return status==="failed"&&attempts<3&&!recorded&&!reason?.startsWith("Review required:");
}
