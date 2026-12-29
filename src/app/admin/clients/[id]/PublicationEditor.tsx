"use client";
import {useState,useTransition} from "react";
import type {Kind} from "@/lib/client-publications";
import {savePublicationAction} from "./actions";

const labels:Record<string,string>={welcome:"Portal welcome message",contractText:"Agreement content",collectionName:"Collection",total:"Collection including VAT, excluding extras (€)",vatRate:"VAT rate (%)",depositPercentage:"Deposit percentage (%)"};
type Version={revision:number;stage:string;content:Record<string,string>};
function markEditorReady(element:HTMLDetailsElement|null){
  if(element)element.dataset.ready="true";
}
export function PublicationEditor({clientId,kind,fields,version}:{clientId:string;kind:Kind;fields:Record<string,string>;version?:Version}){
  const [values,setValues]=useState(version && (version.stage==="draft"||kind==="portal")?version.content:fields);
  const [preview,setPreview]=useState(false);
  const [pending,start]=useTransition();
  const [message,setMessage]=useState("");
  function save(stage:"draft"|"published"){
    if(!clientId)return;
    const form=new FormData();
    for(const [key,value] of Object.entries(values))form.set(key,value);
    form.set("clientId",clientId);
    form.set("kind",kind);
    form.set("stage",stage);
    form.set("revision",String(version?.revision??0));
    start(async()=>{
      const result=await savePublicationAction(form);
      setMessage(result==="draft"?"Private draft saved":result==="published"?"Published without sending email":result);
      setPreview(false);
    });
  }
  return <details ref={markEditorReady} className="min-w-0 border border-ink-black/15 bg-white p-4" data-editor={kind}>
    <summary className="cursor-pointer text-xs uppercase">{kind==="portal"?"Edit portal":kind==="contract"?"Edit agreement":"Edit invoice terms"}{version&&<span> · {version.stage} v{version.revision}</span>}</summary>
    <fieldset disabled={pending} className="mt-4 grid min-w-0 gap-4">
      {Object.entries(values).map(([name,value])=>{
        const props={name,value,className:"w-full min-w-0 border p-3 text-base normal-case",onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>{
          setValues({...values,[name]:e.target.value});setPreview(false);setMessage("");
        }};
        return <label key={name} className="grid min-w-0 gap-1 text-xs uppercase">{labels[name]}
          {name==="contractText"||name==="welcome"?<textarea {...props} rows={name==="welcome"?5:16}/>:<input {...props} inputMode={name==="collectionName"?"text":"decimal"}/>}
        </label>;
      })}
      <div className="flex flex-wrap gap-2 text-xs">
        <button type="button" className="border p-3" onClick={()=>save("draft")}>Save private draft</button>
        <button type="button" className="border p-3" onClick={()=>setPreview(true)}>Preview changes</button>
      </div>
      {preview&&<div className="grid gap-3 bg-soft-white p-4">
        {Object.entries(values).map(([key,value])=><div key={key}><strong>{labels[key]}</strong><p data-admin-locale-isolated="true" className="whitespace-pre-wrap break-words">{value}</p></div>)}
        <button type="button" className="bg-ink-black p-3 text-white" onClick={()=>save("published")}>Publish these changes</button>
      </div>}
    </fieldset>
    <p role="status">{pending?"Saving…":message}</p>
  </details>;
}
