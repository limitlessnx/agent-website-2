const fs=require("node:fs"),test=require("node:test"),assert=require("node:assert/strict");
const source=fs.readFileSync("supabase/migrations/20261204033000_flux_studio_youtube_delivery.sql","utf8");
test("queue migration remains service-only and claims only verified media for the planned exact slot",()=>{
  assert.match(source,/enable row level security/);
  assert.match(source,/revoke all on function .* from public,anon,authenticated,service_role/);
  assert.match(source,/j\.rights_verified and j\.technical_pass and j\.media_duration_seconds=p\.duration_seconds/);
  assert.match(source,/p\.release_date between j\.plan_week and j\.plan_week\+6/);
  assert.match(source,/j\.id=p_job_id and j\.state='uploading'/);
  assert.match(source,/a\.week_start=j\.plan_week and a\.active/);
  assert.match(source,/limit 1 for update of j skip locked/i);
  assert.match(source,/as restrictive for all to anon,authenticated/);
  assert.match(source,/unique\(organization_id,sha256\)/);
  assert.match(source,/'flux-studio-video-queue','flux-studio-video-queue',false/);
});
