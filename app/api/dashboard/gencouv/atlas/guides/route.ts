import {gencouvError,gencouvPrivateHeaders,requireGencouvAdmin,GencouvRequestError} from "@/lib/gencouv-admin";
import {validateAtlasGuide} from "@/lib/atlas/guide-validation.mjs";

export async function POST(request:Request) {
 try {
  const {db}=await requireGencouvAdmin(request);
  const raw=await request.text();if(raw.length>4096)throw new GencouvRequestError("Request is too large.",413);
  let body:{step?:unknown;instruction?:unknown;mediaUrl?:unknown};
  try {body=JSON.parse(raw);} catch {throw new GencouvRequestError("Invalid request.");}
  if(!body || typeof body!=="object" || !validateAtlasGuide(body.step,body.instruction,body.mediaUrl)) throw new GencouvRequestError("Use a supported step, safe guidance without figures or links, and an official HTTPS media link.");
  const {error}=await db.from("gencouv_atlas_guides").upsert({step:body.step,instruction:body.instruction,media_url:body.mediaUrl || null,updated_at:new Date().toISOString()},{onConflict:"step"});
  if(error)throw error;
  return Response.json({success:true},{headers:gencouvPrivateHeaders});
 } catch(error) {const result=gencouvError(error);return Response.json({error:result.message},{status:result.status,headers:gencouvPrivateHeaders});}
}
