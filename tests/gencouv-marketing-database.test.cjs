const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const {PGlite}=require('@electric-sql/pglite');
const org='05737e03-f8f0-4202-8e9b-0a8982a1091c',other='aaaaaaaa-1111-4111-8111-111111111111',contact='bbbbbbbb-1111-4111-8111-111111111111';
const importMembershipMigration='supabase/migrations/20261129090733_gencouv_import_membership.sql';
let db;test.before(async()=>{db=new PGlite();await db.exec(fs.readFileSync('tests/fixtures/gencouv-marketing.sql','utf8'));await db.exec(fs.readFileSync('supabase/migrations/20261122181636_gencouv_email_marketing_reliability.sql','utf8'));await db.exec(fs.readFileSync('supabase/migrations/20261123075453_gencouv_native_dashboard_controls.sql','utf8'));await db.exec(fs.readFileSync('supabase/migrations/20261124150809_gencouv_contact_name_personalization.sql','utf8'));for (const migration of [
  '20261128070620_gencouv_brevo_reservations.sql',
  '20261128070632_gencouv_brevo_delivery_events.sql',
  '20261128070637_gencouv_brevo_receipts.sql',
]) await db.exec(fs.readFileSync('supabase/migrations/' + migration, 'utf8'));await db.exec(fs.readFileSync(importMembershipMigration,'utf8'));await db.query('insert into organizations(id) values($1),($2)',[org,other]);await db.query("insert into gencouv_campaign_settings(organization_id,campaign_key,daily_send_limit) values($1,'gencouv_long_form_copy_trading',10)",[org]);await db.query("insert into crm_customers(id,organization_id,email,full_name,metadata) values($1,$2,'eligible@example.test','Synthetic Contact',$3)",[contact,org,JSON.stringify({marketing_consent:'granted',consent_source:'Synthetic explicit opt-in',consent_recorded_at:'2026-11-01T00:00:00Z'})]);});test.after(async()=>{await db?.close();});
async function reserve(key,hash='hash',extra={}){const input={mode:'one_time',from:'info@gencouv.com',subject:'Synthetic campaign',text:'Synthetic message',contact_ids:[contact],confirmed:true,consent_confirmed:true,...extra};return(await db.query('select gencouv_reserve_send_batch($1,$2,$3,$4,$5) as result',[org,key,hash,JSON.stringify(input),'operator@example.test'])).rows[0].result;}
test('new batch reserves existing ledger before submission and request replay never creates duplicates',async()=>{const key='cccccccc-1111-4111-8111-111111111111';const first=await reserve(key);assert.equal(first.created,true);assert.equal(first.messages[0].status,'queued');const second=await reserve(key);assert.equal(second.created,false);assert.equal(second.batch_id,first.batch_id);assert.equal(second.messages[0].id,first.messages[0].id);await assert.rejects(()=>reserve(key,'changed'),/different content/);});
test('unknown submissions remain held and authorized at most once',async()=>{const r=await reserve('cccccccc-2222-4222-8222-222222222222');assert.equal((await db.query('select gencouv_authorize_send_batch($1,$2) as allowed',[org,r.batch_id])).rows[0].allowed,true);assert.equal((await db.query('select gencouv_authorize_send_batch($1,$2) as allowed',[org,r.batch_id])).rows[0].allowed,false);const done=(await db.query("select gencouv_finish_send_batch($1,$2,'unknown','[]','Synthetic timeout') as result",[org,r.batch_id])).rows[0].result;assert.equal(done.messages[0].status,'unknown');assert.equal((await reserve('cccccccc-2222-4222-8222-222222222222')).created,false);});
test('suppression is rechecked immediately before submission',async()=>{const r=await reserve('cccccccc-3333-4333-8333-333333333333');await db.query("insert into gencouv_suppression_list(organization_id,normalized_email,reason) values($1,'eligible@example.test','test')",[org]);assert.equal((await db.query('select gencouv_authorize_send_batch($1,$2) as allowed',[org,r.batch_id])).rows[0].allowed,false);await db.query('delete from gencouv_suppression_list where organization_id=$1',[org]);});
test('limit-only changes preserve both OFF and verified ON without enabling unverified workers',async()=>{const r=(await db.query('select gencouv_update_campaign_state($1,null,12,$2) as result',[org,'operator@example.test'])).rows[0].result;assert.equal(r.enabled,false);assert.equal(r.daily_limit,12);await assert.rejects(()=>db.query('select gencouv_update_campaign_state($1,true,null,$2)',[org,'operator@example.test']),/requires verification/);await db.query("update gencouv_campaign_settings set metadata=metadata||'{\"outbound_worker_gate_verified\":true}'::jsonb where organization_id=$1",[org]);try{const on=(await db.query('select gencouv_update_campaign_state($1,true,null,$2) as result',[org,'operator@example.test'])).rows[0].result;assert.equal(on.enabled,true);const changed=(await db.query('select gencouv_update_campaign_state($1,null,13,$2) as result',[org,'operator@example.test'])).rows[0].result;assert.equal(changed.enabled,true);assert.equal(changed.daily_limit,13);}finally{await db.query('select gencouv_update_campaign_state($1,false,null,$2)',[org,'operator@example.test']);await db.query("update gencouv_campaign_settings set metadata=metadata-'outbound_worker_gate_verified' where organization_id=$1",[org]);}});
test('import is idempotent, case-insensitive, batch-attributed and never upgrades existing unknown consent',async()=>{await db.query("insert into crm_customers(organization_id,email,metadata) values($1,'existing@example.test','{}')",[org]);const key='dddddddd-1111-4111-8111-111111111111';const args=[org,key,'hash',JSON.stringify([{email:'EXISTING@example.test',full_name:'Existing'},{email:'new@example.test',full_name:'New'}]),null,true,'Synthetic explicit signup authorization','synthetic.csv','operator@example.test'];const first=(await db.query('select gencouv_import_contacts($1,$2,$3,$4,$5,$6,$7,$8,$9) as result',args)).rows[0].result;assert.equal(first.imported,1);assert.equal(first.already_saved,1);const replay=(await db.query('select gencouv_import_contacts($1,$2,$3,$4,$5,$6,$7,$8,$9) as result',args)).rows[0].result;assert.deepEqual(replay,first);const rows=(await db.query("select email,metadata from crm_customers where organization_id=$1 and email in ('existing@example.test','new@example.test')",[org])).rows;assert.equal(rows.find(r=>r.email==='existing@example.test').metadata.marketing_consent,undefined);assert.equal(rows.find(r=>r.email==='new@example.test').metadata.import_batch_id,key);});
test('delivery events are idempotent and out-of-order sent events cannot erase delivery or suppression',async()=>{const r=await reserve('cccccccc-4444-4444-8444-444444444444');const provider='eeeeeeee-1111-4111-8111-111111111111';await db.query('select gencouv_authorize_send_batch($1,$2)',[org,r.batch_id]);await db.query("select gencouv_finish_send_batch($1,$2,'submitted',$3,null)",[org,r.batch_id,JSON.stringify([provider])]);const data=JSON.stringify({email_id:provider,to:['eligible@example.test']});const event=async(id,type,time)=>db.query('select gencouv_apply_delivery_event($1,$2,$3,$4) as result',[id,type,data,time]);assert.equal((await event('synthetic-delivery','email.delivered','2026-11-22T12:00:00Z')).rows[0].result.status,'delivered');assert.equal((await event('synthetic-delivery','email.delivered','2026-11-22T12:00:00Z')).rows[0].result.duplicate,true);assert.equal((await event('synthetic-old','email.sent','2026-11-22T11:00:00Z')).rows[0].result.status,'delivered');await event('synthetic-bounce','email.bounced','2026-11-22T13:00:00Z');assert.equal((await event('synthetic-late','email.delivered','2026-11-22T14:00:00Z')).rows[0].result.status,'bounced');assert.equal((await db.query("select count(*)::integer as count from gencouv_suppression_list where organization_id=$1 and normalized_email='eligible@example.test'",[org])).rows[0].count,1);await db.query('delete from gencouv_suppression_list where organization_id=$1',[org]);});
test('enrollment preparation returns nothing while automation is OFF and never grants consent',async()=>{await db.query("insert into gencouv_qualified_leads(organization_id,normalized_email,email) values($1,'eligible@example.test','eligible@example.test'),($1,'unknown@example.test','unknown@example.test')",[org]);assert.equal((await db.query('select * from gencouv_prepare_daily_enrollments($1)',[org])).rows.length,0);await db.query("update gencouv_campaign_settings set sending_enabled=true,status='active',metadata=metadata||'{\"outbound_worker_gate_verified\":true}'::jsonb where organization_id=$1",[org]);try{const rows=(await db.query('select * from gencouv_prepare_daily_enrollments($1)',[org])).rows;assert.equal(rows.length,1);assert.equal(rows[0].normalized_email,'eligible@example.test');}finally{await db.query("update gencouv_campaign_settings set sending_enabled=false,status='paused',metadata=metadata-'outbound_worker_gate_verified' where organization_id=$1",[org]);}});
test('cross-organization reservation and browser RPC execution are denied',async()=>{await assert.rejects(()=>db.query('select gencouv_reserve_send_batch($1,$2,$3,$4,$5)',[other,'cccccccc-5555-4555-8555-555555555555','hash',JSON.stringify({mode:'proposal',to:'synthetic@example.test'}),'operator@example.test']),/actor required/);assert.equal((await db.query("select has_function_privilege('anon','public.gencouv_reserve_send_batch(uuid,uuid,text,jsonb,text)','execute') as allowed")).rows[0].allowed,false);assert.equal((await db.query("select has_table_privilege('authenticated','public.gencouv_send_batches','select') as allowed")).rows[0].allowed,false);});
test('same campaign recipient remains protected after acceptance and after provider failure event',async()=>{const campaign='ffffffff-1111-4111-8111-111111111111';await db.query("insert into gencouv_bulk_campaigns(id,organization_id,from_email,subject,text_body,consent_confirmed_by) values($1,$2,'info@gencouv.com','Synthetic campaign','Synthetic message','operator@example.test')",[campaign,org]);const r=await reserve('cccccccc-6666-4666-8666-666666666666','campaign-hash',{campaign_id:campaign});await assert.rejects(()=>reserve('cccccccc-7777-4777-8777-777777777777','different-request',{campaign_id:campaign}),/Duplicate campaign recipient/);await db.query('select gencouv_authorize_send_batch($1,$2)',[org,r.batch_id]);const pid='eeeeeeee-2222-4222-8222-222222222222';await db.query("select gencouv_finish_send_batch($1,$2,'submitted',$3,null)",[org,r.batch_id,JSON.stringify([pid])]);await db.query("select gencouv_apply_delivery_event('synthetic-failure','email.failed',$1,now())",[JSON.stringify({email_id:pid})]);await assert.rejects(()=>reserve('cccccccc-8888-4888-8888-888888888888','different-request',{campaign_id:campaign}),/Duplicate campaign recipient/);});
test('unsubscribe suppresses the message recipient and stops further eligibility',async()=>{const row=(await db.query("select id from gencouv_email_messages where organization_id=$1 and bulk_campaign_id is not null limit 1",[org])).rows[0];await db.query('select gencouv_unsubscribe_message($1)',[row.id]);assert.equal((await db.query("select status from gencouv_email_messages where id=$1",[row.id])).rows[0].status,'unsubscribed');await assert.rejects(()=>reserve('cccccccc-9999-4999-8999-999999999999'),/permission or suppression/);});
test('100-recipient batch reserves exactly 100 messages and configured quotas prevent a second batch',async()=>{await db.query("update gencouv_campaign_settings set metadata=metadata||'{\"manual_daily_send_limit\":10000}'::jsonb where organization_id=$1",[org]);const contacts=Array.from({length:100},(_,i)=>({email:`batch${i}@example.test`,full_name:`Synthetic ${i}`}));await db.query('select gencouv_import_contacts($1,$2,$3,$4,null,true,$5,$6,$7)',[org,'dddddddd-2222-4222-8222-222222222222','large-import',JSON.stringify(contacts),'Synthetic batch opt-in authorization','batch.csv','operator@example.test']);const ids=(await db.query("select id from crm_customers where organization_id=$1 and email like 'batch%@example.test' order by email",[org])).rows.map(row=>row.id);assert.equal(ids.length,100);const r=await reserve('cccccccc-aaaa-4aaa-8aaa-aaaaaaaaaaaa','large-batch',{contact_ids:ids});assert.equal(r.messages.length,100);assert.equal((await reserve('cccccccc-aaaa-4aaa-8aaa-aaaaaaaaaaaa','large-batch',{contact_ids:ids})).created,false);await assert.rejects(()=>reserve('cccccccc-bbbb-4bbb-8bbb-bbbbbbbbbbbb','oversize',{contact_ids:[...ids,contact]}),/Invalid recipient selection/);await db.query("update gencouv_campaign_settings set metadata=metadata||'{\"manual_daily_send_limit\":1}'::jsonb where organization_id=$1",[org]);await assert.rejects(()=>reserve('cccccccc-cccc-4ccc-8ccc-cccccccccccc','over-quota',{contact_ids:[ids[0]]}),/Daily sending limit reached/);});
test('verified external Gencouv events remain visible while other tenant sender events are ignored',async()=>{const pid='eeeeeeee-3333-4333-8333-333333333333';const incoming=JSON.stringify({email_id:pid,from:'Gencouv <info@gencouv.com>',to:['external-send@example.test'],subject:'Synthetic external message'});const result=(await db.query("select gencouv_apply_delivery_event('synthetic-external','email.delivered',$1,now()) as result",[incoming])).rows[0].result;assert.equal(result.status,'delivered');assert.equal((await db.query('select organization_id from gencouv_email_messages where provider_email_id=$1',[pid])).rows[0].organization_id,org);const otherPayload=JSON.stringify({email_id:'eeeeeeee-4444-4444-8444-444444444444',from:'Other <other@example.test>',to:['recipient@example.test']});assert.equal((await db.query("select gencouv_apply_delivery_event('synthetic-other-tenant','email.sent',$1,now()) as result",[otherPayload])).rows[0].result.ignored,true);});
test('reply reservation preserves its inbound thread and acceptance records inbox reply state',async()=>{await db.query("update gencouv_campaign_settings set metadata=metadata||'{\"manual_daily_send_limit\":10000}'::jsonb where organization_id=$1",[org]);const inbound=(await db.query("insert into gencouv_email_messages(organization_id,recipient_email,direction,status,subject,lead_id) values($1,'reply@example.test','inbound','replied','Synthetic enquiry','synthetic-lead') returning id",[org])).rows[0].id;const result=await reserve('cccccccc-dddd-4ddd-8ddd-dddddddddddd','reply-hash',{mode:'proposal',to:'reply@example.test',reply_message_id:inbound,reply_headers:{'In-Reply-To':'<synthetic@example.test>',References:'<synthetic@example.test>'}});const message=(await db.query('select reply_to_message_id,lead_id,in_reply_to_header from gencouv_email_messages where id=$1',[result.messages[0].id])).rows[0];assert.equal(message.reply_to_message_id,inbound);assert.equal(message.lead_id,'synthetic-lead');await db.query('select gencouv_authorize_send_batch($1,$2)',[org,result.batch_id]);await db.query("select gencouv_finish_send_batch($1,$2,'submitted',$3,null)",[org,result.batch_id,JSON.stringify(['eeeeeeee-5555-4555-8555-555555555555'])]);assert.ok((await db.query('select replied_from_dashboard_at from gencouv_email_messages where id=$1',[inbound])).rows[0].replied_from_dashboard_at);});
const nativeContact='ffffffff-1111-4111-8111-111111111111';
test('native contact classification preserves consent, stopped state and organization boundaries',async()=>{
 await db.query("insert into crm_customers(id,organization_id,email,metadata) values($1,$2,'native@example.test','{\"marketing_consent\":\"unknown\"}')",[nativeContact,org]);
 const foreign='eeeeeeee-1111-4111-8111-111111111111';
 await db.query("insert into crm_customers(id,organization_id,email,metadata) values($1,$2,'native@example.test','{\"marketing_consent\":\"unknown\"}')",[foreign,other]);
 await db.query("insert into gencouv_qualified_leads(organization_id,normalized_email,email,campaign_status,metadata) values($1,'native@example.test','native@example.test','stopped','{\"original\":true}')",[org]);
 const previous=(await db.query('select metadata from crm_customers where id=$1',[nativeContact])).rows[0].metadata;
 for(const action of ['mark_hot','move_following_up','move_onboarding'])await db.query('select gencouv_update_contact_stage($1,$2,$3,$4)',[org,'NATIVE@example.test',action,'operator@example.test']);
 const crm=(await db.query('select metadata from crm_customers where id=$1',[nativeContact])).rows[0].metadata;
 assert.equal(crm.marketing_consent,previous.marketing_consent);assert.equal(crm.consent_source,previous.consent_source);assert.equal(crm.lead_temperature,'hot');assert.equal(crm.pipeline_stage,'onboarding');
 assert.equal((await db.query('select metadata from crm_customers where id=$1',[foreign])).rows[0].metadata.lead_temperature,undefined);
 assert.equal((await db.query("select campaign_status from gencouv_qualified_leads where normalized_email='native@example.test' and organization_id=$1",[org])).rows[0].campaign_status,'stopped');
 await assert.rejects(()=>db.query('select gencouv_update_contact_stage($1,$2,$3,$4)',[other,'native@example.test','mark_hot','operator@example.test']),/actor required/);
 await assert.rejects(()=>db.query('select gencouv_update_contact_stage($1,$2,$3,$4)',[org,'missing@example.test','mark_hot','operator@example.test']),/not found/);
 assert.equal((await db.query("select count(*)::integer as n from audit_logs where action='gencouv.contact_stage_updated'")).rows[0].n,3);
});
test('native snapshot deduplicates CRM and qualified rows, reports actual OFF and excludes suppressed identities',async()=>{
 const snapshot=async()=> (await db.query('select gencouv_dashboard_snapshot($1) as data',[org])).rows[0].data;
 const before=await snapshot();assert.equal(before.success,true);assert.equal(before.source,'supabase');assert.equal(before.recent_leads.filter(x=>x.email==='native@example.test').length,1);assert.equal(before.lead_boards.hot[0].email,'native@example.test');assert.equal(before.email_controls.sending_enabled,false);
 await assert.rejects(()=>db.query('select gencouv_dashboard_snapshot($1)',[other]),/workspace required/);
 await db.query('select gencouv_update_contact_stage($1,$2,$3,$4)',[org,'native@example.test','do_not_contact','operator@example.test']);
 assert.equal((await snapshot()).recent_leads.some(x=>x.email==='native@example.test'),false);
 assert.equal((await db.query("select count(*)::integer as n from gencouv_suppression_list where organization_id=$1 and normalized_email='native@example.test'",[org])).rows[0].n,1);
});
test('stage update and suppression roll back together if the audit write fails',async()=>{
 await db.exec("create function fail_stage_audit() returns trigger language plpgsql as $$ begin if new.action='gencouv.contact_stage_updated' then raise exception 'synthetic audit failure'; end if; return new; end; $$; create trigger fail_stage_audit before insert on audit_logs for each row execute function fail_stage_audit();");
 try{const before=(await db.query('select metadata from crm_customers where id=$1',[nativeContact])).rows[0].metadata;await assert.rejects(()=>db.query('select gencouv_update_contact_stage($1,$2,$3,$4)',[org,'native@example.test','mark_cold','operator@example.test']),/synthetic audit failure/);assert.deepEqual((await db.query('select metadata from crm_customers where id=$1',[nativeContact])).rows[0].metadata,before);}finally{await db.exec('drop trigger fail_stage_audit on audit_logs;drop function fail_stage_audit();');}
});
test('native functions reject browser role execution',async()=>{
 for(const role of ['anon','authenticated']){await db.exec('set role '+role);try{await assert.rejects(()=>db.query('select gencouv_dashboard_snapshot($1)',[org]),/permission denied/);await assert.rejects(()=>db.query('select gencouv_update_contact_stage($1,$2,$3,$4)',[org,'native@example.test','mark_hot','operator@example.test']),/permission denied/);}finally{await db.exec('reset role');}}
});
test('reviewed re-import fills only missing names and preserves existing names, consent, scope and replay result',async()=>{
 const missing='11111111-2222-4222-8222-222222222222',known='22222222-2222-4222-8222-222222222222',foreign='33333333-2222-4222-8222-222222222222',batchId='44444444-2222-4222-8222-222222222222';
 await db.query("insert into crm_customers(id,organization_id,email,full_name,metadata) values($1,$2,'missing-name@example.test','  ','{\"marketing_consent\":\"unknown\"}'),($3,$2,'known-name@example.test','Keep Existing','{\"marketing_consent\":\"unknown\"}'),($4,$5,'missing-name@example.test',null,'{\"marketing_consent\":\"unknown\"}')",[missing,org,known,foreign,other]);
 const rows=JSON.stringify([{email:'missing-name@example.test',full_name:'Ada Okafor'},{email:'known-name@example.test',full_name:'Replacement Not Allowed'}]);
 const run=async()=> (await db.query('select gencouv_import_contacts($1,$2,$3,$4,null,false,$5,$6,$7) as result',[org,batchId,'name-hash',rows,'','synthetic-names.csv','operator@example.test'])).rows[0].result;
 const result=await run();assert.equal(result.imported,0);assert.equal(result.already_saved,2);assert.equal(result.names_added,1);assert.deepEqual(await run(),result);
 const all=(await db.query('select id,full_name,metadata from crm_customers where id=any($1::uuid[])',[[missing,known,foreign]])).rows;
 assert.equal(all.find(x=>x.id===missing).full_name,'Ada Okafor');assert.equal(all.find(x=>x.id===known).full_name,'Keep Existing');assert.equal(all.find(x=>x.id===foreign).full_name,null);assert.ok(all.every(x=>x.metadata.marketing_consent==='unknown'));
});
test('reserved personalization matches literal provider rendering and treats missing names neutrally',async()=>{
 const named='55555555-2222-4222-8222-222222222222',blank='66666666-2222-4222-8222-222222222222';
 await db.query("insert into crm_customers(id,organization_id,email,full_name,metadata) values($1,$2,'literal-name@example.test',$3,'{\"marketing_consent\":\"granted\",\"consent_source\":\"Synthetic explicit opt-in\",\"consent_recorded_at\":\"2026-11-01\"}'),($4,$2,'blank-name@example.test','   ','{\"marketing_consent\":\"granted\",\"consent_source\":\"Synthetic explicit opt-in\",\"consent_recorded_at\":\"2026-11-01\"}')",[named,org,'Ada $& Okafor',blank]);
 const r=await reserve('77777777-2222-4222-8222-222222222222','literal-name-hash',{contact_ids:[named,blank],text:'Hello [name], welcome [Name].'});
 const messages=(await db.query('select recipient_email,text_body from gencouv_email_messages where send_batch_id=$1',[r.batch_id])).rows;
 assert.equal(messages.find(x=>x.recipient_email==='literal-name@example.test').text_body,'Hello Ada $& Okafor, welcome Ada $& Okafor.');assert.equal(messages.find(x=>x.recipient_email==='blank-name@example.test').text_body,'Hello there, welcome there.');
});

