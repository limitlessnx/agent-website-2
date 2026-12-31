import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

function triggerFiles(){
  return readdirSync("src/trigger").filter((name)=>name.endsWith(".ts")||name.endsWith(".tsx")).map((name)=>path.join("src/trigger",name));
}

test("only explicitly approved operational tasks are scheduled",()=>{
  const files=triggerFiles();
  const scheduled=[];
  for(const file of files){
    const source=readFileSync(file,"utf8");
    if(source.includes("schedules.task(")) scheduled.push(file);
  }
  assert.deepEqual(scheduled.sort(),["src/trigger/flux-studio-automatic-upload.ts","src/trigger/gencouv-brevo-reconcile.ts","src/trigger/gencouv-atlas-delivery.ts","src/trigger/gencouv-support-bot-followups.ts","src/trigger/social-daily-publishing.ts","src/trigger/social-review-week.ts","src/trigger/limitless-installment-reminders.ts","src/trigger/tenant-reminder-sweep.ts","src/trigger/tenant-reminder-execution-drain.ts","src/trigger/tenant-appointment-reminder-drain.ts"].sort());
});

test("Atlas delivery schedule is production-only and disabled without its flag and secret",()=>{
 const task=readFileSync("src/trigger/gencouv-atlas-delivery.ts","utf8");
 assert.match(task,/environments:\["PRODUCTION"\]/);
 assert.match(task,/GENCOUV_ATLAS_WORKER_SECRET/);
 assert.match(task,/process\.env\.GENCOUV_ATLAS_ENABLED!=="true"/);
 assert.match(task,/https:\/\/fluxknight\.space\/api\/cron\/gencouv-atlas-delivery/);
});

test("support-bot onboarding reminders run only in production and use the separate worker route",()=>{
 const task=readFileSync("src/trigger/gencouv-support-bot-followups.ts","utf8");
 assert.match(task,/environments: \["PRODUCTION"\]/);
 assert.match(task,/GENCOUV_ATLAS_WORKER_SECRET/);
 assert.match(task,/https:\/\/fluxknight\.space\/api\/cron\/gencouv-support-bot-followups/);
 assert.match(task,/pattern: "\*\/5 \* \* \* \*"/);
});

test("Gencouv Brevo schedules receipt recovery only in production", () => {
  const task = readFileSync("src/trigger/gencouv-brevo-reconcile.ts", "utf8");
  assert.match(task, /environments: \["PRODUCTION"\]/);
  assert.match(task, /GENCOUV_BREVO_RECONCILE_SECRET/);
  assert.match(task, /https:\/\/fluxknight\.space\/api\/cron\/gencouv-brevo-reconcile/);
  assert.doesNotMatch(task, /smtp\/email|bulk-send|campaign-enroll/);
});

test("core operational jobs remain callable on demand while automatic schedules are paused",()=>{
  const trigger=readFileSync("src/trigger/system-orchestrator.ts","utf8");
  for(const id of [
    "system-event-drain",
    "appointment-reminder-drain",
    "orchestration-recovery-sweep",
    "handoff-followup-drain",
    "platform-hourly-maintenance-sweep",
  ]){
    assert.match(trigger,new RegExp('id: "'+id+'"'));
  }
  assert.match(trigger,/processSystemEvent/);
  assert.match(trigger,/processDueAppointmentReminders/);
  assert.match(trigger,/recoverFailedSystemEvents/);
  assert.match(trigger,/processDueHandoffFollowups/);
  assert.match(trigger,/scanAnalyticsAnomalies/);
  assert.match(trigger,/syncDueFluxSubscriptionWallets/);
});

test("Flux Social keeps direct tasks but no automatic generation analytics planning or publishing crons",()=>{
  const generation=readFileSync("src/trigger/social-generation-worker.tsx","utf8");
  const analytics=readFileSync("src/trigger/social-meta-analytics.ts","utf8");
  const weekly=readFileSync("src/trigger/social-weekly-cycle.ts","utf8");
  const publisher=readFileSync("src/trigger/social-publisher.ts","utf8");
  assert.match(generation,/id: "flux-social-generation-worker"/);
  assert.match(analytics,/id: "flux-social-meta-analytics"/);
  assert.match(weekly,/id: "flux-social-weekly-cycle"/);
  assert.match(publisher,/id: "flux-social-publish-post"/);
  assert.doesNotMatch(generation,/flux-social-generation-sweeper/);
  assert.doesNotMatch(analytics,/flux-social-meta-analytics-schedule/);
  assert.doesNotMatch(weekly,/flux-social-weekly-planner/);
  assert.doesNotMatch(publisher,/flux-social-scheduler/);
});


test("Flux Studio daily delivery is production-only and deliberately disabled by default",()=>{
  const studio=readFileSync("src/trigger/flux-studio-automatic-upload.ts","utf8");
  assert.match(studio,/id:"flux-studio-daily-release"/);
  assert.match(studio,/environments:\["PRODUCTION"\]/);
  assert.match(studio,/process\.env\.FLUX_STUDIO_DAILY_RELEASE_ENABLED === "true"/);
  assert.match(studio,/dispatch\(undefined,true\)/);
});
