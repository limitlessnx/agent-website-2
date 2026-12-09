import { test, expect } from '@playwright/test';
import { createHmac } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
const token=(value:Record<string,unknown>)=>{const payload=Buffer.from(JSON.stringify({...value,issuedAt:Date.parse('2026-11-17T08:00:00Z')})).toString('base64url');return `${payload}.${createHmac('sha256','synthetic-local-test-secret').update(payload).digest('base64url')}`;};
test('tenant home keeps the reference cards in the same positions',async({browser},info)=>{
 const referenceContext=await browser.newContext({viewport:info.project.use.viewport,isMobile:info.project.use.isMobile,hasTouch:info.project.use.hasTouch});
 const tenantContext=await browser.newContext({viewport:info.project.use.viewport,isMobile:info.project.use.isMobile,hasTouch:info.project.use.hasTouch});
 for(const context of [referenceContext,tenantContext])await context.route('**/*',route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin!=='http://127.0.0.1:4860')return route.abort();
  if(req.method()==='POST'&&url.pathname==='/api/client-onboarding/events')return route.fulfill({json:{ok:true}});
  return ['GET','HEAD'].includes(req.method())?route.continue():route.abort();
 });
 await referenceContext.addCookies([
  {name:'limitless_admin_session',value:token({email:'admin@example.test',name:'Synthetic Admin'}),url:'http://127.0.0.1:4860'},
  {name:'fluxknight_admin_organization',value:'system:limitless-realty',url:'http://127.0.0.1:4860'},
 ]);
 await tenantContext.addCookies([{name:'fluxknight_client_session',value:token({userId:'qa-parity',email:'owner@example.test',organizationId:'10000000-0000-4000-8000-000000000001',organizationSlug:'qa-real-estate',membershipId:'qa-membership',role:'owner'}),url:'http://127.0.0.1:4860'}]);
 const reference=await referenceContext.newPage(),tenant=await tenantContext.newPage();
 await reference.goto('http://127.0.0.1:4860/dashboard',{waitUntil:'networkidle'});
 await tenant.goto('http://127.0.0.1:4860/portal',{waitUntil:'networkidle'});
 for(const page of [reference,tenant]){
  await expect(page.getByRole('heading',{name:'Property Catalog',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Collection Performance',exact:true})).toBeVisible();
  const attention=page.getByRole('region',{name:'Needs Attention'});
  await expect(attention.getByRole('link',{name:/Follow-ups due/})).toBeVisible();
  await expect(attention.getByRole('link',{name:/Inspections to confirm/})).toBeVisible();
  await expect(attention.getByRole('link',{name:/Overdue installments/})).toBeVisible();
  await expect(attention.getByRole('link',{name:/Follow-ups due/})).toHaveAttribute('href',/attention=due/);
  await expect(attention.getByRole('link',{name:/Inspections to confirm/})).toHaveAttribute('href',/attention=confirm/);
  await expect(attention.getByRole('link',{name:/Overdue installments/})).toHaveAttribute('href',/attention=overdue/);
  await page.evaluate(async()=>{
   await document.fonts.ready;
   scrollTo(0,0);
   await new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())));
  });
 }
 const geometry=async(page:typeof tenant)=>page.locator('section[aria-label$="dashboard overview"]').evaluate(root=>{
  const selectors=['[class*="financeHero"]','[aria-label="Business KPIs"]','[aria-label="Needs Attention"]','nav[aria-label$="quick actions"]'];
  const nodes=selectors.map(selector=>root.querySelector(selector)!);
  for(const text of ['Property Catalog','Opportunity movement','Next appointments','Collection Performance','Upcoming Payments','Workspace notices','Recent Activity'])nodes.push([...root.querySelectorAll('h2')].find(h=>h.textContent===text)!.closest('section')!);
  return nodes.map(node=>{const r=node.getBoundingClientRect(),style=getComputedStyle(node);return {x:r.x,y:r.y,width:r.width,height:r.height,radius:style.borderRadius,background:style.backgroundColor};});
 });
 const actual=await geometry(tenant),expected=await geometry(reference);
 expect(actual).toHaveLength(expected.length);
 for(let i=0;i<expected.length;i++){
  for(const key of ['x','y','width','height'] as const)expect(Math.abs(actual[i][key]-expected[i][key]),`card ${i}: ${key}`).toBeLessThanOrEqual(1);
  expect(actual[i].radius).toBe(expected[i].radius);expect(actual[i].background).toBe(expected[i].background);
 }
 const referenceLauncher=reference.getByRole('button',{name:'Open Agent Leo',exact:true});
 const tenantLauncher=tenant.getByRole('button',{name:'Open Agent Leo',exact:true});
 const referenceBox=await referenceLauncher.boundingBox(),tenantBox=await tenantLauncher.boundingBox();
 expect(Math.abs(referenceBox!.width-tenantBox!.width)).toBeLessThanOrEqual(1);
 expect(Math.abs(referenceBox!.height-tenantBox!.height)).toBeLessThanOrEqual(1);
 await tenantLauncher.click();
 const closeLeo=tenant.getByRole('button',{name:'Close Super Leo',exact:true});
 await expect(closeLeo).toBeVisible();expect((await closeLeo.boundingBox())!.height).toBeGreaterThanOrEqual(44);
 await closeLeo.click();await expect(tenantLauncher).toBeFocused();
 const verifyWorkspacePicker=async()=>{
 await tenant.getByRole('button',{name:/Current workspace/}).click();
 await expect(tenant.getByText('System Organizations',{exact:true})).toHaveCount(0);
 await expect(tenant.getByText('Browse tenant organizations',{exact:true})).toHaveCount(0);
 await expect(tenant.locator('a[href^="/dashboard"]')).toHaveCount(0);
 await tenant.getByRole('button',{name:/Current workspace/}).click();
 };
 if((info.project.use.viewport?.width||0)>900)await verifyWorkspacePicker();
 await expect(tenant.locator('main a[href^="/dashboard"]')).toHaveCount(0);
 expect(await tenant.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBeTruthy();
 if((info.project.use.viewport?.width||0)<=900){
  await tenant.getByRole('button',{name:'Open navigation menu',exact:true}).click();
  await expect(tenant.getByRole('dialog',{name:'Workspace navigation'})).toBeVisible();
  await verifyWorkspacePicker();
  await tenant.getByRole('dialog',{name:'Workspace navigation'}).getByRole('button',{name:'Close navigation menu',exact:true}).click();
  await expect(tenant.getByRole('dialog',{name:'Workspace navigation'})).toHaveCount(0);
 }
 await mkdir('test-results/real-estate-template/parity',{recursive:true});
 await reference.evaluate(()=>scrollTo(0,0));
 await reference.screenshot({path:`test-results/real-estate-template/parity/${info.project.name}-reference.png`,fullPage:true});
 await tenant.evaluate(()=>scrollTo(0,0));
 await tenant.screenshot({path:`test-results/real-estate-template/parity/${info.project.name}-tenant.png`,fullPage:true});
 const attention=tenant.getByRole('region',{name:'Needs Attention'});
 for(const [label,heading] of [
  ['Follow-ups due','Follow-ups due'],
  ['Inspections to confirm','Inspections to confirm'],
  ['Overdue installments','Overdue installments'],
 ]){
  const link=attention.getByRole('link',{name:new RegExp(label)});
  const href=await link.getAttribute('href');
  await link.click();
  await expect(tenant).toHaveURL(new URL(href!, 'http://127.0.0.1:4860').href,{timeout:15000});
  await expect(tenant.getByRole('heading',{name:new RegExp("^"+heading)})).toBeVisible({timeout:15000});
  await tenant.goto('http://127.0.0.1:4860/portal',{waitUntil:'networkidle'});
 }
 await referenceContext.close();await tenantContext.close();
});