test('Brevo receipt binding isolates providers and older delivery survives an earlier-arriving open', async () => {
  const recipient = (await db.query("select id from crm_customers where organization_id=$1 and email='batch0@example.test'", [org])).rows[0].id;
  await db.query("update gencouv_campaign_settings set metadata=metadata||'{\"brevo_approved_senders\":[\"marketing@brevo.example.test\"]}'::jsonb where organization_id=$1", [org]);
  await assert.rejects(() => reserve('abababab-3333-4333-8333-333333333333', 'unauthorized-sender', {
    provider: 'brevo', brevo_capacity: 300, contact_ids: [recipient],
  }), /Invalid recipient selection/);
  const reservation = await reserve('abababab-1111-4111-8111-111111111111', 'brevo-receipt', {
    provider: 'brevo', from: 'marketing@brevo.example.test', brevo_capacity: 300, contact_ids: [recipient],
  });
  const messageId = reservation.messages[0].id;
  const receipt = '<synthetic-receipt@smtp.brevo.test>';
  await db.query('select gencouv_authorize_send_batch($1,$2)', [org, reservation.batch_id]);
  const bind = async (email) => (await db.query(
    'select gencouv_bind_brevo_receipt($1,$2,$3,$4) as bound',
    [reservation.batch_id, messageId, email, receipt],
  )).rows[0].bound;
  assert.equal(await bind('wrong@example.test'), false);
  assert.equal(await bind('batch0@example.test'), true);
  const event = async (id, type, date) => (await db.query(
    'select gencouv_apply_brevo_event($1,$2,$3,$4,$5) as result',
    [id.repeat(64), type, receipt, 'batch0@example.test', date],
  )).rows[0].result;
  const otherProvider = (await db.query(
    "select gencouv_apply_delivery_event('synthetic-cross-provider','email.delivered',$1,now()) as result",
    [JSON.stringify({ email_id: receipt, from: 'info@gencouv.com', to: ['batch0@example.test'], tags: { gencouv_message_id: messageId } })],
  )).rows[0].result;
  assert.equal(otherProvider.ignored, true);
  assert.equal((await event('a', 'opened', '2026-11-01T12:05:00Z')).status, 'submitted');
  assert.equal((await event('b', 'delivered', '2026-11-01T12:00:00Z')).status, 'delivered');
  assert.equal((await event('b', 'delivered', '2026-11-01T12:00:00Z')).duplicate, true);
  assert.equal((await event('c', 'complained', '2026-11-01T12:10:00Z')).status, 'complained');
  await assert.rejects(() => reserve('abababab-2222-4222-8222-222222222222', 'resend-after-complaint', {
    contact_ids: [recipient],
  }), /permission or suppression/);
});

