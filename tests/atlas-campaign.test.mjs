import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

test('campaign funnel uses observed events and preserves missing spend as unknown',async()=>{
 const db=new PGlite();
 try {
  await db.exec('create role anon; create role authenticated; create role service_role;');
  for(const file of ['20261210181057_gencouv_atlas_acquisition.sql','20261210190000_gencouv_atlas_delivery.sql','20261210200000_gencouv_atlas_consent_order.sql','20261210204432_gencouv_atlas_membership.sql','20261210204710_gencouv_atlas_campaign_analytics.sql','20261210213302_gencouv_atlas_membership_event_time.sql']) await db.exec(readFileSync(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
  await db.exec("select public.gencouv_atlas_enqueue(42,'Test','tiktok_a',1,true,'nexus','onboarding_started','{}'::jsonb)");
  await db.exec("select public.gencouv_atlas_enqueue(42,'Test',null,2,null,null,'funded_reported','{}'::jsonb)");
  await db.exec('select public.gencouv_atlas_record_membership(42,3,true,true,now())');
  let row=(await db.query('select * from public.gencouv_atlas_campaign_metrics()')).rows[0];
  assert.equal(Number(row.starts),1);assert.equal(Number(row.opted_in),1);assert.equal(Number(row.confirmed_joins),1);
  assert.equal(Number(row.onboarding_requested),1);assert.equal(Number(row.funding_reported),1);assert.equal(row.amount_usd,null);
  await db.exec("insert into public.gencouv_atlas_campaign_spend(source,amount_usd) values('tiktok_a',25.50)");
  row=(await db.query('select * from public.gencouv_atlas_campaign_metrics()')).rows[0];assert.equal(Number(row.amount_usd),25.5);
  assert.equal((await db.query("select has_table_privilege('authenticated','public.gencouv_atlas_campaign_spend','UPDATE') as ok")).rows[0].ok,false);
 } finally {await db.close();}
});
