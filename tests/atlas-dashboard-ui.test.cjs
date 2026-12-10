const test=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const net=require('node:net');
const {spawn}=require('node:child_process');
const {createHmac}=require('node:crypto');
const {existsSync}=require('node:fs');
const {chromium}=require('@playwright/test');

// Runs against a local fake database only; never uses production credentials.
test('Atlas dashboard is administrator-scoped and usable on desktop and mobile', {timeout:120000}, async()=>{
 const db=http.createServer((req,res)=>{
  res.setHeader('Content-Type','application/json');res.setHeader('Content-Range','0-0/1');
  if(req.method==='HEAD'){res.writeHead(200);res.end();return;}
  const name=new URL(req.url,'http://localhost').pathname.split('/').pop();
  const data=name==='organizations'?[{id:'05737e03-f8f0-4202-8e9b-0a8982a1091c',name:'Gencouv',slug:'gencouv',status:'active'}]:name==='gencouv_atlas_subscribers'?[{chat_id:42,first_name:'Synthetic',telegram_username:'synthetic',source:'tiktok_a',consent:true,interest:'nexus',stage:'funded_reported',created_at:'2026-01-01T00:00:00Z',last_seen_at:'2026-01-02T00:00:00Z'}]:name==='gencouv_atlas_reports'?[{id:1,version:1,state:'draft',preview_state:'sent',scheduled_at:'2026-12-31T00:00:00Z',created_at:'2026-12-01T00:00:00Z'}]:[];
  res.end(JSON.stringify(data));
 });
 await new Promise(resolve=>db.listen(0,'127.0.0.1',resolve));
 const dbPort=db.address().port,secret='synthetic-local-atlas-secret';
 const probe=net.createServer();await new Promise(resolve=>probe.listen(0,'127.0.0.1',resolve));const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
 const child=spawn(process.execPath,['node_modules/next/dist/bin/next','dev','--hostname','127.0.0.1','--port',String(port)],{cwd:process.cwd(),env:{PATH:process.env.PATH,NODE_ENV:'development',ADMIN_SESSION_SECRET:secret,LIMITLESS_SUPABASE_URL:`http://127.0.0.1:${dbPort}`,LIMITLESS_SUPABASE_SERVICE_ROLE_KEY:'synthetic-local-key',NEXT_PUBLIC_SUPABASE_URL:`http://127.0.0.1:${dbPort}`,NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:'synthetic-local-public-key',NEXT_TELEMETRY_DISABLED:'1'},stdio:['ignore','pipe','pipe']});
 let logs='';child.stdout.on('data',x=>{logs+=x});child.stderr.on('data',x=>{logs+=x});
 let browser;
 try {
  let ready=false;
  for(let i=0;i<100;i++){try{await fetch(`http://127.0.0.1:${port}/login`);ready=true;break;}catch{await new Promise(r=>setTimeout(r,200));}}
  assert.ok(ready,'Local app did not start');
  browser=await chromium.launch({headless:true,...(existsSync('/usr/bin/chromium')?{executablePath:'/usr/bin/chromium'}:{}),args:['--no-sandbox']});
  const context=await browser.newContext();
  let page=await context.newPage();
  const anonymous=await page.goto(`http://127.0.0.1:${port}/dashboard/gencouv/atlas`);
  assert.match(page.url(),/login/,`Anonymous status ${anonymous.status()}; body: ${(await page.locator('body').innerText()).slice(0,300)}; logs: ${logs.slice(-1500)}`);
  const data=Buffer.from(JSON.stringify({email:'synthetic@example.test',name:'Synthetic Admin',issuedAt:Date.now()})).toString('base64url');
  const signature=createHmac('sha256',secret).update(data).digest('base64url');
  await context.addCookies([{name:'limitless_admin_session',value:`${data}.${signature}`,url:`http://127.0.0.1:${port}`},{name:'fluxknight_admin_organization',value:'system:gencouv',url:`http://127.0.0.1:${port}`}]);
  await page.close();page=await context.newPage();
  for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
   await page.setViewportSize(viewport);
   await page.goto(`http://127.0.0.1:${port}/dashboard/gencouv/atlas`);
   await page.getByRole('heading',{name:'Atlas subscribers'}).waitFor();
   assert.equal(await page.getByText('Synthetic · @synthetic · 42').count(),1);
   assert.equal(await page.getByRole('heading',{name:'Broadcast reports'}).count(),1);
   assert.equal(await page.getByRole('heading',{name:'Follow-up queue'}).count(),1);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true,'Page should not overflow viewport');
  }
 } finally {if(browser)await browser.close();child.kill('SIGTERM');await new Promise(resolve=>db.close(resolve));}
});
