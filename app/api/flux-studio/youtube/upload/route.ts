import { NextResponse } from "next/server";
import { getHomeStudioOverview } from "@/lib/flux-studio-home";
import { youtubeConfig } from "@/lib/flux-studio-youtube";
import { beginUpload,transferUpload,CHUNK_SIZE,THUMBNAIL_MAX_BYTES,setUploadedVideoThumbnail } from "@/lib/flux-studio-upload";

export const runtime="nodejs";
export const dynamic="force-dynamic";
export const maxDuration=120;
function reply(body:unknown,status=200){return NextResponse.json(body,{status,headers:{"Cache-Control":"no-store"}});}
async function actor(request:Request){
  const config=youtubeConfig(),url=new URL(request.url);
  if(request.headers.get("origin")!==url.origin||url.origin!==new URL(config.callback).origin)throw Error("Denied");
  const studio=await getHomeStudioOverview();
  if(studio.state!=="ready"||!studio.youtubeVerified||studio.actor.organizationId!==config.orgId)throw Error("Denied");
  return studio;
}
export async function POST(request:Request){
  try{
    const studio=await actor(request);
    const length=Number(request.headers.get("content-length")||0);
    if(request.headers.get("content-type")==="image/jpeg"){
      if(length>THUMBNAIL_MAX_BYTES)return reply({error:"Thumbnail too large"},413);
      await setUploadedVideoThumbnail(studio.actor,studio.youtubeChannelId,request.headers.get("x-studio-thumbnail")||"",await request.arrayBuffer());
      return reply({state:"attached"});
    }
    if(length>24000)return reply({error:"Invalid request"},400);
    const raw=await request.text();if(raw.length>24000)return reply({error:"Invalid request"},400);
    const input=JSON.parse(raw);
    if(input.action==="status"&&typeof input.session==="string")return reply(await transferUpload(studio.actor,studio.youtubeChannelId,input.session));
    if(input.action!=="begin")return reply({error:"Invalid request"},400);
    return reply({state:"uploading",next:0,session:await beginUpload(studio.actor,studio.youtubeChannelId,input)});
  }catch{return reply({error:"Upload unavailable. Verify authorization, metadata and YouTube Studio before starting again."},409);}
}
export async function PUT(request:Request){
  try{
    const studio=await actor(request),session=request.headers.get("x-studio-upload")||"",offset=Number(request.headers.get("x-studio-offset")||"-1");
    const length=Number(request.headers.get("content-length")||0);
    if(length>CHUNK_SIZE)return reply({error:"Chunk too large"},413);
    const bytes=await request.arrayBuffer();
    if(bytes.byteLength>CHUNK_SIZE)return reply({error:"Chunk too large"},413);
    return reply(await transferUpload(studio.actor,studio.youtubeChannelId,session,offset,bytes));
  }catch{return reply({error:"Upload interrupted. Resume the same session."},409);}
}
