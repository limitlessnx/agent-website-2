"use client";
import { useRef,useState } from "react";
import type { FormEvent } from "react";
const PATH="/api/flux-studio/youtube/upload",CHUNK=4*1024*1024;
type Receipt={state:"uploading";next:number;session:string}|{state:"uploaded";videoId:string;privacy?:string;publishAt?:string};
async function response(r:Response):Promise<Receipt>{if(!r.ok)throw Error("Upload interrupted");return r.json();}
export default function YouTubeUploadForm(){
  const current=useRef<{file:File;session:string;next:number}|null>(null);
  const [busy,setBusy]=useState(false),[progress,setProgress]=useState(0),[notice,setNotice]=useState(""),[canResume,setCanResume]=useState(false),[visibility,setVisibility]=useState("private"),[videoId,setVideoId]=useState("");
  async function run(start:Receipt,file:File){
    let result=start;
    while(result.state==="uploading"){
      current.current={file,session:result.session,next:result.next};
      setCanResume(true);setProgress(Math.floor(result.next/file.size*100));
      const end=Math.min(result.next+CHUNK,file.size);
      const next=await response(await fetch(PATH,{method:"PUT",headers:{"Content-Type":"application/octet-stream","x-studio-upload":result.session,"x-studio-offset":String(result.next)},body:file.slice(result.next,end)}));
      if(next.state==="uploading"&&next.next<=result.next)throw Error("No upload progress");
      result=next;
    }
    current.current=null;setCanResume(false);setProgress(100);setVideoId(result.videoId);
    setNotice("Uploaded to YouTube. Processing and scheduled publication are managed by YouTube Studio.");
  }
  async function start(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(busy||current.current)return;
    const data=new FormData(event.currentTarget),file=data.get("file");
    if(!(file instanceof File)||!file.size)return;
    setBusy(true);setVideoId("");setNotice("");setProgress(0);
    try{
      const date=String(data.get("publishAt")||"");
      const result=await response(await fetch(PATH,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"begin",title:data.get("title"),description:data.get("description"),size:file.size,visibility,publishAt:date?new Date(date).toISOString():null,madeForKids:data.get("madeForKids")==="yes",synthetic:data.get("synthetic")==="yes",confirmed:data.get("confirmed")==="on"})}));
      await run(result,file);
    }catch{setNotice(current.current?"Upload interrupted. Resume this session, not a new upload.":"Could not start upload. Check YouTube Studio before retrying.");}
    finally{setBusy(false);}
  }
  async function resume(){
    if(busy||!current.current)return;
    const {file,session}=current.current;setBusy(true);setNotice("");
    try{await run(await response(await fetch(PATH,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"status",session})})),file);}
    catch{setNotice("Resume unavailable. Check the existing upload in YouTube Studio before starting another.");}
    finally{setBusy(false);}
  }
  return <section className="portal-card"><h2>Upload to Limitlessmind Music</h2><p>Choose a finished MP4, review its quality, then explicitly authorize the upload. This is the real channel, not a test channel.</p>
    <form onSubmit={start} style={{display:"grid",gap:12}}><fieldset disabled={busy||canResume} style={{display:"grid",gap:12,border:0,padding:0}}>
      <label>Video file <input name="file" type="file" accept="video/mp4,.mp4" required/></label>
      <label>Title <input name="title" maxLength={100} required/></label>
      <label>Description <textarea name="description" maxLength={5000}/></label>
      <label>Visibility <select value={visibility} onChange={e=>setVisibility(e.target.value)}><option value="private">Private</option><option value="unlisted">Unlisted</option><option value="public">Public</option></select></label>
      {visibility==="private"?<label>Optional scheduled publication (your device time) <input name="publishAt" type="datetime-local"/></label>:null}
      <label>Made for kids? <select name="madeForKids" required defaultValue=""><option value="" disabled>Select</option><option value="no">No</option><option value="yes">Yes</option></select></label>
      <label>Includes altered or synthetic content requiring disclosure? <select name="synthetic" required defaultValue=""><option value="" disabled>Select</option><option value="yes">Yes (including AI-generated music)</option><option value="no">No</option></select></label>
      <label><input type="checkbox" name="confirmed" required/> I approve this video, metadata and visibility/schedule for upload to Limitlessmind Music.</label>
      <button type="submit" className="portal-button">Upload to YouTube</button>
    </fieldset></form>
    {busy||canResume?<progress max={100} value={progress}>{progress}%</progress>:null}
    {canResume&&!busy?<button type="button" onClick={resume}>Resume upload</button>:null}
    <p role="status">{notice}</p>{videoId?<a href={"https://studio.youtube.com/video/"+videoId+"/edit"} target="_blank" rel="noreferrer">Review video in YouTube Studio</a>:null}
  </section>;
}
