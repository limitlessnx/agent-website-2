import {test,expect,type BrowserContext,type Page} from '@playwright/test';
import {createHmac} from 'node:crypto';
const origin='http://127.0.0.1:4400';
async function signIn(context:BrowserContext){
 const body=Buffer.from(JSON.stringify({email:'admin@example.test',name:'Synthetic Admin',issuedAt:Date.now()})).toString('base64url');
 await context.addCookies([{name:'limitless_admin_session',value:body+'.'+createHmac('sha256','synthetic-local-test-secret').update(body).digest('base64url'),url:origin},{name:'fluxknight_admin_organization',value:'system:gencouv',url:origin}]);
}
async function importContacts(page:Page,filename:string,contacts:string,grant=true){
 const panel=page.locator('#gencouv-contact-import');
 await panel.locator('#gencouv-upload').setInputFiles({name:filename,mimeType:'text/csv',buffer:Buffer.from('Email,Name\n'+contacts)});
 await panel.getByRole('checkbox').setChecked(grant);
 if(grant)await panel.getByLabel('Where was consent obtained?').fill('Synthetic recorded opt-in for fixture testing');
 await panel.getByRole('button',{name:'Preview contacts',exact:true}).click();
 await expect(panel.getByText('Import preview',{exact:true})).toBeVisible();
 await panel.getByRole('button',{name:'Save reviewed contacts',exact:true}).click();
 await expect(panel.getByRole('status').filter({hasText:'saved'})).toBeVisible();
}
async function message(page:Page){
 const bulk=page.locator('#bulk-campaigns');
 await bulk.getByLabel('Campaign subject',{exact:true}).fill('Synthetic uploaded audience');
 await bulk.getByRole('textbox',{name:'Campaign message',exact:true}).fill('Hello [Name],\n\nSynthetic review only.');
}
test.beforeEach(async({context})=>{
 await context.request.get('http://127.0.0.1:4401/__qa/reset');
 await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
 await signIn(context);
});
test('duplicate upload becomes a dated exact list and one review click enables a guarded Brevo send',async({page,context},info)=>{
 await page.route('**/api/dashboard/gencouv/brevo-readiness',route=>route.fulfill({json:{configured:true,reachable:true,sendingAvailable:true,note:'Ready to send',accountCredits:300,remaining:300,used:0,verifiedSenders:['news@first.example.test'],domains:[{domain:'first.example.test',authenticated:true,senders:['news@first.example.test']}]}}));
 await page.goto('/dashboard/gencouv/marketing',{waitUntil:'networkidle'});
 await importContacts(page,'original-list.csv','alpha@example.test,Alpha Original\nbeta@example.test,Beta Original\noutside@example.test,Outside Upload');
 const initial=await(await context.request.get('http://127.0.0.1:4401/__qa/state')).json();
 await importContacts(page,'reviewed-today.csv','alpha@example.test,Replacement Name\nbeta@example.test,Replacement Name');
 const bulk=page.locator('#bulk-campaigns'),list=bulk.getByRole('combobox',{name:'Recipient list',exact:true});
 await expect(list.locator('option:checked')).toHaveText(/reviewed-today\.csv · .+ · 2 contacts/);
 await expect(page.getByRole('status').filter({hasText:'2 already existed'})).toBeVisible();
 await bulk.getByLabel('Email provider',{exact:true}).selectOption('brevo');
 await bulk.getByLabel('Sending domain',{exact:true}).selectOption('first.example.test');
 await bulk.getByLabel('Sender',{exact:true}).selectOption('news@first.example.test');
 await message(page);
 await expect(bulk.getByRole('button',{name:'Review recipients and message',exact:true})).toBeEnabled();
 await bulk.getByRole('button',{name:'Review recipients and message',exact:true}).click();
 await expect(bulk.getByText(/2 reviewed · 2 eligible/)).toBeVisible();
 await expect(bulk.getByLabel('Personalized message text',{exact:true})).toContainText('Original');
 await expect(bulk.locator('.gencouv-recipient-list')).not.toContainText('outside@example.test');
 const send=bulk.getByRole('button',{name:'Send one-time email to 2 recipients',exact:true});
 await expect(send).toBeDisabled();
 await bulk.getByLabel(/I confirm these recipients/).check();await expect(send).toBeDisabled();
 await bulk.getByLabel(/I reviewed the recipients/).check();await expect(send).toBeEnabled();
 await send.scrollIntoViewIfNeeded();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(info.project.use.viewport!.width+1);
 await page.screenshot({path:`test-results/gencouv-captures/upload-send-ready-${info.project.name}.png`,fullPage:true,animations:'disabled',style:'nextjs-portal{display:none!important}'});
 const attempts:Array<Record<string,unknown>>=[];
 await page.route('**/api/dashboard/gencouv/bulk-send',route=>{attempts.push(route.request().postDataJSON());return route.fulfill({json:{batch_id:'aaaaaaaa-2222-4222-8222-222222222222',status:'submitted',note:'Synthetic provider acceptance; no real email sent.'}});});
 await send.click();await expect(bulk.getByRole('status').filter({hasText:'Synthetic provider acceptance'})).toBeVisible();
 expect(attempts).toHaveLength(1);expect(attempts[0].provider).toBe('brevo');expect(attempts[0].from).toBe('news@first.example.test');
 expect([...(attempts[0].contact_ids as string[])].sort()).toEqual(initial.contacts.filter((contact:{email:string})=>contact.email!=='outside@example.test').map((contact:{id:string})=>contact.id).sort());
 const after=await(await context.request.get('http://127.0.0.1:4401/__qa/state')).json();expect(after.calls).toBe(0);expect(after.contacts).toHaveLength(3);
 for(const original of initial.contacts){const current=after.contacts.find((contact:{id:string})=>contact.id===original.id);expect(current.created_at).toBe(original.created_at);expect(current.metadata).toEqual(original.metadata);expect(current.full_name).toBe(original.full_name);}
 const uploads=(await(await context.request.get('/api/dashboard/gencouv/contact-import?view=imports')).json()).history;
 expect(uploads[0]).toMatchObject({filename:'reviewed-today.csv',total:2,new_contacts:0,existing_contacts:2,available:true});expect(new Date(uploads[0].uploaded_at).getTime()).toBeGreaterThan(0);
 await page.reload({waitUntil:'networkidle'});await expect(list).toHaveValue(uploads[0].id);await expect(list.locator('option:checked')).toContainText('reviewed-today.csv');
});
test('unknown consent stays blocked and reusing an upload explicitly restores its exact selection',async({page,context})=>{
 await page.goto('/dashboard/gencouv/marketing',{waitUntil:'networkidle'});
 await importContacts(page,'unverified.csv','unverified@example.test,Unverified',false);await message(page);
 const bulk=page.locator('#bulk-campaigns');await bulk.getByRole('button',{name:'Review recipients and message',exact:true}).click();
 await expect(bulk.getByText(/1 reviewed · 0 eligible · 1 permission unverified/)).toBeVisible();
 await bulk.getByLabel(/I confirm these recipients/).check();await bulk.getByLabel(/I reviewed the recipients/).check();
 await expect(bulk.getByRole('button',{name:'Send one-time email to 0 recipients',exact:true})).toBeDisabled();
 await bulk.getByRole('combobox',{name:'Recipient list',exact:true}).selectOption('');
 await page.locator('#gencouv-contact-import').getByRole('button',{name:'Use these 1 contacts in campaign',exact:true}).click();
 await expect(bulk.getByRole('combobox',{name:'Recipient list',exact:true})).not.toHaveValue('');
 await expect(bulk.getByLabel(/I confirm these recipients/)).not.toBeChecked();
 expect((await(await context.request.get('http://127.0.0.1:4401/__qa/state')).json()).calls).toBe(0);
});
test('an interrupted submit retains its exact request and prevents changing lists or recipients',async({page})=>{
 await page.goto('/dashboard/gencouv/marketing',{waitUntil:'networkidle'});
 await importContacts(page,'retry.csv','retry@example.test,Retry');await message(page);
 const bulk=page.locator('#bulk-campaigns');await bulk.getByRole('button',{name:'Review recipients and message',exact:true}).click();
 await bulk.getByLabel(/I confirm these recipients/).check();await bulk.getByLabel(/I reviewed the recipients/).check();
 const attempts:Array<Record<string,unknown>>=[];
 await page.route('**/api/dashboard/gencouv/bulk-send',route=>{attempts.push(route.request().postDataJSON());return attempts.length===1?route.abort('failed'):route.fulfill({json:{batch_id:'aaaaaaaa-3333-4333-8333-333333333333',status:'unknown',note:'Synthetic saved uncertainty. Do not resend.'}});});
 await bulk.getByRole('button',{name:'Send one-time email to 1 recipient',exact:true}).click();
 await expect(bulk.getByRole('button',{name:'Check saved batch result',exact:true})).toBeEnabled();
 await expect(bulk.getByRole('combobox',{name:'Recipient list',exact:true})).toBeDisabled();await expect(bulk.getByLabel('Email provider',{exact:true})).toBeDisabled();
 await expect(bulk.getByLabel(/I confirm these recipients/)).toBeDisabled();
 await bulk.getByRole('button',{name:'Check saved batch result',exact:true}).click();expect(attempts).toHaveLength(2);expect(attempts[1]).toEqual(attempts[0]);
 await expect(bulk.getByRole('alert').filter({hasText:'Synthetic saved uncertainty'})).toBeVisible();
});

