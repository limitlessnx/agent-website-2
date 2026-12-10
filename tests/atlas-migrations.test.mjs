import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

test('all Atlas migrations apply in order and keep tables private',async()=>{
 const db=new PGlite();
 try {
  await db.exec('create role anon; create role authenticated; create role service_role;');
  const dir=new URL('../supabase/migrations/',import.meta.url);
  for(const file of readdirSync(dir).filter(name=>name.includes('gencouv_atlas_')&&name.endsWith('.sql')).sort()) await db.exec(readFileSync(new URL(file,dir),'utf8'));
  const tables=(await db.query("select c.relname,c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relname like 'gencouv_atlas_%'")).rows;
  assert.ok(tables.length>=9);assert.ok(tables.every(row=>row.relrowsecurity));
  const privileges=(await db.query("select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relname like 'gencouv_atlas_%' and (has_table_privilege('anon',c.oid,'SELECT') or has_table_privilege('authenticated',c.oid,'SELECT'))")).rows;
  assert.equal(privileges.length,0);
 } finally {await db.close();}
});
