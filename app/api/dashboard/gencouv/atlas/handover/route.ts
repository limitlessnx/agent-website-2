import {gencouvError,gencouvPrivateHeaders,requireGencouvAdmin,GencouvRequestError} from "@/lib/gencouv-admin";

export async function POST(request:Request) {
 try {
  const {db,session}=await requireGencouvAdmin(request);
  const raw=await request.text();if(raw.length>1024)throw new GencouvRequestError("Request is too large.",413);
  let body:{chatId?:unknown};try{body=JSON.parse(raw);}catch{throw new GencouvRequestError("Invalid request.");}
  const chatId=body?.chatId;
  if(typeof chatId!=="number" || !Number.isSafeInteger(chatId) || chatId<1)throw new GencouvRequestError("Valid Telegram user ID required.");
  const {data,error}=await db.rpc("gencouv_atlas_resolve_handover",{p_chat_id:chatId,p_actor:session.userId || session.email});
  if(error)throw error;if(data!==true)throw new GencouvRequestError("This request is no longer open.",409);
  return Response.json({success:true},{headers:gencouvPrivateHeaders});
 } catch(error) {const result=gencouvError(error);return Response.json({error:result.message},{status:result.status,headers:gencouvPrivateHeaders});}
}
