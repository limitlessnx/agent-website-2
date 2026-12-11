const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),load=require('./helpers/load-typescript.cjs');

test('campaign spend uses scoped authorization and never purchases advertising',async()=>{
 let authorized=false,writes=0,saved;
 class RequestError extends Error {constructor(message,status=400){super(message);this.status=status;}}
 const api=load(path.resolve('app/api/dashboard/gencouv/atlas/spend/route.ts'),{
  '@/lib/gencouv-admin':{GencouvRequestError:RequestError,gencouvPrivateHeaders:{'Cache-Control':'private, no-store'},gencouvError:e=>({message:e.message,status:e.status||503}),requireGencouvAdmin:async()=>{
   if(!authorized)throw new RequestError('Forbidden',403);
   return {db:{from:table=>{assert.equal(table,'gencouv_atlas_campaign_spend');return {upsert:async row=>{writes++;saved=row;return {error:null};}}}}};
  }},
 },'',{Request,Response});
 const request=body=>new Request('https://example.test/api',{method:'POST',body:JSON.stringify(body)});
 assert.equal((await api.POST(request({source:'tiktok_a',amount:'25.00'}))).status,403);assert.equal(writes,0);
 authorized=true;
 assert.equal((await api.POST(request({source:'invalid source',amount:'25.00'}))).status,400);
 assert.equal((await api.POST(request({source:'tiktok_a',amount:'-1'}))).status,400);
 assert.equal((await api.POST(request({source:'tiktok_a',amount:'25.00'}))).status,200);
 assert.equal(writes,1);assert.equal(saved.source,'tiktok_a');assert.equal(saved.amount_usd,'25.00');
});