test('Brevo shares the credit ceiling across two domains and holds a campaign recipient across providers', async () => {
  const [first, second] = (await db.query(
    "select id from crm_customers where organization_id=$1 and email in ('batch1@example.test','batch2@example.test') order by email", [org],
  )).rows.map(row => row.id);
  await db.query("update gencouv_campaign_settings set metadata=metadata||$2::jsonb where organization_id=$1", [
    org, JSON.stringify({ brevo_approved_senders: ['news@first.example.test', 'news@second.example.test'] }),
  ]);
  const campaignId = (await db.query(
    "insert into gencouv_bulk_campaigns(organization_id,from_email,subject,text_body,consent_confirmed_by) values($1,'info@gencouv.com','Synthetic campaign','Synthetic message','operator@example.test') returning id",
    [org],
  )).rows[0].id;
  const common = { provider: 'brevo', brevo_capacity: 2, campaign_id: campaignId };
  await assert.rejects(() => reserve('abababab-4444-4444-8444-444444444444', 'restricted-inbox', {
    ...common, from: 'news@first.example.test', contact_ids: [first], brevo_test_recipients: ['authorized@example.test'],
  }), /Invalid recipient selection/);
  const firstBatch = await reserve('abababab-5555-4555-8555-555555555555', 'first-domain', {
    ...common, from: 'news@first.example.test', contact_ids: [first],
  });
  await db.query('select gencouv_authorize_send_batch($1,$2)', [org, firstBatch.batch_id]);
  await db.query("select gencouv_finish_send_batch($1,$2,'unknown','[]','Synthetic timeout')", [org, firstBatch.batch_id]);
  await assert.rejects(() => reserve('abababab-6666-4666-8666-666666666666', 'second-domain', {
    ...common, from: 'news@second.example.test', contact_ids: [second],
  }), /Daily sending limit reached/);
  await assert.rejects(() => reserve('abababab-7777-4777-8777-777777777777', 'cross-provider', {
    campaign_id: campaignId, contact_ids: [first],
  }), /Duplicate campaign recipient/);
});

