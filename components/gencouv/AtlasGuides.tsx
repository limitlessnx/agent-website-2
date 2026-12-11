"use client";
import {useState} from "react";
import {useRouter} from "next/navigation";

type Guide={step:string;instruction:string;media_url:string|null};
export default function AtlasGuides({guides}:{guides:Guide[]}) {
 const [step,setStep]=useState("register"),[instruction,setInstruction]=useState(guides.find(g=>g.step==="register")?.instruction || ""),[mediaUrl,setMediaUrl]=useState(guides.find(g=>g.step==="register")?.media_url || ""),[status,setStatus]=useState(""),[busy,setBusy]=useState(false);
 const router=useRouter();
 function selectStep(value:string) {setStep(value);setInstruction(guides.find(g=>g.step===value)?.instruction || "");setMediaUrl(guides.find(g=>g.step===value)?.media_url || "");setStatus("");}
 async function save(event:React.FormEvent) {
  event.preventDefault();setBusy(true);setStatus("");
  try {
   const response=await fetch("/api/dashboard/gencouv/atlas/guides",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({step,instruction,mediaUrl})});
   const data=await response.json();if(!response.ok)throw new Error(data.error || "Unable to save guidance.");
   setStatus("Guidance saved. It is used only when editable guides are enabled.");router.refresh();
  } catch(error) {setStatus(error instanceof Error?error.message:"Unable to save guidance.");}
  finally {setBusy(false);}
 }
 return <form onSubmit={save} style={{display:"grid",gap:12,maxWidth:700}}>
  <label>Onboarding step<br/><select value={step} onChange={e=>selectStep(e.target.value)}><option value="register">Registration</option><option value="account">Trading account</option><option value="funding">Funding</option><option value="connect">Strategy subscription</option></select></label>
  <label>Additional guidance<br/><textarea value={instruction} onChange={e=>setInstruction(e.target.value)} maxLength={500} rows={4} style={{width:"100%"}} /></label>
  <label>Official instructional media URL (optional)<br/><input type="url" value={mediaUrl} onChange={e=>setMediaUrl(e.target.value)} style={{width:"100%"}} placeholder="https://lirunex.com/..." /></label>
  <p>Use concise instructions without figures, links or credentials. Media links must point to an approved official domain. Atlas always adds its credential-safety warning.</p>
  <button className="admin-button" type="submit" disabled={busy}>{busy?"Saving…":"Save guidance"}</button>{status && <span role="status">{status}</span>}
 </form>;
}
