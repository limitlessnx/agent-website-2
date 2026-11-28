"use client";
import MaiaOnboardingPreview from "@/components/portal/MaiaOnboardingPreview";
import styles from "./SetupProgress.module.css";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { getIndustryExperience } from "@/lib/industryExperience";
import type { ClientOnboardingProfile, SaveOnboardingInput } from "@/lib/client-workspace-onboarding";

const steps = ["Business information", "Maia configuration", "Products, services & knowledge", "Communication channels", "Human handover & review"];
// Keep persisted section IDs compatible with existing onboarding profiles.
const sectionOrder = [0, 2, 1, 3, 4];
const textFields = [
  [["business_name","Business name"],["business_description","Business description"],["website","Website"],["business_email","Business email"],["phone","Business phone"],["country","Country"],["timezone","Time zone"],["staff_size","Team size"]],
  [["ai_requirements","What should your AI handle?"]],
  [],
  [],
  [["human_contact_name","Handover contact"],["human_contact_email","Handover email"],["notes","Additional notes"]],
] as const;
const knowledgeFields = [["services","Products and services"],["faqs","Frequently asked questions"],["pricing","Pricing"],["hours","Opening hours"],["policies","Policies"],["booking","Booking or sales process"],["industry_details","Industry-specific requirements"],["location","Operating location and service areas"]] as const;
const goals = [["answer_questions","Answer customer questions"],["generate_leads","Capture new leads"],["qualify_prospects","Qualify prospects"],["follow_up_leads","Follow up with prospects"],["book_appointments","Book appointments"],["customer_support","Customer support"],["explain_offers","Explain offers"],["send_reminders","Send reminders"],["collect_customer_info","Collect customer information"],["human_handoff","Transfer to my team"]] as const;
const channelOptions = ["WhatsApp","Email","Voice","Website","SMS","Instagram","Facebook"];
const subscribeToHydration = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