test('re-uploaded contacts form an exact dated list without duplicating CRM rows or changing first upload dates',async()=>{
 const firstId='fafafafa-1111-4111-8111-111111111111',secondId='fafafafa-2222-4222-8222-222222222222';
 const invoke=(key,hash,contacts)=>db.query('select gencouv_import_contacts($1,$2,$3,$4,null,true,$5,$6,$7) as result',[org,key,hash,JSON.stringify(contacts),'Synthetic existing permission source','dated-upload.csv','operator@example.test']);
 const rows=[{email:'upload-one@example.test',full_name:'Saved One'},{email:'upload-two@example.test',full_name:'Saved Two'},{email:'upload-outside@example.test',full_name:'Outside'}];
 const first=(await invoke(firstId,'first-upload',rows)).rows[0].result;
 const before=(await db.query("select id,email,full_name,created_at,metadata from crm_customers where email like 'upload-%@example.test' order by email")).rows;
 const repeat=(await invoke(secondId,'repeat-upload',[{email:'UPLOAD-TWO@example.test',full_name:'Do not replace'},{email:'upload-one@example.test',full_name:'Do not replace'}])).rows[0].result;
 assert.equal(repeat.imported,0);assert.equal(repeat.already_saved,2);assert.equal(repeat.total,2);assert.equal(repeat.filename,'dated-upload.csv');assert.ok(repeat.uploaded_at);assert.equal(first.total,3);
 const after=(await db.query("select id,email,full_name,created_at,metadata from crm_customers where email like 'upload-%@example.test' order by email")).rows;assert.deepEqual(after,before);
 const run=(await db.query('select records_read,records_written,metadata,started_at from gencouv_sync_runs where id=$1',[secondId])).rows[0];
 assert.equal(run.records_read,2);assert.equal(run.records_written,0);assert.equal(run.metadata.contact_ids.length,2);
 assert.deepEqual([...run.metadata.contact_ids].sort(),before.filter(c=>c.email!=='upload-outside@example.test').map(c=>c.id).sort());
 assert.equal(new Date(run.started_at).toISOString(),new Date(repeat.uploaded_at).toISOString());
 assert.deepEqual((await invoke(secondId,'repeat-upload',rows.slice(0,2))).rows[0].result,repeat);
 await assert.rejects(()=>invoke(secondId,'changed-request',rows),/already used/);
 assert.equal((await db.query('select count(*)::int n from gencouv_sync_runs where id=$1',[secondId])).rows[0].n,1);
});
test('saved upload membership preserves unknown consent and shared suppression on existing contacts',async()=>{
 await db.query("insert into crm_customers(organization_id,email,metadata) values($1,'upload-unknown@example.test','{\"marketing_consent\":\"unknown\"}'),($1,'upload-denied@example.test','{\"marketing_consent\":\"denied\"}')",[org]);
 await db.query("insert into gencouv_suppression_list(organization_id,normalized_email,reason) values($1,'upload-denied@example.test','unsubscribed')",[org]);
 const key='fafafafa-3333-4333-8333-333333333333';await db.query('select gencouv_import_contacts($1,$2,$3,$4,null,true,$5,$6,$7)',[org,key,'protected-upload',JSON.stringify([{email:'upload-unknown@example.test'},{email:'upload-denied@example.test'}]),'Synthetic reviewed new contact permission','existing.csv','operator@example.test']);
 const contacts=(await db.query("select id,email,metadata from crm_customers where email in ('upload-unknown@example.test','upload-denied@example.test') order by email")).rows;
 assert.equal(contacts[0].metadata.marketing_consent,'denied');assert.equal(contacts[1].metadata.marketing_consent,'unknown');
 assert.equal((await db.query("select count(*)::int n from gencouv_suppression_list where normalized_email='upload-denied@example.test'")).rows[0].n,1);
 await assert.rejects(()=>reserve('fafafafa-4444-4444-8444-444444444444','unknown-stays-blocked',{contact_ids:[contacts[1].id]}),/permission or suppression/);
});
test('upload membership handles 500 recipients, rejects other tenants and remains service-only',async()=>{
 const key='fafafafa-5555-4555-8555-555555555555';const contacts=Array.from({length:500},(_,i)=>({email:`upload-500-${i}@example.test`,full_name:`Synthetic ${i}`}));
 const args=[org,key,'full-upload',JSON.stringify(contacts),null,false,'','synthetic-500.csv','operator@example.test'];
 const result=(await db.query('select gencouv_import_contacts($1,$2,$3,$4,$5,$6,$7,$8,$9) as result',args)).rows[0].result;assert.equal(result.imported,500);assert.equal(result.total,500);
 const ids=(await db.query('select metadata->\'contact_ids\' ids from gencouv_sync_runs where id=$1',[key])).rows[0].ids;assert.equal(new Set(ids).size,500);
 await assert.rejects(()=>db.query('select gencouv_import_contacts($1,$2,$3,$4,$5,$6,$7,$8,$9)',[other,'fafafafa-6666-4666-8666-666666666666',...args.slice(2)]),/Invalid import/);
 const acl=(await db.query("select has_function_privilege('anon','gencouv_import_contacts(uuid,uuid,text,jsonb,uuid,boolean,text,text,text)','execute') anon,has_function_privilege('authenticated','gencouv_import_contacts(uuid,uuid,text,jsonb,uuid,boolean,text,text,text)','execute') authenticated,has_function_privilege('service_role','gencouv_import_contacts(uuid,uuid,text,jsonb,uuid,boolean,text,text,text)','execute') service,prosecdef from pg_proc where oid='gencouv_import_contacts(uuid,uuid,text,jsonb,uuid,boolean,text,text,text)'::regprocedure")).rows[0];assert.equal(acl.anon,false);assert.equal(acl.authenticated,false);assert.equal(acl.service,true);assert.equal(acl.prosecdef,false);
});
test('an invalid row rolls back upload history and all newly inserted contacts',async()=>{
 const key='fafafafa-7777-4777-8777-777777777777';await assert.rejects(()=>db.query('select gencouv_import_contacts($1,$2,$3,$4,null,false,$5,$6,$7)',[org,key,'rollback-upload',JSON.stringify([{email:'upload-rollback@example.test'},{email:'invalid'}]),'','rollback.csv','operator@example.test']),/Invalid email/);
 assert.equal((await db.query('select count(*)::int n from gencouv_sync_runs where id=$1',[key])).rows[0].n,0);assert.equal((await db.query("select count(*)::int n from crm_customers where email='upload-rollback@example.test'")).rows[0].n,0);
});
