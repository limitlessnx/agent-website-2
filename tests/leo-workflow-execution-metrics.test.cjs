const test=require("node:test");
const assert=require("node:assert/strict");
const load=require("./helpers/load-typescript.cjs");
const {getLeoWorkflowExecutionCounts}=load("lib/leo-workflow-metrics.ts");
const A="10000000-0000-4000-8000-000000000001",B="10000000-0000-4000-8000-000000000002";
const now=new Date("2026-12-09T14:00:00Z");
const iso="2026-12-09T13:00:00Z";

function fake(rows,{failStatus}={}){
 const calls=[];
 return {calls,from(table){
   const criteria={table};const builder={
     select(fields,options){criteria.fields=fields;criteria.options=options;return builder;},
     eq(key,value){criteria.environment=value;assert.equal(key,"workflow_registry.environment");return builder;},
     gte(key,value){assert.equal(key,"created_at");criteria.start=value;return builder;},
     lte(key,value){assert.equal(key,"created_at");criteria.end=value;return builder;},
     in(key,values){assert.equal(key,"status");criteria.statuses=values;return builder;},
     or(filter){criteria.filter=filter;return builder;},
     then(resolve,reject){
       calls.push(criteria);
       const id=criteria.filter?.match(/organization_uuid\.eq\.([\da-f-]+)/i)?.[1];
       const count=rows.filter(row=>criteria.statuses.includes(row.status)&&row.environment===criteria.environment
           &&Date.parse(row.createdAt)>=Date.parse(criteria.start)&&Date.parse(row.createdAt)<=Date.parse(criteria.end)
           &&(!id||(row.canonicalId?row.canonicalId===id:row.legacyId===id))).length;
       return Promise.resolve(criteria.statuses.includes(failStatus)?{count:null,error:{code:"test"}}:{count,error:null}).then(resolve,reject);
     },
   };
   return builder;
 }};
}
function row(status,rest={}){return {status,environment:"production",createdAt:iso,canonicalId:A,legacyId:null,...rest};}

test("exact tenant-scoped terminal run counts by creation time, without fetching payloads or imposing a sample limit",async()=>{
 const db=fake([
   ...Array.from({length:710},()=>row("succeeded")),row("failed"),row("timed_out"),
   row("succeeded",{canonicalId:null,legacyId:A}), row("failed",{canonicalId:B,legacyId:A}),
   row("failed",{createdAt:"2026-12-08T13:59:59Z"}),row("failed",{createdAt:"2026-12-09T14:00:01Z"}),
   row("failed",{environment:"staging"}),row("queued"),row("running"),row("cancelled"),
 ]);
 const u=await getLeoWorkflowExecutionCounts(db,now,A);
 assert.equal(JSON.stringify(u),JSON.stringify({succeeded:711,failed:2,terminal:713}));
 assert.equal(db.calls.length,2);
 for(const c of db.calls){
   assert.equal(c.table,"workflow_runs");
   assert.equal(JSON.stringify(c.options),JSON.stringify({count:"exact",head:true}));
   assert.equal(c.filter,`organization_uuid.eq.${A},and(organization_uuid.is.null,organization_id.eq.${A})`);
   assert.equal(c.start,"2026-12-08T14:00:00.000Z");
   assert.equal(c.end,now.toISOString());
 }
});

test("unreadable counts are different from a measured empty window; invalid scope never queries",async()=>{
 assert.equal(await getLeoWorkflowExecutionCounts(fake([row("succeeded")],{failStatus:"failed"}),now,A),null);
 const empty=fake([]);
 assert.equal(await getLeoWorkflowExecutionCounts(empty,now,"unverified scope"),null);
 assert.equal(empty.calls.length,0);
 assert.equal(JSON.stringify(await getLeoWorkflowExecutionCounts(empty,now)),JSON.stringify({succeeded:0,failed:0,terminal:0}));
 assert.ok(empty.calls.every(c=>!c.filter));
});

async function kpi(executions24h){
 const {buildLeoWorkspaceKpis}=load("lib/leo-business-kpis.ts",{"@/lib/leo-business-state":{
   buildLeoUnifiedBusinessState:async()=>({scope:{type:"workspace",organizationId:A,workspace:"Synthetic"},
     summary:{workflows:{total:1,recentFailedRuns:15,executions24h},integrations:{total:0,unhealthy:0},signals:{critical:0,high:0}}})
 }});
 return (await buildLeoWorkspaceKpis({identity:{scope:"super_admin"}})).kpis.find(k=>k.key==="workflow_failure_rate_24h");
}
test("Leo divides by recorded completed runs, rather than registry size or a legacy count",async()=>{
 const result=await kpi({terminal:100,failed:15,succeeded:85});
 assert.equal(result.value,15);
 assert.equal(result.organizationId,A);
 assert.match(result.evidence,/15 failed\/timed-out of 100/);
 assert.equal((await kpi({terminal:3,failed:0,succeeded:3})).value,0);
});
test("Leo does not show zero for missing measurements or no terminal executions",async()=>{
 for(const sample of [null,{terminal:0,failed:0,succeeded:0}]){
   const result=await kpi(sample);
   assert.equal(result.value,null);
   assert.equal(result.status,"insufficient_data");
 }
});
