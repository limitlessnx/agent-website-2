import test from 'node:test';
import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
const run=promisify(execFile),database=process.env.GENCOUV_IMPORT_TEST_DATABASE_URL;
if(database){const url=new URL(database);if(!['localhost','127.0.0.1','[::1]'].includes(url.hostname)||url.pathname!=='/gencouv_import_test')throw Error('Imports require the disposable localhost gencouv_import_test database');}
const sql=async query=>(await run(process.env.PSQL_BIN||'psql',[database,'-X','-qAt','-v','ON_ERROR_STOP=1','-c',query],{timeout:30000,maxBuffer:2*1024*1024})).stdout.trim();
const lit=value=>`'${String(value).replaceAll("'","''")}'`;
const org='05737e03-f8f0-4202-8e9b-0a8982a1091c';
const upload=(id,hash,rows)=>sql(`select public.gencouv_import_contacts('${org}','${id}',${lit(hash)},${lit(JSON.stringify(rows))}::jsonb,null,true,'Synthetic explicit opt-in','concurrent.csv','operator@example.test')`);
let setup;
async function initialize(){
 await sql(readFileSync('tests/fixtures/gencouv-marketing.sql','utf8').replace(/^create role .+;$/gm,''));
 for(const file of ['supabase/migrations/20261122181636_gencouv_email_marketing_reliability.sql','supabase/migrations/20261123075453_gencouv_native_dashboard_controls.sql','supabase/migrations/20261124150809_gencouv_contact_name_personalization.sql','supabase/migrations/20261129090733_gencouv_import_membership.sql'])await sql(readFileSync(file,'utf8'));
 await sql(`insert into organizations(id) values('${org}');create function public.delay_import_test() returns trigger language plpgsql as $$begin perform pg_sleep(0.1);return new;end;$$;create trigger import_test_delay before insert on crm_customers for each row execute function public.delay_import_test();`);
}
test.before(async()=>{if(database)setup=initialize();await setup;});
test('independent PostgreSQL sessions replay one upload without duplicate runs or contacts',{skip:!database},async()=>{
 const id=randomUUID(),rows=[{email:'same@example.test',full_name:'Original'},{email:'same2@example.test',full_name:'Second'}];
 const responses=await Promise.all(Array.from({length:6},()=>upload(id,'same-hash',rows)));
 const parsed=responses.map(JSON.parse);for(const result of parsed)assert.deepEqual(result,parsed[0]);
 assert.equal(await sql('select count(*) from crm_customers'),'2');assert.equal(await sql('select count(*) from gencouv_sync_runs'),'1');
 assert.equal(await sql(`select jsonb_array_length(metadata->'contact_ids') from gencouv_sync_runs where id='${id}'`),'2');
 await assert.rejects(()=>upload(id,'different-hash',rows),/already used/);
});
test('overlapping different uploads retain exact membership and original CRM attribution',{skip:!database},async()=>{
 const original=await sql("select json_agg(json_build_object('id',id,'created_at',created_at,'name',full_name,'metadata',metadata) order by id) from crm_customers");
 const ids=Array.from({length:6},()=>randomUUID());
 await Promise.all(ids.map((id,i)=>upload(id,'different-'+i,[{email:'same@example.test',full_name:'Do not overwrite'},{email:`unique${i}@example.test`,full_name:'Unique '+i}])));
 assert.equal(await sql('select count(*) from crm_customers'),'8');assert.equal(await sql('select count(*) from gencouv_sync_runs'),'7');
 const existing=await sql("select json_agg(json_build_object('id',id,'created_at',created_at,'name',full_name,'metadata',metadata) order by id) from crm_customers where email in ('same@example.test','same2@example.test')");assert.equal(existing,original);
 assert.equal(await sql(`select count(*) from gencouv_sync_runs where id in (${ids.map(lit).join(',')}) and jsonb_array_length(metadata->'contact_ids')=2 and (metadata->'contact_ids') ? (select id::text from crm_customers where email='same@example.test')`),'6');
});
test('invalid uploads roll back atomically and browser roles cannot execute the import function',{skip:!database},async()=>{
 const id=randomUUID();await assert.rejects(()=>upload(id,'bad',[{email:'rollback@example.test'},{email:'invalid'}]),/Invalid email/);
 assert.equal(await sql(`select count(*) from gencouv_sync_runs where id='${id}'`),'0');assert.equal(await sql("select count(*) from crm_customers where email='rollback@example.test'"),'0');
 const signature="public.gencouv_import_contacts(uuid,uuid,text,jsonb,uuid,boolean,text,text,text)";
 for(const role of ['anon','authenticated'])assert.equal(await sql(`select has_function_privilege('${role}',${lit(signature)},'execute')`),'f');
 assert.equal(await sql(`select has_function_privilege('service_role',${lit(signature)},'execute')`),'t');
 assert.equal(await sql(`select prosecdef from pg_proc where oid=${lit(signature)}::regprocedure`),'f');
});