type Draft = { texts: Record<string,string>; knowledge: Record<string,string>; whatsapp: ClientOnboardingProfile["whatsapp_preferences"]; business_goals:string[]; channels:string[]; existing_tools:string };
function initial(profile:ClientOnboardingProfile):Draft {
  return { texts:Object.fromEntries(textFields.flatMap(fields=>fields.map(([key])=>[key,profile[key]||""]))), knowledge:{...profile.business_knowledge}, whatsapp:{...profile.whatsapp_preferences}, business_goals:profile.business_goals||[], channels:profile.channels||[], existing_tools:(profile.existing_tools||[]).join("\n") };
}
function sectionPatch(step:number, value:Draft, baseline:Draft):SaveOnboardingInput {
  const patch:Record<string,unknown>={};
  for(const [key] of textFields[step]) if(value.texts[key]!==baseline.texts[key]) patch[key]=value.texts[key];
  if(step===1&&JSON.stringify(value.business_goals)!==JSON.stringify(baseline.business_goals))patch.business_goals=value.business_goals;
  if(step===2){const changes=Object.fromEntries(Object.entries(value.knowledge).filter(([k,v])=>v!==baseline.knowledge[k]));if(Object.keys(changes).length)patch.business_knowledge=changes;}
  if(step===3){
    if(JSON.stringify(value.channels)!==JSON.stringify(baseline.channels))patch.channels=value.channels;
    if(value.existing_tools!==baseline.existing_tools)patch.existing_tools=value.existing_tools.split("\n").map(v=>v.trim()).filter(Boolean);
    const changes=Object.fromEntries(Object.entries(value.whatsapp).filter(([k,v])=>v!==baseline.whatsapp[k as keyof Draft["whatsapp"]]));
    if(Object.keys(changes).length)patch.whatsapp_preferences=changes;
  }
  return patch as SaveOnboardingInput;
}
export default function SetupProgress({profile}:{profile:ClientOnboardingProfile}) {
  const router=useRouter();
  const [step,setStep]=useState(Math.min(4,Math.max(0,(profile.current_step||1)-1)));
  const [draft,setDraft]=useState(()=>initial(profile));
  const [baseline,setBaseline]=useState(()=>initial(profile));
  const [busy,setBusy]=useState(false);
  const hydrated = useSyncExternalStore(subscribeToHydration, clientSnapshot, serverSnapshot);
  const [error,setError]=useState("");
  const [saved,setSaved]=useState("");
  const experience=getIndustryExperience(profile.industry);
  const dirty=Object.keys(sectionPatch(step,draft,baseline)).length>0;
  useEffect(()=>{if(!dirty)return;const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue="";};const link=(event:MouseEvent)=>{const target=event.target;if(target instanceof Element&&target.closest("a[href]")&&!window.confirm("Leave setup without saving your changes?")){event.preventDefault();event.stopPropagation();}};window.addEventListener("beforeunload",warn);document.addEventListener("click",link,true);return()=>{window.removeEventListener("beforeunload",warn);document.removeEventListener("click",link,true);};},[dirty]);
  function navigate(target:number){if(dirty&&!window.confirm("Discard unsaved changes to this section?"))return;setDraft(baseline);setStep(target);setError("");setSaved("");}
  async function save(mode:"next"|"exit"|"skip"|"submit"|"stay"){
    if(mode==="skip"&&dirty&&!window.confirm("Skip this section and discard its unsaved changes?"))return;
    setBusy(true);setError("");setSaved("");
    const next = (mode === "exit" || mode === "stay") ? step : sectionOrder[Math.min(sectionOrder.indexOf(step) + 1, 4)];
    try{
      const payload=mode==="skip"?{}:sectionPatch(step,draft,baseline);
      const response=await fetch("/api/client-onboarding",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({...payload,current_step:next+1})});
      const result=await response.json();
      if(!response.ok||!result.profile)throw new Error(result.error||"Could not save setup.");
      const updated=initial(result.profile);setBaseline(updated);setDraft(updated);
      if(mode==="submit"){
        const response=await fetch("/api/client-onboarding",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"complete"})});
        const result=await response.json();
        if(!response.ok)throw new Error(result.error||"Could not submit setup.");
        router.push(result.next==="/portal/hotel/setup"?result.next:"/portal");router.refresh();return;
      }
      if(mode==="stay"){setSaved("Progress saved.");return;}
      if(mode==="exit"||step===4){router.push("/portal");router.refresh();}else{setStep(next);setSaved("Progress saved.");}
    }catch(e){setError(e instanceof Error?e.message:"Could not save setup.");}finally{setBusy(false);}
  }
  function toggle(key:"business_goals"|"channels",value:string){setDraft(d=>({...d,[key]:d[key].includes(value)?d[key].filter(v=>v!==value):[...d[key],value]}));}
  const provided=[textFields[0].some(([key])=>key!=="business_name"&&!!baseline.texts[key]?.trim()),!!baseline.texts.ai_requirements?.trim()||baseline.business_goals.length>0,Object.values(baseline.knowledge).some(v=>!!v.trim()),baseline.channels.some(v=>v!=="WhatsApp")||!!baseline.existing_tools.trim()||!!baseline.whatsapp.preferred_number,!!baseline.texts.human_contact_name?.trim()||!!baseline.texts.human_contact_email?.trim()];

  const position = sectionOrder.indexOf(step);
  const savedCount = provided.filter(Boolean).length;
  const beauty = profile.industry === "beauty-salons" || profile.industry === "gyms";
  const serviceLabel = beauty ? "Services and treatments" : "Products and services";

  function textField(key: string, label: string) {
    const multiline = ["business_description", "ai_requirements", "notes"].includes(key);
    const props = {
      id: "setup-" + key,
      "aria-label": label,
      value: draft.texts[key] || "",
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        setDraft(value => ({ ...value, texts: { ...value.texts, [key]: event.target.value } })),
    };
    return <label key={key} htmlFor={props.id}>
      {label}
      {multiline ? <textarea {...props} rows={4} /> :
        <input {...props} type={key.includes("email") ? "email" : key === "website" ? "url" : key === "phone" ? "tel" : "text"} />}
    </label>;
  }

  return <main className={`portal-page ${styles.page}`}>
    <header className={styles.heading}>
      <Link href="/portal">← Dashboard</Link>
      <h1>Workspace setup</h1>
      <p>Make this {experience.name} workspace your own. Save each section whenever you are ready.</p>
    </header>
    <div className={styles.layout}>
      <details className={styles.checklist}>
        <summary>Setup checklist <span>{savedCount} of {steps.length} sections saved</span></summary>
        <progress value={savedCount} max={steps.length} aria-label="Sections with saved details" />
        <nav aria-label="Setup sections">
          {sectionOrder.map((section, index) => <button key={section} type="button"
            aria-current={section === step ? "step" : undefined} disabled={!hydrated || busy}
            onClick={() => navigate(section)}>
            <span aria-hidden="true" className={styles.indicator}>{provided[section] ? "✓" : index + 1}</span>
            <span>{steps[section]}<small>{provided[section] ? "Saved details · Edit anytime" : "Optional · Set up when ready"}</small></span>
          </button>)}
        </nav>
      </details>
      <section className={`portal-card ${styles.editor}`} aria-busy={busy}>
        <div className={styles.sectionHeading}>
          <p>Step {position + 1} of {steps.length}</p>
          <h2>{steps[step]}</h2>
          {dirty && <span role="status">Unsaved changes</span>}
        </div>
        <fieldset disabled={!hydrated || busy} className={styles.fields}>
          {step === 0 && <>
            {textFields[0].slice(0, 4).map(([key, label]) => textField(key, label))}
            <details className={styles.disclosure}><summary>Contact and regional preferences</summary>
              <div className={styles.fields}>{textFields[0].slice(4).map(([key, label]) => textField(key, label))}</div>
            </details>
          </>}
          {step === 1 && <>
            {textField("ai_requirements", "What should Maia help your customers with?")}
            <p>Choose the customer requests you want Maia to handle. Channels are connected separately.</p>
            <div className={styles.choices}>{goals.map(([value, label]) =>
              <label key={value}><input type="checkbox" checked={draft.business_goals.includes(value)}
                onChange={() => toggle("business_goals", value)} />{label}</label>)}</div>
            <button type="button" className="portal-button secondary" onClick={() => save("stay")} disabled={busy || !dirty}>Save Maia details</button>
            <MaiaOnboardingPreview key={JSON.stringify(baseline)} saved={!dirty && !busy}/>
            <Link className="portal-button secondary" href="/portal/agents">Review connected systems</Link>
          </>}
          {step === 2 && <>
            <p>{beauty ? "Add your treatments, prices, appointment preferences and opening hours so customers receive useful answers." :
              "Add the information customers need when deciding what to book or buy."}</p>
            {experience.workspaceSetupNote && <p>{experience.workspaceSetupNote}</p>}
            {knowledgeFields.map(([key, label]) => <details key={key} className={styles.disclosure}
              open={["services", "faqs"].includes(key)}>
              <summary>{key === "services" ? serviceLabel : label}
                <small>{baseline.knowledge[key]?.trim() ? "Saved details" : "Optional"}</small>
              </summary>
              <label htmlFor={`setup-${key}`}>{key === "services" ? serviceLabel : label}
                <textarea id={`setup-${key}`} aria-label={label} rows={4} value={draft.knowledge[key] || ""}
                  onChange={event => setDraft(value => ({ ...value, knowledge: { ...value.knowledge, [key]: event.target.value } }))} />
              </label>
            </details>)}
          </>}
          {step === 3 && <>
            <p>Choose where customers should reach you. Selecting a channel saves your preference.</p>
            <div className={styles.choices}>{channelOptions.map(value =>
              <label key={value}><input type="checkbox" checked={draft.channels.includes(value)}
                onChange={() => toggle("channels", value)} />{value}</label>)}</div>
            <label htmlFor="setup-whatsapp-connection">WhatsApp connection
              <select id="setup-whatsapp-connection" value={draft.whatsapp.connection_path || ""}
                onChange={event => {
                  const path = event.target.value;
                  if (path === "already_have_whatsapp_business" || path === "need_help")
                    setDraft(value => ({ ...value, whatsapp: { ...value.whatsapp, connection_path: path } }));
                }}>
                <option value="" disabled>Select an option</option>
                <option value="already_have_whatsapp_business">Use my existing WhatsApp Business number</option>
                <option value="need_help">I need connection assistance</option>
              </select>
            </label>
            <label htmlFor="setup-whatsapp-number">Preferred WhatsApp number
              <input id="setup-whatsapp-number" type="tel" value={draft.whatsapp.preferred_number || ""}
                onChange={event => setDraft(value => ({ ...value, whatsapp: { ...value.whatsapp, preferred_number: event.target.value } }))} />
            </label>
            <details className={styles.disclosure}><summary>Existing business tools</summary>
              <label htmlFor="setup-existing-tools">Existing business tools (one per line)
                <textarea id="setup-existing-tools" rows={3} value={draft.existing_tools}
                  onChange={event => setDraft(value => ({ ...value, existing_tools: event.target.value }))} />
              </label>
            </details>
            <button className="portal-button secondary" type="button" onClick={() => {
              if (!dirty || window.confirm("Leave without saving this section?")) router.push("/portal/integrations");
            }}>Manage integrations</button>
          </>}
          {step === 4 && <>
            <p>Tell Maia who should receive customer requests that need your team.</p>
            {textFields[4].map(([key, label]) => textField(key, label))}
            <details className={styles.disclosure}><summary>Review and activation</summary>
              <p>Your saved information remains available for editing. Review your agent and each channel before activating customer communication.</p>
              {profile.status === "in_progress" && <button className="portal-button secondary" type="button"
                onClick={() => save("submit")}>Submit setup for review</button>}
            </details>
          </>}
        </fieldset>
        {error && <p className={styles.error} role="alert">{error}</p>}
        {saved && <p className={styles.saved} role="status">{saved}</p>}
        <footer className={styles.actions}>
          <button className="portal-button" disabled={!hydrated || busy} onClick={() => save("next")}>
            {busy ? "Saving…" : position === 4 ? "Save & finish for now" : "Save & continue"}
          </button>
          <button className="portal-button secondary" disabled={!hydrated || busy} onClick={() => save("exit")}>Save & exit</button>
          <div className={styles.secondaryActions}>
            <button className="portal-button secondary" disabled={!hydrated || busy || position === 0}
              onClick={() => navigate(sectionOrder[position - 1])}>Back</button>
            <button className="portal-button secondary" disabled={!hydrated || busy} onClick={() => save("skip")}>Skip for now</button>
          </div>
        </footer>
      </section>
    </div>
  </main>;
}
