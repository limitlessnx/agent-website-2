const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),load=require('./helpers/load-typescript.cjs');

test('guide edits require administrator authorization and approved media domains',async()=>{
 let allowed=false,writes=0;
 class RequestError extends Error{constructor(message,status=400){super(message);this.status=status;}}
 const validation=await import('../lib/atlas/guide-validation.mjs');
 const api=load(path.resolve('app/api/dashboard/gencouv/atlas/guides/route.ts'),{
  '@/lib/atlas/guide-validation.mjs':validation,
  '@/lib/gencouv-admin':{GencouvRequestError:RequestError,gencouvPrivateHeaders:{},gencouvError:e=>({message:e.message,status:e.status||503}),requireGencouvAdmin:async()=>{if(!allowed)throw new RequestError('Forbidden',403);return {db:{from:()=>({upsert:async()=>{writes++;return {error:null};}})}};}},
 },'',{Request,Response});
 const req=body=>new Request('https://example.test/api',{method:'POST',body:JSON.stringify(body)});
 const body={step:'account',instruction:'Open the accounts section.',mediaUrl:'https://lirunex.com/guide/'};
 assert.equal((await api.POST(req(body))).status,403);allowed=true;
 assert.equal((await api.POST(req({...body,mediaUrl:'https://attacker.test/image'}))).status,400);
 assert.equal((await api.POST(req({...body,instruction:'Send your password'}))).status,400);
 assert.equal((await api.POST(req(body))).status,200);assert.equal(writes,1);
});