test('owner sees an in-app confirm option without a connected calendar', async ({page})=>{
  await page.route('**/*',route=>{
    const req=route.request();
    return new URL(req.url()).origin==='http://127.0.0.1:4860' && ['GET','HEAD'].includes(req.method())
      ?route.continue():route.abort();
  });
  await page.context().addCookies([{name:'fluxknight_client_session',value:token({userId:'qa-internal-inspection',email:'owner@example.test',organizationId:'10000000-0000-4000-8000-000000000001',organizationSlug:'qa-real-estate',membershipId:'qa-membership',role:'owner'}),url:'http://127.0.0.1:4860'}]);
  await page.goto('/portal/real-estate/inspections');
  await expect(page.getByText(/No active calendar is configured/)).toBeVisible();
  const record=page.locator('details#inspection-73400000-0000-4000-8000-000000000001');
  await record.locator('summary').click();
  await expect(record.getByLabel('Booking method')).toHaveValue('internal');
  await expect(record.getByLabel('Booking method').locator('option[value="calendar"]')).toHaveCount(0);
  await expect(record.getByRole('button',{name:'Confirm inspection',exact:true})).toBeVisible();
  await expect(record.getByText('Calendar confirmation: Not confirmed')).toBeVisible();
  await expect(record.getByText(/WhatsApp confirmation held/)).toHaveCount(0);
  const confirmed=page.locator('details#inspection-73400000-0000-4000-8000-000000000003');
  await confirmed.locator('summary').click();
  await expect(confirmed.getByText('WhatsApp confirmation held · Not sent',{exact:true})).toBeVisible();
  await expect(confirmed.getByText(/Your inspection at Synthetic estate is confirmed.*11:00.*Lagos time/)).toBeVisible();
});

test('Maia request opens its exact inspection without a calendar', async ({ page }) => {
 await page.route('**/*', route => {
  const req=route.request();
  if(new URL(req.url()).origin!=='http://127.0.0.1:4860') return route.abort();
  return ['GET','HEAD'].includes(req.method()) ? route.continue() : route.abort();
 });
 await page.context().addCookies([{name:'fluxknight_client_session',value:token({userId:'qa-site-visits',email:'owner@example.test',organizationId:'10000000-0000-4000-8000-000000000001',organizationSlug:'qa-real-estate',membershipId:'qa-membership',role:'owner'}),url:'http://127.0.0.1:4860'}]);
 await page.goto('/portal',{waitUntil:'networkidle'});
 const visit=page.getByRole('link',{name:/Fixture estate viewing.*4 Jan 2030.*Time not set.*Requested/});
 await expect(visit).toBeVisible();
 await expect(page.getByRole('link',{name:/Fixture in-app booking.*Confirmed/})).toBeVisible();
 await visit.click();
 await expect(page).toHaveURL(/inspection=73400000-0000-4000-8000-000000000001/, {timeout:15000});
 await expect(page.locator('details#inspection-73400000-0000-4000-8000-000000000001')).toHaveAttribute('open','');
 await expect(page.getByText('Calendar confirmation: Not confirmed')).toBeVisible();
 await page.goto('/portal/real-estate/inspections?inspection=73400000-0000-4000-8000-000000000002');
 await expect(page.locator('main.real-estate-page').getByRole('alert')).toContainText('couldn’t be opened in this workspace');
});
