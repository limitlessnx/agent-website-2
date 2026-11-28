/* eslint-disable @typescript-eslint/no-require-imports */
const test=require('node:test'),assert=require('node:assert/strict'),load=require('./helpers/load-typescript.cjs');
function fixture(error=null){const calls=[];const route=load('app/api/client-auth/forgot-password/route.ts',{
 'next/server':{NextResponse:{json:(body,{status=200}={})=>({body,status})}},
 '@/lib/auth-navigation':load('lib/auth-navigation.ts',{},'',{URL}),
 '@/lib/supabase/server':{createClient:async()=>({auth:{resetPasswordForEmail:async(...args)=>{calls.push(args);return {error};}}})},
},'',{URL,console:{error:()=>undefined}});return {calls,post:body=>route.POST({url:'https://fluxknight.space/api/client-auth/forgot-password',json:async()=>body})};}
test('recovery uses the server PKCE client and preserves a safe callback destination',async()=>{
 const f=fixture();assert.equal((await f.post({email:' OWNER@example.com ',next:'/portal/billing'})).status,200);assert.equal(f.calls[0][0],'owner@example.com');const url=new URL(f.calls[0][1].redirectTo);assert.equal(url.pathname,'/auth/recovery');assert.equal(url.searchParams.get('next'),'/portal/billing');
});
test('invalid addresses and hostile redirects cannot initiate an unsafe recovery',async()=>{
 const f=fixture();assert.equal((await f.post({email:'invalid'})).status,400);assert.equal(f.calls.length,0);await f.post({email:'owner@example.com',next:'//attacker.example'});assert.equal(new URL(f.calls[0][1].redirectTo).searchParams.get('next'),'/portal');
});
test('provider outages and rate limits are recoverable errors without an account-existence claim',async()=>{
 for(const [error,status] of [[{code:'over_email_send_rate_limit',status:429},429],[{code:'unexpected_failure',status:500},503]]){const f=fixture(error);const response=await f.post({email:'owner@example.com'});assert.equal(response.status,status);assert.match(response.body.error,/temporarily unavailable/);assert.equal(f.calls.length,1);}
});
