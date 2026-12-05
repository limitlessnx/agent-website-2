import { idempotencyKeys,schedules,task,tasks } from "@trigger.dev/sdk/v3";

// Vercel owns YouTube and Supabase secrets. Trigger knows only its service auth.
const route = "https://fluxknight.space/api/cron/flux-studio-automatic-upload";
const continuationId = "flux-studio-automatic-upload-continuation";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
type Continuation = {jobId:string; priorOffset:number; hops:number};

async function dispatch(previous?: Continuation,dailyRelease=false,preflight=false) {
  if (process.env.FLUX_STUDIO_AUTOMATIC_WORKER_ENABLED !== "true") return {state:"disabled"};
  if (previous && (!uuid.test(previous.jobId) || !Number.isSafeInteger(previous.hops) || previous.hops<1 || previous.hops>24 ||
      !Number.isSafeInteger(previous.priorOffset) || previous.priorOffset<0)) throw Error("Invalid Flux Studio continuation");
  const secret=process.env.FLUX_STUDIO_AUTOMATIC_WORKER_SECRET?.trim();
  if (!secret || secret.length<32) throw Error("Flux Studio worker secret is unavailable");
  const headers: Record<string,string>={Authorization:`Bearer ${secret}`};
  if (preflight) headers["x-flux-studio-mode"]="preflight";
  else if (dailyRelease) headers["x-flux-studio-mode"]="daily-release";
  if (previous) headers["x-flux-studio-job"]=previous.jobId;
  const response=await fetch(route,{method:"POST",headers,redirect:"error",signal:AbortSignal.timeout(275_000)});
  if (!response.ok) throw Error(`Flux Studio automatic worker HTTP ${response.status}`);
  const result=await response.json();
  if (preflight) {
    if (result?.state!=="preflight_ok") throw Error("Flux Studio preflight not confirmed");
    return result;
  }
  if (result?.state==="held") throw Error("Flux Studio job held; inspect queue and YouTube Studio");
  if (result?.state==="in_progress") {
    const hops=(previous?.hops??0)+1;
    if (hops>24 || !uuid.test(result.jobId) || (previous && result.jobId!==previous.jobId) ||
        !Number.isSafeInteger(result.next) || result.next<=(previous?.priorOffset??0)) {
      throw Error("Flux Studio continuation did not advance; inspect the existing upload session");
    }
    const key=await idempotencyKeys.create(result.jobId+":"+result.next,{scope:"global"});
    await tasks.trigger(continuationId,{jobId:result.jobId,priorOffset:result.next,hops},{
      delay:"15s",ttl:"15m",idempotencyKey:key,
    });
  }
  return result;
}

// Manually triggered. This task has no upload or scheduling side effects.
export const fluxStudioPublishingPreflight = task({
  id:"flux-studio-publishing-preflight",maxDuration:60,retry:{maxAttempts:1},
  run:async()=>dispatch(undefined,false,true),
});

export const fluxStudioAutomaticUpload = task({
  id:"flux-studio-automatic-upload",
  // Dispatch this task from the verified plan. There is no separate schedule.
  maxDuration:300,retry:{maxAttempts:1},run:async()=>dispatch(),
});

export const fluxStudioAutomaticUploadContinuation = task({
  id:continuationId,
  maxDuration:300,retry:{maxAttempts:1},
  run:async(payload:Continuation)=>dispatch(payload),
});


export const fluxStudioDailyRelease = schedules.task({
  id:"flux-studio-daily-release",
  // Tuesday, Thursday, Saturday and Sunday in Lagos; the exact stored publish_at stays authoritative.
  cron:{pattern:"0 6 * * 0,2,4,6",timezone:"Africa/Lagos",environments:["PRODUCTION"]},
  maxDuration:300,retry:{maxAttempts:1},
  run:async()=>process.env.FLUX_STUDIO_DAILY_RELEASE_ENABLED === "true"
    ? dispatch(undefined,true) : {state:"disabled"},
});
