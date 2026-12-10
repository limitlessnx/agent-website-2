"use client";
import {useState} from "react";
import {useRouter} from "next/navigation";

export default function AtlasCampaignSpend() {
 const [source,setSource]=useState(""),[amount,setAmount]=useState(""),[status,setStatus]=useState(""),[busy,setBusy]=useState(false);
 const router=useRouter();
 async function save(event:React.FormEvent) {
  event.preventDefault();setBusy(true);setStatus("");
  try {
   const response=await fetch("/api/dashboard/gencouv/atlas/spend",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({source,amount})});
   const data=await response.json();
   if(!response.ok) throw new Error(data.error || "Unable to save expenditure.");
   setStatus("Expenditure saved. No advertising was purchased.");router.refresh();
  } catch(error) {setStatus(error instanceof Error?error.message:"Unable to save expenditure.");}
  finally {setBusy(false);}
 }
 return <form onSubmit={save} style={{display:"flex",flexWrap:"wrap",gap:12,alignItems:"end"}}>
  <label>Campaign code<br/><input required pattern="[A-Za-z0-9_-]{1,64}" maxLength={64} value={source} onChange={e=>setSource(e.target.value)} placeholder="tiktok_creative_a" /></label>
  <label>Total spend (USD)<br/><input required inputMode="decimal" pattern="[0-9]{1,10}(\.[0-9]{1,2})?" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="0.00" /></label>
  <button className="admin-button" disabled={busy} type="submit">{busy?"Saving…":"Save spend"}</button>
  {status && <span role="status">{status}</span>}
 </form>;
}
