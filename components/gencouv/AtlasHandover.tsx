"use client";
import {useState} from "react";
import {useRouter} from "next/navigation";
type RequestItem={chat_id:number;first_name:string;handover_requested_at:string|null};
export default function AtlasHandover({requests}:{requests:RequestItem[]}) {
 const [busy,setBusy]=useState<number|null>(null),[status,setStatus]=useState("");const router=useRouter();
 async function resolve(chatId:number) {
  setBusy(chatId);setStatus("");
  try {const response=await fetch("/api/dashboard/gencouv/atlas/handover",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chatId})});const result=await response.json();if(!response.ok)throw new Error(result.error || "Unable to update request.");setStatus("Request marked resolved.");router.refresh();}
  catch(error){setStatus(error instanceof Error?error.message:"Unable to update request.");}finally{setBusy(null);}
 }
 return <div>{requests.length?<ul>{requests.map(item=><li key={item.chat_id} style={{marginBottom:12}}>{item.first_name || "Unknown"} · {item.chat_id} · {item.handover_requested_at?new Date(item.handover_requested_at).toLocaleString("en",{timeZone:"UTC"})+" UTC":"Time unavailable"} <button type="button" disabled={busy!==null} onClick={()=>resolve(item.chat_id)}>Mark resolved</button></li>)}</ul>:<p>No open requests.</p>}{status && <p role="status">{status}</p>}</div>;
}
