import { schedules } from "@trigger.dev/sdk";
export const gencouvAtlasDelivery=schedules.task({
 id:"gencouv-atlas-delivery",cron:{pattern:"*/5 * * * *",environments:["PRODUCTION"]},maxDuration:75,
 run:async()=>{
  const secret=process.env.GENCOUV_ATLAS_WORKER_SECRET;
  if(!secret||process.env.GENCOUV_ATLAS_ENABLED!=="true"||process.env.GENCOUV_ATLAS_MODE!=="live") return {configured:false};
  const response=await fetch("https://fluxknight.space/api/cron/gencouv-atlas-delivery",{headers:{Authorization:"Bearer "+secret},redirect:"error",signal:AbortSignal.timeout(65000)});
  if(!response.ok) throw new Error("Atlas delivery worker failed: "+response.status);
  return {configured:true};
 }
});
