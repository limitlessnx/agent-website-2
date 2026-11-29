"use client";
import { personalizeGencouvMessage } from "@/lib/gencouv-personalization";
import { useCallback, useEffect, useRef, useState } from "react";
import GencouvMessageTemplates, { useGencouvMessageTemplates } from "@/components/gencouv/GencouvMessageTemplates";
import Link from "next/link";
import { type GencouvImport, gencouvUploadLabel } from "@/lib/gencouv-imports";
type Category={id:string;name:string};
type Contact={id:string;email:string;full_name:string|null;eligible:boolean;reason:string};
type Audience={total:number;eligible:number;suppressed:number;unverified:number;reserved?:number;invalid?:number;truncated:boolean;contacts:Contact[]};
type Campaign={id:string;from_email:string;subject:string;text_body:string;status:string;category_id:string|null};
export const gencouvResendSenders = ["info@gencouv.com", "support@gencouv.com", "onboarding@gencouv.com"];
type BrevoDomain = { domain: string; authenticated: boolean; senders: string[] };
type Settings={enabled:boolean;daily_limit:number;manual_daily_limit:number;worker_verified:boolean};
export default function GencouvBulkCampaigns({uploadedList}: {uploadedList?: GencouvImport|null}){
  const [uploads,setUploads]=useState<GencouvImport[]>([]);
  const [importsReady,setImportsReady]=useState(false);
  // Keep server-rendered fields disabled until their input handlers are hydrated.
  const [interactive,setInteractive]=useState(false);
  const [importBatchId,setImportBatchId]=useState<string|null>(null);
  const [appliedUpload,setAppliedUpload]=useState<GencouvImport|null>(null);
  const messageLibrary=useGencouvMessageTemplates();
  const [brevo,setBrevo]=useState<{configured:boolean;reachable:boolean;verifiedSenders:string[];domains:BrevoDomain[];accountCredits:number|null;sendingAvailable:boolean;domainAuthenticated?:boolean;remaining?:number|null;used?:number|null;resendUsed?:number|null;note?:string}|null>(null);
  const [provider,setProvider]=useState<"resend"|"brevo">("resend");
  const [brevoDomain, setBrevoDomain] = useState("");
  const [brevoChecking,setBrevoChecking]=useState(false);
  async function checkBrevo(){setBrevoChecking(true);try{const response=await fetch("/api/dashboard/gencouv/brevo-readiness",{cache:"no-store"});if(!response.ok)throw new Error("Unavailable");setBrevo(await response.json());}catch{setBrevo(null);}finally{setBrevoChecking(false);}}
  const [categories,setCategories]=useState<Category[]>([]),[campaigns,setCampaigns]=useState<Campaign[]>([]),[settings,setSettings]=useState<Settings|null>(null);
  const [campaignId,setCampaignId]=useState(""),[category,setCategory]=useState(""),[audience,setAudience]=useState<Audience|null>(null),[selected,setSelected]=useState<string[]>([]);
  const [from,setFrom]=useState("info@gencouv.com"),[subject,setSubject]=useState(""),[message,setMessage]=useState("");
  const [confirmed,setConfirmed]=useState(false),[consentConfirmed,setConsentConfirmed]=useState(false),[reviewed,setReviewed]=useState(false);
  const [busy,setBusy]=useState(false),[status,setStatus]=useState(""),[error,setError]=useState(""),[batch,setBatch]=useState<{batch_id:string;status:string}|null>(null);
  const [requestId,setRequestId]=useState<string|null>(null);
  const submissionLock=useRef(false),messageInput=useRef<HTMLTextAreaElement|null>(null);
  const [previewContactId,setPreviewContactId]=useState("");
  const resetReview=()=>{setConfirmed(false);setReviewed(false);setBatch(null);setRequestId(null);};
  const refresh=useCallback(async()=>{
    const resources=await Promise.allSettled(["outbound-settings","categories","campaigns","contact-import?view=imports"].map(async name=>{const response=await fetch(`/api/dashboard/gencouv/${name}`,{cache:"no-store"});const data=await response.json();if(!response.ok)throw new Error(data.error||`${name} unavailable.`);return data;}));
    const [state,groups,drafts,imports]=resources;
    if(state.status==="fulfilled")setSettings(state.value);else{setSettings(null);setError("Automation settings unavailable. Manual sending remains independent.");}
    if(groups.status==="fulfilled")setCategories(groups.value.categories||[]);else setError("Categories unavailable. Retry before selecting an audience.");
    if(imports.status==="fulfilled"&&!imports.value.history_unavailable){setImportsReady(true);setUploads(imports.value.history||[]);setImportBatchId(current=>current===null?imports.value.history?.[0]?.id||"":current);}
    else{setImportsReady(false);setError("Uploaded lists are unavailable. Refresh before reviewing recipients.");}
    if(drafts.status==="fulfilled")setCampaigns(drafts.value.campaigns||[]);else setError("Campaign drafts unavailable. Retry before sending.");
  },[]);
  useEffect(()=>{const timer=setTimeout(()=>{setInteractive(true);void refresh();},0);return()=>clearTimeout(timer);},[refresh]);
  // A new explicit upload selection adjusts the review state before it can render stale recipients.
  if(uploadedList&&appliedUpload!==uploadedList&&!busy&&!requestId&&!batch){
    setAppliedUpload(uploadedList);setImportBatchId(uploadedList.id);
    if(!campaigns.some(item=>item.id===campaignId&&item.status!=="draft"))setCategory("");
    setUploads(current=>[uploadedList,...current.filter(upload=>upload.id!==uploadedList.id)]);
    setAudience(null);setSelected([]);setConfirmed(false);setConsentConfirmed(false);setReviewed(false);
    setStatus(`Using uploaded list: ${gencouvUploadLabel(uploadedList)}. Add your message, then review recipients.`);
  }
  async function toggle(enabled:boolean){
    setBusy(true);setError("");setStatus("");
    try{const response=await fetch("/api/dashboard/gencouv/outbound-settings",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({enabled,confirmed:true})});const data=await response.json();if(!response.ok)throw new Error(data.error||"Campaign state could not be saved.");setSettings(data);setStatus(data.note);}catch(error){setError(error instanceof Error?error.message:"Campaign settings unavailable.");}finally{setBusy(false);}
  }
  function chooseCampaign(id:string){
    setCampaignId(id);setSelected([]);setConsentConfirmed(false);setAudience(null);resetReview();setStatus("");
    const draft=campaigns.find(item=>item.id===id);
    const sender = draft?.from_email || (provider === "resend" ? gencouvResendSenders[0] : "");
    setFrom(sender);
    if (draft) {
      setProvider(gencouvResendSenders.includes(sender) ? "resend" : "brevo");
      setBrevoDomain(sender.split("@")[1] || "");
      if(!gencouvResendSenders.includes(sender))void checkBrevo();
    }
    setSubject(draft?.subject||"");setMessage(draft?.text_body||"");
    // The chosen upload defines an unsent draft’s audience; held campaigns retain their original category.
    setCategory(importBatchId&&draft?.status==="draft"?"":draft?.category_id||"");
  }
  async function persistDraft(categoryId=category){
    const response=await fetch("/api/dashboard/gencouv/campaigns",{method:campaignId?"PATCH":"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:campaignId||undefined,from,subject,text:message,category_id:categoryId})});
    const data=await response.json();if(!response.ok)throw new Error(data.error||"Draft could not be saved.");
    const id=String(data.campaign.id);setCampaignId(id);
    const draft:Campaign={id,from_email:from,subject:subject.trim(),text_body:message.trim(),category_id:categoryId||null,status:data.campaign.status};
    setCampaigns(current=>[draft,...current.filter(item=>item.id!==id)]);
    setSubject(draft.subject);setMessage(draft.text_body);
    return id;
  }
  async function saveDraft(){
    setBusy(true);setError("");
    try{await persistDraft();setStatus("Draft saved. Review recipients and message to prepare your email batch.");resetReview();await messageLibrary.reload();}catch(error){setError(error instanceof Error?error.message:"Draft could not be saved.");}finally{setBusy(false);}
  }
  async function preview(categoryOverride?:string){
    if(requestId&&!batch)return;
    const chosenCategory=categoryOverride??category;
    const priorSelection=audience&&!batch&&chosenCategory===category?selected:null;
    if(categoryOverride!==undefined)setCategory(chosenCategory);
    setBusy(true);setError("");setSelected([]);setAudience(null);setConsentConfirmed(false);resetReview();
    const pendingUpload=uploadedList&&appliedUpload!==uploadedList?uploadedList:null;
    const chosenImport=pendingUpload?.id||importBatchId||"";
    if(pendingUpload){setAppliedUpload(pendingUpload);setImportBatchId(pendingUpload.id);setUploads(current=>[pendingUpload,...current.filter(item=>item.id!==pendingUpload.id)]);}
    try{
      const id=!campaignId||dirty||chosenCategory!==category?await persistDraft(chosenCategory):campaignId;
      const params=new URLSearchParams({category_id:chosenCategory,campaign_id:id,...(chosenImport?{import_batch_id:chosenImport}:{})});
      const response=await fetch(`/api/dashboard/gencouv/campaign-audience?${params}`,{cache:"no-store"});const data=await response.json();if(!response.ok)throw new Error(data.error||"Audience preview unavailable.");
      setAudience(data);const eligible=(data.contacts as Contact[]).filter(contact=>contact.eligible&&(!priorSelection||priorSelection.includes(contact.id))).slice(0,100).map(contact=>contact.id);
      setSelected(eligible);setReviewed(true);setStatus(eligible.length?`${eligible.length} eligible recipients selected. Review the list and personalized message, then confirm this one-time batch.`:data.eligible?"No recipients selected. Select eligible contacts from the list below.":"No eligible recipients in this list. Check the category, permission, suppression and previous-send counts below.");
      requestAnimationFrame(()=>document.getElementById("gencouv-audience-review")?.scrollIntoView({block:"start",behavior:"smooth"}));
    }catch(error){setError(error instanceof Error?error.message:"Audience preview unavailable.");}finally{setBusy(false);}
  }
  async function send(){
    if(submissionLock.current)return;submissionLock.current=true;setBusy(true);setError("");setStatus("");
    const activeRequestId=requestId??crypto.randomUUID();
    setRequestId(activeRequestId);
    try{const response=await fetch("/api/dashboard/gencouv/bulk-send",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({request_id:activeRequestId,mode:"one_time",...(provider==="brevo"?{provider}:{}),campaign_id:campaignId,category_id:category,contact_ids:selected,from,subject,text:message,confirmed,consent_confirmed:consentConfirmed})});const data=await response.json();if(!response.ok)throw new Error(data.error||"Send request was not confirmed. Retry the same request to retrieve its saved result.");setBatch(data);setStatus(`${data.note} Batch: ${data.batch_id}`);setConfirmed(false);await refresh();}catch(error){setError(error instanceof Error?error.message:"Outcome not confirmed. Retry this same saved request before composing another send.");}finally{submissionLock.current=false;setBusy(false);}
  }
  function insertName() {
    const field=messageInput.current,start=field?.selectionStart??message.length,end=field?.selectionEnd??message.length;
    const next=message.slice(0,start)+"[Name]"+message.slice(end);
    if(next.length>30000){setError("The message is at its length limit. Make space before inserting a name.");return;}
    setMessage(next);resetReview();
    requestAnimationFrame(()=>{messageInput.current?.focus();messageInput.current?.setSelectionRange(start+6,start+6);});
  }
  const previewContacts=(audience?.contacts||[]).filter(contact=>selected.includes(contact.id));
  const previewContact=previewContacts.find(contact=>contact.id===previewContactId)||previewContacts[0];
  const saved=campaigns.find(item=>item.id===campaignId),dirty=Boolean(saved&&(saved.subject!==subject||saved.text_body!==message||(saved.status==="draft"&&saved.from_email!==from)||(saved.category_id||"")!==category)),locked=Boolean(batch||requestId||saved&&saved.status!=="draft");
  const pendingRequest=Boolean(requestId&&!batch);
  const selectedUpload=uploads.find(upload=>upload.id===importBatchId);
  const needsAudienceReview=!campaignId||dirty||!audience||!reviewed;
  const canPrepare=!busy&&!pendingRequest&&importsReady&&Boolean(from&&subject.trim()&&message.trim())&&!batch;
  const blockers=[...(!importsReady?["Upload history is unavailable. Refresh lists before reviewing recipients."]:[]),...(pendingRequest?["This request has an unconfirmed outcome. Check its saved result before changing recipients."]:[]),...(!from?["Choose a verified sender."]:[]),...(!subject.trim()||!message.trim()?["Add a campaign subject and message."]:[]),...(!campaignId||dirty||!audience?["Use Review and select recipients below. Your draft is saved automatically; no email is sent."]:[]),...(audience&&!selected.length?[audience.eligible?"Select at least one eligible recipient from the list.":"No eligible recipients in this list. Check the audience reasons above."]:[]),...(!reviewed?["Review the personalized message."]:[]),...(!consentConfirmed?["Confirm the selected recipients already gave permission."]:[]),...(!confirmed?["Confirm your review to authorize this one-time batch."]:[]),...(provider==="brevo"&&!brevo?.sendingAvailable?["Check Brevo connection and sending readiness."]:[])];
  return <section className="admin-panel gencouv-bulk-workspace" id="bulk-campaigns">
    <div className="admin-panel-header"><div><h2>Campaign management & manual bulk sending</h2><p>Choose a dated upload, compose your message, then review and authorize up to 100 eligible contacts. Reviewing saves the draft automatically.</p></div><Link className="gencouv-upload-link" href="#gencouv-contact-import">Upload CSV or Excel</Link></div>
    <section className="gencouv-automation-status" aria-label="Automated campaign controls">
      <div><strong>Automated campaigns: {settings?settings.enabled?"ON":"OFF":"Unavailable"}</strong><p>Manual emails remain available when automation is OFF. Manual daily limit (UTC): {settings?.manual_daily_limit??"unavailable"}.</p>{settings&&!settings.worker_verified?<p>Automatic campaign sending is not set up yet. You can still upload contacts and send reviewed one-time emails manually.</p>:null}</div>
      <button disabled={busy||!settings||settings.enabled||!settings.worker_verified} onClick={()=>void toggle(true)}>Turn automation ON</button><button disabled={busy||!settings||!settings.enabled} onClick={()=>void toggle(false)}>Turn automation OFF</button><button disabled={busy} onClick={()=>void refresh()}>Refresh settings</button>
    </section>
    <label className="admin-field">Saved campaign<select value={campaignId} disabled={!interactive||!importsReady||busy||pendingRequest} onChange={event=>chooseCampaign(event.target.value)}><option value="">New campaign</option>{campaigns.map(campaign=><option key={campaign.id} value={campaign.id}>{campaign.subject} · {campaign.status}</option>)}</select></label>
    <section className="gencouv-automation-status" aria-label="Email provider readiness">
      <div><strong>Email provider: {provider === "brevo" ? "Brevo" : "Resend"}</strong>
        {provider === "brevo" ? <><p>{brevo?.note ?? "Connection unchecked"}</p>
          <p>Reserved today: {brevo?.used ?? "unknown"} · Daily target: 300 · Account credits: {brevo?.accountCredits ?? "unknown"} · Available: {brevo?.remaining ?? "unknown"}</p>
        </> : <p>Sending domain: gencouv.com · Daily limit: {settings?.manual_daily_limit ?? "unknown"}</p>}
      </div>
      {provider === "brevo" && <button type="button" disabled={busy || brevoChecking} onClick={() => void checkBrevo()}>
        {brevoChecking ? "Checking…" : "Check Brevo connection"}
      </button>}
    </section>
    <div className="gencouv-campaign-form">
      <label className="admin-field">Email provider<select aria-label="Email provider" disabled={!interactive || busy || Boolean(batch || requestId)} value={provider} onChange={event => {
        const selectedProvider = event.target.value === "brevo" ? "brevo" : "resend";
        setProvider(selectedProvider);
        setFrom(selectedProvider === "resend" ? gencouvResendSenders[0] : "");
        setBrevoDomain("");
        resetReview();
        if (selectedProvider === "brevo") void checkBrevo();
      }}><option value="resend">Resend</option><option value="brevo">Brevo</option></select></label>
      {provider === "brevo" && <label className="admin-field">Sending domain<select aria-label="Sending domain" disabled={!interactive || busy || Boolean(batch || requestId)} value={brevoDomain} onChange={event => {
        setBrevoDomain(event.target.value);
        setFrom("");
        resetReview();
      }}><option value="">Select a domain</option>{brevo?.domains?.map(domain => (
        <option key={domain.domain} value={domain.domain} disabled={!domain.authenticated}>{domain.domain} ({domain.authenticated ? "authenticated" : "unverified"})</option>
      ))}</select></label>}
      <label className="admin-field">Sender<select aria-label="Sender" disabled={!interactive || busy || Boolean(batch || requestId)} value={from} onChange={event => {
        setFrom(event.target.value);
        resetReview();
      }}>
        {provider === "brevo" && <option value="">Select a verified sender</option>}
        {(provider === "resend" ? gencouvResendSenders : brevo?.domains?.find(domain => domain.domain === brevoDomain)?.senders ?? [])
          .map(sender => <option key={sender} value={sender}>{sender}</option>)}
      </select></label>
      <label className="admin-field gencouv-wide">Recipient list<select aria-label="Recipient list" disabled={!interactive||busy||pendingRequest||Boolean(batch)} value={importBatchId||""} onChange={event=>{setImportBatchId(event.target.value);if(!saved||saved.status==="draft")setCategory("");setAudience(null);setSelected([]);setConsentConfirmed(false);resetReview();}}><option value="">All saved contacts</option>{uploads.map(upload=><option key={upload.id} value={upload.id} disabled={!upload.available}>{gencouvUploadLabel(upload)}{upload.available?"":" · Re-upload to restore list"}</option>)}</select><small>{selectedUpload?`Only contacts from ${selectedUpload.filename}, uploaded ${new Date(selectedUpload.uploaded_at).toLocaleString()}, will be reviewed.`:"Review the full saved CRM, or choose a dated upload above."}</small></label>
      <label className="admin-field">Recipient category<select aria-label="Recipient category" disabled={!interactive||busy||locked} value={category} onChange={event=>{setCategory(event.target.value);setAudience(null);setSelected([]);setConsentConfirmed(false);resetReview();}}><option value="">All categories in selected list</option>{categories.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label className="admin-field gencouv-wide">Campaign subject<input disabled={!interactive||busy||locked} value={subject} maxLength={200} onChange={event=>{setSubject(event.target.value);resetReview();}}/></label>
      <label className="admin-field gencouv-wide">Campaign message<textarea ref={messageInput} aria-label="Campaign message" disabled={!interactive||busy||locked} value={message} rows={8} maxLength={30000} onChange={event=>{setMessage(event.target.value);resetReview();}}/><small>Use [Name] for each recipient’s saved name. Missing names use “there”. An unsubscribe link is included automatically.</small></label>
    </div>
    <div className="gencouv-action-row"><button type="button" disabled={busy||locked} onClick={insertName}>Insert recipient name</button><button disabled={busy||locked||!subject.trim()||!message.trim()} onClick={()=>void saveDraft()}>Save campaign draft</button><button className="gencouv-primary" disabled={busy||pendingRequest||!importsReady||!from||!subject.trim()||!message.trim()||Boolean(batch)} onClick={()=>void preview()}>Review recipients and message</button><button disabled={busy||!subject.trim()||!message.trim()} onClick={()=>setReviewed(true)}>Preview message</button></div>
    {locked?<p>This campaign’s content is held for its saved batch. Previously reserved recipients are excluded from subsequent batches. Choose New campaign for different content.</p>:null}
    {reviewed?<section className="gencouv-message-preview" aria-label="Campaign message preview"><h3>{subject}</h3>{previewContacts.length?<label className="admin-field">Preview for recipient<select value={previewContact?.id||""} onChange={event=>setPreviewContactId(event.target.value)}>{previewContacts.map(contact=><option key={contact.id} value={contact.id}>{contact.full_name||"No name — neutral greeting"} · {contact.email}</option>)}</select></label>:<p>Select eligible recipients to preview their personalized messages.</p>}<p aria-label="Personalized message text">{previewContact?personalizeGencouvMessage(message,previewContact.full_name):message}</p><small>Names are personalized for each selected contact. Unsubscribe is included on every marketing email.</small></section>:null}
    {audience?<div id="gencouv-audience-review" className="gencouv-audience" aria-label="Eligible recipient selection">{selectedUpload&&category&&audience.total===0?<div role="status"><p>No contacts in {selectedUpload.filename} match the selected category. Your uploaded list is still selected.</p>{!locked?<button disabled={busy||pendingRequest} onClick={()=>void preview("")}>Review all contacts in this upload</button>:<p>This campaign’s saved audience is locked after a reservation. Keep its original category or reconcile its held batch before changing the audience.</p>}</div>:null}<p>{audience.total} reviewed · {audience.eligible} eligible · {audience.unverified} permission unverified · {audience.suppressed} suppressed · {audience.reserved||0} already reserved · {audience.invalid||0} invalid addresses</p>{audience.truncated?<p role="status">Showing up to 500 contacts. Use a category to narrow this audience.</p>:null}
      <button disabled={busy||Boolean(batch)||pendingRequest} onClick={()=>{setSelected(audience.contacts.filter(contact=>contact.eligible).slice(0,100).map(contact=>contact.id));setConfirmed(false);setRequestId(null);}}>Select up to 100 eligible contacts</button>
      <div className="gencouv-recipient-list">{audience.contacts.map(contact=><label key={contact.id}><input type="checkbox" checked={selected.includes(contact.id)} disabled={busy||Boolean(batch)||pendingRequest||!contact.eligible||selected.length>=100&&!selected.includes(contact.id)} onChange={event=>{setSelected(current=>event.target.checked?[...current,contact.id]:current.filter(id=>id!==contact.id));setConfirmed(false);setRequestId(null);}}/><span><strong>{contact.full_name||"Unnamed contact"}</strong><span>{contact.email}</span><small>{contact.reason.replaceAll("_"," ")}</small></span></label>)}</div>
    </div>:null}
    <p aria-live="polite">{audience?`${selected.length} recipients selected. Review the personalized message before authorizing this batch.`:selectedUpload?`${selectedUpload.total} contacts in ${selectedUpload.filename}. Review and select eligible recipients below.`:"Choose your recipient list and message, then review and select recipients below."} No email is sent during review.</p>
    <label className="gencouv-confirmation"><input type="checkbox" disabled={busy||Boolean(batch)||pendingRequest||needsAudienceReview} checked={consentConfirmed} onChange={event=>setConsentConfirmed(event.target.checked)}/>I confirm these recipients already gave permission for this Gencouv campaign. This does not create consent for unverified or publicly collected contacts.</label>
    <label className="gencouv-confirmation"><input type="checkbox" disabled={busy||Boolean(batch)||pendingRequest||needsAudienceReview} checked={confirmed} onChange={event=>setConfirmed(event.target.checked)}/>I reviewed the recipients, provider, sender, subject and message and authorize this one-time batch.</label>
    <div id="gencouv-send-review" className="gencouv-send-action" role="region" aria-label="Send batch review">
      {!batch&&blockers.length>0&&<p className="gencouv-send-guidance">{blockers[0]}</p>}
      <button className="gencouv-primary" disabled={pendingRequest?busy:needsAudienceReview?!canPrepare:busy||Boolean(batch)||!selected.length||!confirmed||!consentConfirmed||(provider==="brevo"&&(!brevo?.sendingAvailable||!brevo.verifiedSenders.includes(from)))} onClick={()=>void (needsAudienceReview&&!pendingRequest?preview():send())}>{busy?"Processing…":pendingRequest?"Check saved batch result":needsAudienceReview?"Review and select recipients":`Send one-time email to ${selected.length} recipient${selected.length===1?"":"s"}`}</button>
    </div>
    {batch?<p><Link href="#email-history">Review this batch in Email history</Link>. No further send was scheduled.</p>:null}
    {batch?<button type="button" disabled={busy} onClick={()=>void preview()}>Review remaining recipients</button>:null}
    <GencouvMessageTemplates preserveRecipientList label="Saved campaign message template" content={{from,subject,text:message}} disabled={busy||pendingRequest||Boolean(batch&&!['submitted','failed','cancelled'].includes(batch.status))} onUse={template=>{
      const keepRecipients=!batch&&!requestId&&(!saved||saved.status==="draft");
      // Copy templates into a new draft while retaining an unsent audience for review.
      setCampaignId("");
      if(!keepRecipients){setCategory("");setAudience(null);setSelected([]);}
      if (provider === "resend" && gencouvResendSenders.includes(template.from_email)) setFrom(template.from_email);
      if (provider === "brevo" && brevo?.verifiedSenders.includes(template.from_email)) {
        setFrom(template.from_email);
        setBrevoDomain(template.from_email.split("@")[1]);
      }
      setSubject(template.subject);setMessage(template.text_body);setConsentConfirmed(false);resetReview();setError("");setStatus(keepRecipients&&selected.length?`Message loaded. ${selected.length} recipients retained; review the updated message before authorizing this batch.`:"Message loaded. Use Review and select recipients before authorizing this batch.");requestAnimationFrame(()=>document.getElementById("gencouv-send-review")?.scrollIntoView({block:"center",behavior:"smooth"}));}} />
    {error?<p role="alert">{error}</p>:null}{status?<p role={batch&&["unknown","partial","submitting","failed","cancelled"].includes(batch.status)?"alert":"status"}>{status}</p>:null}
  </section>;
}
