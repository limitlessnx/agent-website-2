"use client";
import {useEffect,useState} from "react";
import {SERIES,ACTIVE_SERIES_KEYS,seriesKey,createPackaging,evidenceChecked} from "@/lib/flux-studio-series";
import type {SeriesKey} from "@/lib/flux-studio-series";

type Pack=ReturnType<typeof createPackaging>;
async function thumbnail(file:File,key:SeriesKey,theme:string){
  const url=URL.createObjectURL(file);
  const v=document.createElement("video");
  v.preload="auto";v.muted=true;v.playsInline=true;
  try{
    const wait=(event:string,action:()=>void)=>new Promise<void>((resolve,reject)=>{
      const done=(error?:Error)=>{clearTimeout(timer);v.removeEventListener(event,ok);v.removeEventListener("error",fail);if(error)reject(error);else resolve();};
      const ok=()=>done(),fail=()=>done(Error("Video could not be read"));
      const timer=setTimeout(()=>done(Error("Video could not be read in time")),12000);
      v.addEventListener(event,ok,{once:true});v.addEventListener("error",fail,{once:true});action();
    });
    await wait("loadeddata",()=>v.src=url);
    if(!Number.isFinite(v.duration)||v.duration<1||!v.videoWidth||!v.videoHeight)throw Error("Video has no readable frame");
    const pack=createPackaging(key,theme,v.duration);
    await wait("seeked",()=>v.currentTime=Math.min(12,v.duration*.17));
    const c=document.createElement("canvas");c.width=1280;c.height=720;
    const ctx=c.getContext("2d");if(!ctx)throw Error("Preview unavailable");
    const ratio=Math.max(1280/v.videoWidth,720/v.videoHeight),w=v.videoWidth*ratio,h=v.videoHeight*ratio;
    ctx.drawImage(v,(1280-w)/2,(720-h)/2,w,h);
    const g=ctx.createLinearGradient(0,720,1050,210);g.addColorStop(0,"rgba(3,7,15,.94)");g.addColorStop(.58,"rgba(3,7,15,.41)");g.addColorStop(1,"rgba(3,7,15,0)");
    ctx.fillStyle=g;ctx.fillRect(0,0,1280,720);
    ctx.fillStyle=pack.accent;ctx.font="bold 29px sans-serif";ctx.fillText(SERIES[key].label.toUpperCase(),70,501);
    ctx.fillStyle="#ffffff";ctx.font="bold 100px sans-serif";ctx.fillText(pack.headline,64,608,1152);
    ctx.fillStyle=pack.accent;ctx.fillRect(67,642,120,5);
    const jpeg=await new Promise<Blob>((resolve,reject)=>c.toBlob(blob=>blob&&blob.size<=2*1024*1024?resolve(blob):reject(Error("Thumbnail exceeds 2 MB")),"image/jpeg",.9));
    return {pack,jpeg};
  }finally{v.removeAttribute("src");v.load();URL.revokeObjectURL(url);}
}
export default function SeriesPackaging({file,onApply,disabled}:{file:File|null;onApply:(pack:Pack,jpeg:Blob)=>void;disabled:boolean}){
  const [key,setKey]=useState<SeriesKey>("three-am"),[theme,setTheme]=useState(""),[busy,setBusy]=useState(false);
  const [draft,setDraft]=useState<Awaited<ReturnType<typeof thumbnail>>|null>(null),[preview,setPreview]=useState(""),[notice,setNotice]=useState("");
  const readyDraft=draft&&draft.pack.headline===theme.trim().replace(/\s+/g," ").toLocaleUpperCase("en");
  useEffect(()=>{if(!draft)return;const p=URL.createObjectURL(draft.jpeg);setPreview(p);return()=>URL.revokeObjectURL(p);},[draft]);
  async function prepare(){if(!file||busy)return;setBusy(true);setNotice("");setDraft(null);try{setDraft(await thumbnail(file,key,theme));}catch{setNotice("Could not prepare the packaging. Check the theme and choose a playable MP4.");}finally{setBusy(false);}}
  return <fieldset disabled={disabled||busy} className="portal-card">
    <legend>Prepare packaging by YouTube series</legend>
    <label>Series <select value={key} onChange={e=>{if(seriesKey(e.target.value))setKey(e.target.value);setDraft(null);}}>
      {ACTIVE_SERIES_KEYS.map(value=><option key={value} value={value}>{SERIES[value].label}</option>)}
    </select></label>{" "}
    <label>Video theme <input value={theme} maxLength={48} placeholder="e.g. 3AM Tokyo" onChange={e=>{setTheme(e.target.value);setDraft(null);}}/></label>{" "}
    <button type="button" disabled={!file||theme.trim().length<3} onClick={prepare}>{busy?"Preparing…":"Prepare original packaging"}</button>
    {notice?<p role="status">{notice}</p>:null}
    {readyDraft&&draft?<div>
      <p><strong>{draft.pack.title}</strong></p><p style={{whiteSpace:"pre-line"}}>{draft.pack.description}</p>
      <p>Tags: {draft.pack.tags.join(", ")}</p><p>{draft.pack.layout}</p>
      {draft.pack.references.length?<><p>Editorial references from vidIQ breakout research ({evidenceChecked}); examples to test, not evidence that a thumbnail caused the views.</p><ul>{draft.pack.references.map(ref=><li key={ref.id}><a href={"https://www.youtube.com/watch?v="+ref.id} target="_blank" rel="noreferrer">{ref.title}</a></li>)}</ul></>:<p>No current breakout reference matches this series and length. This draft uses the series’ original visual style.</p>}
      {preview?<><img src={preview} alt={"Original thumbnail for "+draft.pack.title} style={{display:"block",maxWidth:"100%",width:480,height:"auto"}}/><a href={preview} download="flux-studio-thumbnail.jpg">Download JPEG</a></>:null}
      <p>The thumbnail uses a frame from this MP4, not another creator’s image. Compare your own click-through and watch time within this series in YouTube Studio.</p>
      <button type="button" onClick={()=>{onApply(draft.pack,draft.jpeg);setNotice("Packaging selected for this upload.");}}>Use this package</button>
    </div>:null}
  </fieldset>;
}
