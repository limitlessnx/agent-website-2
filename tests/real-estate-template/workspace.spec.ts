import {test,expect} from '@playwright/test';
import {createHmac} from 'node:crypto';
import {mkdir} from 'node:fs/promises';

test('new real estate owner can navigate the shared suite on this viewport',async({page},info)=>{
 const errors:string[]=[];page.on('pageerror',error=>errors.push(error.message));
 const payload=Buffer.from(JSON.stringify({userId:'qa-owner',email:'owner@example.test',organizationId:'10000000-0000-4000-8000-000000000001',organizationSlug:'qa-real-estate',membershipId:'qa-membership',role:'owner',issuedAt:Date.parse('2026-11-17T08:00:00Z')})).toString('base64url');
 await page.context().addCookies([{name:'fluxknight_client_session',value:`${payload}.${createHmac('sha256','synthetic-local-test-secret').update(payload).digest('base64url')}`,domain:'127.0.0.1',path:'/'}]);
 await page.context().route('**/*',route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin!=='http://127.0.0.1:4860')return route.abort();
  if(request.method()==='POST'&&url.pathname==='/api/client-onboarding/events')return route.fulfill({json:{ok:true}});
  if(!['GET','HEAD'].includes(request.method()))return route.abort();
  return route.continue();
 });
 for(const [path,heading] of [
  ['/portal','Good morning'],
  ['/portal/real-estate','Real-estate operations'],
  ['/portal/real-estate/estates','Estate Catalog'],
  ['/portal/real-estate/property-editor','Property Catalog'],
  ['/portal/real-estate/properties','General Property Catalog'],
  ['/portal/real-estate/media','Property Media'],
  ['/portal/real-estate/inspections','Leads and Inspections'],
  ['/portal/real-estate/operations','Real Estate Operations'],
  ['/portal/real-estate/followups','Follow-up Control'],
  ['/portal/real-estate/payments','Payments & Installments'],
  ['/portal/real-estate/payments/installments','Installment Client Management'],
  ['/portal/real-estate/leo','Leo Activity & Approvals'],
  ['/portal/real-estate/maia','Maia Overview'],
  ['/portal/real-estate/daily-briefs','Daily Briefs'],
 ]) {
  const response=await page.goto(path,{waitUntil:'networkidle'});expect(response?.status(),path).toBe(200);
  await expect(page.getByRole('heading',{name:new RegExp(heading.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'))}).first()).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),path).toBeTruthy();
  await expect(page.locator('main a[href^="/dashboard"]')).toHaveCount(0);
  await expect(page.locator('main').last()).not.toContainText('2348127753308');
  if(['/portal/real-estate','/portal/real-estate/property-editor','/portal/real-estate/payments/installments'].includes(path)){
   await mkdir('test-results/real-estate-template/screenshots',{recursive:true});
   await page.screenshot({path:`test-results/real-estate-template/screenshots/${info.project.name}-${path.split('/').pop()}.png`,fullPage:true});
  }
 }
 expect(errors).toEqual([]);
});
