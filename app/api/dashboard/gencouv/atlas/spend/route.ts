import {gencouvError,gencouvPrivateHeaders,requireGencouvAdmin,GencouvRequestError} from "@/lib/gencouv-admin";

export const dynamic="force-dynamic";
export async function POST(request:Request) {
 try {
  const {db}=await requireGencouvAdmin(request);
  const raw=await request.text();
  if(raw.length>4096) throw new GencouvRequestError("Request is too large.",413);
  let body:{source?:unknown;amount?:unknown};
  try {body=JSON.parse(raw);} catch {throw new GencouvRequestError("Invalid request.");}
  if(!body || typeof body!=="object" || Array.isArray(body)) throw new GencouvRequestError("Invalid request.");
  const source=typeof body.source==="string"?body.source.trim():"";
  const amount=typeof body.amount==="string"?body.amount.trim():"";
  if(!/^[A-Za-z0-9_-]{1,64}$/.test(source) || !/^\d{1,10}(?:\.\d{1,2})?$/.test(amount)) throw new GencouvRequestError("Enter a valid campaign code and nonnegative USD amount with at most two decimals.");
  const {error}=await db.from("gencouv_atlas_campaign_spend").upsert({source,amount_usd:amount,updated_at:new Date().toISOString()},{onConflict:"source"});
  if(error) throw error;
  return Response.json({success:true},{headers:gencouvPrivateHeaders});
 } catch(error) {
  const result=gencouvError(error);
  return Response.json({error:result.message},{status:result.status,headers:gencouvPrivateHeaders});
 }
}
