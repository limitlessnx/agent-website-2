/* eslint-disable @typescript-eslint/no-require-imports */
const test=require('node:test'),assert=require('node:assert/strict');
const load=require('./helpers/load-typescript.cjs');
function fixture({role='owner',paid=false,timeout=false}={}){
 const writes=[],provider=[];
 const route=load('app/api/payments/create/route.ts',{
  'node:crypto':{default:require('node:crypto')},
  'next/server':{NextResponse:{json:(body,{status=200}={})=>({body,status})}},
  '@/lib/client-auth':{getClientSession:async()=>({organizationId:'org',userId:'owner',email:'owner@example.com'})},
  '@/lib/organization-membership':{getOrganizationAccessContext:async()=>({role}),assertOrganizationOwner:access=>{if(access.role!=='owner')throw Error('owner only');}},
  '@/lib/organization-display-name':{getOrganizationDisplayName:async()=>'Synthetic organization'},
  '@/lib/payments/region':load('lib/payments/region.ts',{'next/headers':{}},'',{Headers}),
  '@/lib/payments/catalog':{getPublicPlan:async(_slug,region)=>({id:'plan',slug:'whatsapp-ai-starter',name:'Basic',recurringFee:region==='NG'?50000:200,metadata:{flutterwave_payment_plans:{ngn:174805,usd:174806}}})},
  '@/lib/supabase-server-rest':{supabaseRest:async(path,options)=>{
   if(path.startsWith('organization_subscriptions?'))return paid?[{status:'active',provider_subscription_id:'existing'}]:[];
   writes.push({path,body:JSON.parse(options.body)});return path==='checkout_sessions'?[{id:'checkout'}]:[];
  }},
  '@/lib/payments/flutterwave':{flutterwaveRequest:async(path,options)=>{provider.push({path,body:JSON.parse(options.body)});if(timeout)throw Error('Synthetic timeout');return {data:{link:'https://checkout.flutterwave.com/synthetic'}};}},
 },'',{console:{error:()=>undefined}});
 const request=(body,headers={})=>route.POST({headers:new Headers(headers),json:async()=>body});
 return {request,writes,provider};
}
test('NGN and the international pricing selection initialize the exact reviewed recurring amount',async()=>{
 for(const [currency,cookie,amount,planId] of [['NGN','',50000,174805],['USD','fluxknight-pricing-view=international',200,174806]]){
  const f=fixture();const r=await f.request({planSlug:'whatsapp-ai-starter',currency},{'accept-language':'en-NG',cookie});
  assert.equal(r.status,200);assert.equal(r.body.monthlyAmount,amount);assert.equal(f.provider[0].body.payment_plan,planId);assert.equal(f.provider[0].body.currency,currency);assert.equal(f.writes[0].body.organization_id,'org');assert.equal(f.writes[0].body.customer_name,'Synthetic organization');
 }
});
test('a changed pricing region is rejected before checkout creation',async()=>{
 const f=fixture();const r=await f.request({planSlug:'whatsapp-ai-starter',currency:'USD'},{'accept-language':'en-NG'});assert.equal(r.status,409);assert.equal(f.writes.length,0);assert.equal(f.provider.length,0);
});
test('managers and existing paid subscriptions cannot create a second recurring checkout',async()=>{
 for(const [options,status] of [[{role:'manager'},403],[{paid:true},409]]){
  const f=fixture(options);assert.equal((await f.request({planSlug:'whatsapp-ai-starter'})).status,status);assert.equal(f.writes.length,0);assert.equal(f.provider.length,0);
 }
});
test('a provider timeout is recorded and never automatically retried or charged again',async()=>{
 const f=fixture({timeout:true});assert.equal((await f.request({planSlug:'whatsapp-ai-starter',currency:'USD'})).status,500);assert.equal(f.provider.length,1);assert.equal(f.writes.at(-1).body.status,'failed');
});
