"use client";
import { useRef,useState } from "react";
import type { FormEvent } from "react";
import SeriesPackaging from "./SeriesPackaging";
const PATH="/api/flux-studio/youtube/upload",CHUNK=4*1024*1024;
type Receipt={state:"uploading";next:number;session:string}|{state:"uploaded";videoId:string;thumbnailReceipt?:string;privacy?:string;publishAt?:string};
async function response(r:Response):Promise<Receipt>{if(!r.ok)throw Error("Upload interrupted");return r.json();}
export default function YouTubeUploadForm(){
  const current=useRef<{file:File;session:string;next:number}|null>(null);
  const [busy,setBusy]=useState(false),[progress,setProgress]=useState(0),[notice,setNotice]=useState(""),[canResume,setCanResume]=useState(false),[visibility,setVisibility]=useState("private"),[videoId,setVideoId]=useState("");
  const [selectedFile,setSelectedFile]=useState<File|null>(null),[title,setTitle]=useState(""),[description,setDescription]=useState(""),[tags,setTags]=useState("");
  const [cover,setCover]=useState<Blob|null>(null),[pendingCover,setPendingCover]=useState<{receipt:string;jpeg:Blob}|null>(null);
  async function applyCover(receipt:string,jpeg:Blob){
    const r=await fetch(PATH,{method:"POST",headers:{"Content-Type":"image/jpeg","x-studio-thumbnail":receipt},body:jpeg});
    if(!r.ok)throw Error("Thumbnail not accepted");
    setPendingCover(null);setNotice("Uploaded to YouTube with the original thumbnail. Check processing in YouTube Studio.");
  }
  async function retryCover(){
    if(!pendingCover||busy)return;
    setBusy(true);
    try{await applyCover(pendingCover.receipt,pendingCover.jpeg);}catch{setNotice("Video uploaded. YouTube did not accept the thumbnail. You can still set it in YouTube Studio.");}finally{setBusy(false);}
  }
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
    setNotice("Uploaded to YouTube. Check processing in YouTube Studio.");
    if(cover&&result.thumbnailReceipt){
      setPendingCover({receipt:result.thumbnailReceipt,jpeg:cover});
      try{await applyCover(result.thumbnailReceipt,cover);}catch{setNotice("Video uploaded. The thumbnail was not attached. Retry the thumbnail only, or use YouTube Studio.");}
    }
  }
  async function start(event:FormEvent<HTMLFormElement>){
    event.preventDefault();if(busy||current.current)return;
    const data=new FormData(event.currentTarget),file=data.get("file");
    if(!(file instanceof File)||!file.size)return;
    setBusy(true);setVideoId("");setPendingCover(null);setNotice("");setProgress(0);
    try{
      const date=String(data.get("publishAt")||"");
      const result=await response(await fetch(PATH,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"begin",title:data.get("title"),description:data.get("description"),tags:data.get("tags"),size:file.size,visibility,publishAt:date?new Date(date).toISOString():null,madeForKids:data.get("madeForKids")==="yes",synthetic:data.get("synthetic")==="yes",confirmed:data.get("confirmed")==="on"})}));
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
      <label>Video file <input name="file" type="file" accept="video/mp4,.mp4" onChange={e=>{setSelectedFile(e.target.files?.[0]??null);setCover(null);setTitle("");setDescription("");setTags("");}} required/></label>
      <SeriesPackaging key={selectedFile?selectedFile.name+"-"+selectedFile.lastModified:"unselected"} file={selectedFile} disabled={busy||canResume} onApply={(pack,jpeg)=>{setTitle(pack.title);setDescription(pack.description);setTags(pack.tags.join(", "));setCover(jpeg);}}/>
      <label>Title <input name="title" value={title} onChange={e=>setTitle(e.target.value)} maxLength={100} required/></label>
      <label>Description <textarea name="description" value={description} onChange={e=>setDescription(e.target.value)} maxLength={5000}/></label>
      <label>Tags (comma separated) <input name="tags" value={tags} onChange={e=>setTags(e.target.value)} maxLength={500}/></label>
      {cover?<p>Original thumbnail selected. <button type="button" onClick={()=>setCover(null)}>Remove thumbnail</button></p>:null}
      <label>Visibility <select value={visibility} onChange={e=>setVisibility(e.target.value)}><option value="private">Private</option><option value="unlisted">Unlisted</option><option value="public">Public</option></select></label>
      {visibility==="private"?<label>Optional scheduled publication (your device time) <input name="publishAt" type="datetime-local"/></label>:null}
      <label>Made for kids? <select name="madeForKids" required defaultValue=""><option value="" disabled>Select</option><option value="no">No</option><option value="yes">Yes</option></select></label>
      <label>Includes altered or synthetic content requiring disclosure? <select name="synthetic" required defaultValue=""><option value="" disabled>Select</option><option value="yes">Yes (including AI-generated music)</option><option value="no">No</option></select></label>
      <label><input type="checkbox" name="confirmed" required/> I approve this video, metadata and visibility/schedule for upload to Limitlessmind Music.</label>
      <button type="submit" className="portal-button">Upload to YouTube</button>
    </fieldset></form>
    {busy||canResume?<progress max={100} value={progress}>{progress}%</progress>:null}
    {canResume&&!busy?<button type="button" onClick={resume}>Resume upload</button>:null}
    {pendingCover&&!busy?<button type="button" onClick={retryCover}>Retry thumbnail only</button>:null}
    <p role="status">{notice}</p>{videoId?<a href={"https://studio.youtube.com/video/"+videoId+"/edit"} target="_blank" rel="noreferrer">Review video in YouTube Studio</a>:null}
  </section>;
}
