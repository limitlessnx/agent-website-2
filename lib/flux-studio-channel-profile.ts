export const PRIMARY_HANDLE = "@limitlessmindhaven";
export const MAX_WEEKLY_VIDEOS = 7;
export type ChannelProfile = {
  name:string; handle:string; creative_brief:string; weekly_target:number;
  target_duration_minutes:number; monthly_budget_cents:number|null;
};
function textField(value:unknown,min:number,max:number){
  if(typeof value!=="string")throw Error("Invalid text field");
  const text=value.trim();
  if(text.length<min||text.length>max||/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text))throw Error("Invalid text field");
  return text;
}
function integer(value:unknown,min:number,max:number){
  if(typeof value!=="number"||!Number.isSafeInteger(value)||value<min||value>max)throw Error("Invalid number");
  return value;
}
export function parseChannelProfile(input:Record<string,unknown>,primaryHandle=PRIMARY_HANDLE):ChannelProfile{
  const handle=textField(input.handle,4,31).toLowerCase();
  if(!/^@[a-z0-9._-]{3,30}$/.test(handle)||handle===PRIMARY_HANDLE||handle===primaryHandle.toLowerCase())throw Error("Invalid or reserved channel handle");
  return {
    name:textField(input.name,1,120),handle,creative_brief:textField(input.creative_brief,10,2000),
    weekly_target:integer(input.weekly_target,1,MAX_WEEKLY_VIDEOS),
    target_duration_minutes:integer(input.target_duration_minutes,1,720),
    monthly_budget_cents:input.monthly_budget_cents==null?null:integer(input.monthly_budget_cents,0,10000000)
  };
}
export function plannedCapacity(profiles:Pick<ChannelProfile,"weekly_target"|"target_duration_minutes"|"monthly_budget_cents">[]){
  const weeklyVideos=profiles.reduce((sum,p)=>sum+p.weekly_target,0);
  const weeklyMinutes=profiles.reduce((sum,p)=>sum+p.weekly_target*p.target_duration_minutes,0);
  const declaredMonthlyBudgetCents=profiles.reduce((sum,p)=>sum+(p.monthly_budget_cents??0),0);
  return {weeklyVideos,weeklyMinutes,monthlyVideoAverage:weeklyVideos*52/12,declaredMonthlyBudgetCents,unbudgetedChannels:profiles.filter(p=>p.monthly_budget_cents===null).length};
}