test('saved templates keep the uploaded audience and the final review action selects recipients without a zero-recipient dead end',async({page,context},info)=>{
 await page.route('**/api/dashboard/gencouv/brevo-readiness',route=>route.fulfill({json:{configured:true,reachable:true,sendingAvailable:true,note:'Ready to send',accountCredits:300,remaining:300,used:0,verifiedSenders:['news@first.example.test'],domains:[{domain:'first.example.test',authenticated:true,senders:['news@first.example.test']}]}}));
 const category='aaaaaaaa-1111-4111-8111-111111111111';
 const template=await context.request.post('/api/dashboard/gencouv/campaigns',{headers:{origin},data:{from:'news@first.example.test',category_id:category,subject:'Saved message for uploaded leads',text:'Hello [Name], synthetic saved message.'}});expect(template.status()).toBe(200);const templateId=(await template.json()).campaign.id;
 const revised=await context.request.post('/api/dashboard/gencouv/campaigns',{headers:{origin},data:{from:'news@first.example.test',subject:'Revised saved message',text:'Hello [Name], revised synthetic content.'}});expect(revised.status()).toBe(200);const revisedId=(await revised.json()).campaign.id;
 await page.goto('/dashboard/gencouv/marketing',{waitUntil:'networkidle'});
 await importContacts(page,'sixteen-uploaded-leads.csv',Array.from({length:16},(_,i)=>`uploaded${i}@example.test,Contact ${i}`).join('\n'));
 const bulk=page.locator('#bulk-campaigns'),list=bulk.getByRole('combobox',{name:'Recipient list',exact:true});const chosenUpload=await list.inputValue();
 await bulk.getByRole('combobox',{name:'Saved campaign',exact:true}).selectOption(templateId);
 await expect(bulk.getByRole('combobox',{name:'Recipient category',exact:true})).toHaveValue('');
 await expect(bulk.getByText('Ready to send',{exact:true})).toBeVisible();
 const library=bulk.getByRole('region',{name:'Saved campaign message template',exact:true});
 await library.getByRole('combobox',{name:'Saved campaign message template',exact:true}).selectOption(templateId);await library.getByRole('button',{name:'Load selected template',exact:true}).click();
 await expect(list).toHaveValue(chosenUpload);await expect(bulk.getByText(/16 contacts in sixteen-uploaded-leads.csv/)).toBeVisible();await expect(bulk.getByText(/^0 recipients selected/)).toHaveCount(0);await expect(bulk.getByLabel(/I confirm these recipients/)).toBeDisabled();
 const finalAction=bulk.getByRole('region',{name:'Send batch review',exact:true});const review=finalAction.getByRole('button',{name:'Review and select recipients',exact:true});await expect(review).toBeEnabled();await review.click();
 await expect(bulk.getByText(/^16 recipients selected/)).toBeVisible();await expect(bulk.getByRole('button',{name:'Send one-time email to 16 recipients',exact:true})).toBeDisabled();
 const campaignId=await bulk.getByRole('combobox',{name:'Saved campaign',exact:true}).inputValue();expect(campaignId).not.toBe(templateId);
 // A deliberate nonmatching category is explained and can be removed without broadening outside the upload.
 await bulk.getByRole('combobox',{name:'Recipient category',exact:true}).selectOption(category);await review.click();await expect(bulk.getByText('No contacts in sixteen-uploaded-leads.csv match the selected category. Your uploaded list is still selected.',{exact:true})).toBeVisible();
 await bulk.getByRole('button',{name:'Review all contacts in this upload',exact:true}).click();await expect(bulk.getByText(/^16 recipients selected/)).toBeVisible();await expect(list).toHaveValue(chosenUpload);await expect(bulk.getByRole('combobox',{name:'Recipient category',exact:true})).toHaveValue('');
 await bulk.locator('.gencouv-recipient-list input[type=checkbox]').first().uncheck();
 await library.getByRole('combobox',{name:'Saved campaign message template',exact:true}).selectOption(revisedId);await library.getByRole('button',{name:'Load selected template',exact:true}).click();
 await expect(bulk.getByLabel('Campaign subject',{exact:true})).toHaveValue('Revised saved message');await expect(list).toHaveValue(chosenUpload);await expect(bulk.getByText(/^15 recipients selected/)).toBeVisible();await expect(bulk.getByRole('combobox',{name:'Saved campaign',exact:true})).toHaveValue('');
 await expect(bulk.getByLabel(/I reviewed the recipients/)).toBeDisabled();await expect(review).toBeEnabled();await review.click();await expect(bulk.getByText(/^15 recipients selected/)).toBeVisible();
 const finalCampaignId=await bulk.getByRole('combobox',{name:'Saved campaign',exact:true}).inputValue();expect(finalCampaignId).not.toBe(campaignId);
 const originals=(await(await context.request.get('/api/dashboard/gencouv/campaigns')).json()).campaigns;expect(originals.find((item:{id:string})=>item.id===templateId)).toMatchObject({subject:'Saved message for uploaded leads',text_body:'Hello [Name], synthetic saved message.',category_id:category});expect(originals.find((item:{id:string})=>item.id===revisedId)).toMatchObject({subject:'Revised saved message',text_body:'Hello [Name], revised synthetic content.'});
 await bulk.getByLabel(/I confirm these recipients/).check();await bulk.getByLabel(/I reviewed the recipients/).check();
 const send=finalAction.getByRole('button',{name:'Send one-time email to 15 recipients',exact:true});await expect(send).toBeEnabled();await send.scrollIntoViewIfNeeded();await page.screenshot({path:`test-results/gencouv-captures/template-recipient-review-${info.project.name}.png`,animations:'disabled',style:'nextjs-portal{display:none!important}'});
 const payloads:Array<Record<string,unknown>>=[];await page.route('**/api/dashboard/gencouv/bulk-send',route=>{payloads.push(route.request().postDataJSON());return route.fulfill({json:{batch_id:'aaaaaaaa-4444-4444-8444-444444444444',status:'submitted',note:'Synthetic saved-template acceptance; no external email.'}});});
 await send.click();await expect(bulk.getByRole('status').filter({hasText:'Synthetic saved-template acceptance'})).toBeVisible();expect(payloads).toHaveLength(1);expect(payloads[0].contact_ids).toHaveLength(15);expect(new Set(payloads[0].contact_ids as string[]).size).toBe(15);expect(payloads[0].campaign_id).toBe(finalCampaignId);expect(payloads[0].provider).toBe('brevo');expect((await(await context.request.get('http://127.0.0.1:4401/__qa/state')).json()).calls).toBe(0);
});
