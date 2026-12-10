const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),load=require('./helpers/load-typescript.cjs');
test('click redirect tracks only well-formed tokens and always goes to official community',async()=>{
 let calls=0;
 const api=load(path.resolve('app/api/gencouv/atlas/click/route.ts'),{'@/lib/supabase-server-rest':{supabaseRest:async()=>{calls++;throw Error('synthetic outage');}}},'',{Request,Response,URL});
 let response=await api.GET(new Request('https://example.test/api?token=invalid'));
 assert.equal(response.status,302);assert.equal(response.headers.get('location'),'https://t.me/Tradewithgencouv');assert.equal(calls,0);
 response=await api.GET(new Request('https://example.test/api?token=00000000-0000-4000-8000-000000000001'));
 assert.equal(response.status,302);assert.equal(response.headers.get('cache-control'),'no-store');assert.equal(calls,1);
});
