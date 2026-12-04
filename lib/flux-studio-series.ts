export const SERIES = {
  "three-am": { label:"3AM", intent:"late-night reading, study and focused work", phrase:"Late-Night Focus Music", tags:["late night study music","study beats","music for reading"], accent:"#f4ae83", layout:"A warm focal point against a dark scene; use a short place or time cue.", references:[{id:"w1pkHFzB2gg",title:"Daily Lofi · late-night study",minutes:359},{id:"W93Uf-TylMw",title:"Soothing Study Radio · study session format",minutes:41}] },
  "locked-in": { label:"LOCKED IN", intent:"concentrated work and distraction-free focus", phrase:"Deep Work Focus Music", tags:["deep work music","focus music","concentration music"], accent:"#a9dce8", layout:"One clean focal point, high readability, and a direct focus cue.", references:[{id:"40_llEzTTjY",title:"taami study. · focused work session",minutes:183},{id:"i0K7ugLjVu0",title:"on a mission! · ambient flow session",minutes:90},{id:"AMIuDaakVtE",title:"Calm Work Studio · ambient work session",minutes:129}] },
  "ceo-mode": { label:"CEO MODE", intent:"strategy, planning and quiet work", phrase:"Focus Music for Strategy & Planning", tags:["planning music","focus music","work background music"], accent:"#edc999", layout:"Use a calm editorial composition: a quiet desk or lounge, one warm highlight, and restrained text.", references:[{id:"AMIuDaakVtE",title:"Calm Work Studio · focused productivity format",minutes:129}] },
  "flow-state": { label:"FLOW STATE", intent:"creative work, writing and sustained concentration", phrase:"Ambient Flow State Music", tags:["flow state music","music for writing","ambient focus music"], accent:"#a2e0c5", layout:"A spacious scene with one focal point and a clear creative-work cue.", references:[{id:"i0K7ugLjVu0",title:"on a mission! · ambient flow session",minutes:90},{id:"40_llEzTTjY",title:"taami study. · focused work session",minutes:183}] },
  "focus-mode": { label:"FOCUS MODE", intent:"sustained focus during a specific task", phrase:"Background Music for Focus", tags:["background music for focus","work music","concentration music"], accent:"#d4c2f7", layout:"A simple task-focused visual with readable text at small sizes.", references:[{id:"5mm17US2Z-A",title:"Flow Mode · quiet work session",minutes:123}] },
  "ambient-sleep": { label:"Ambient sleep", intent:"a quiet wind-down before sleep", phrase:"Ambient Sleep Music", tags:["ambient sleep music","wind down music","quiet background music"], accent:"#bdc9f3", layout:"Low-light colors and generous negative space; avoid bright or busy text.", references:[{id:"XjYuChWrqaI",title:"Lumina Forest · deep-sleep presentation",minutes:185},{id:"IojeGV57Apk",title:"Black Screen Sound Machine · low-light presentation",minutes:480}] },
} as const;
export type SeriesKey=keyof typeof SERIES;
// Keep historical definitions available, but offer only the approved active franchises for new packages.
export const ACTIVE_SERIES_KEYS = ["locked-in","three-am","ceo-mode","flow-state","focus-mode"] as const satisfies readonly SeriesKey[];
export const evidenceChecked="2026-12-04";
export function seriesKey(value:string):value is SeriesKey { return Object.hasOwn(SERIES,value); }
export function comparableReferences(key:SeriesKey,seconds:number,now=Date.now()){
  if(!Number.isFinite(seconds)||seconds<20*60||now-Date.parse(evidenceChecked)>45*86400000)return [];
  const minutes=seconds/60;
  return SERIES[key].references.filter(r=>r.minutes>=minutes/2&&r.minutes<=minutes*2)
    .sort((a,b)=>Math.abs(Math.log(a.minutes/minutes))-Math.abs(Math.log(b.minutes/minutes)));
}
export function normalizeYouTubeTags(value:unknown):string[]{
  if(value==null||value==="")return [];
  if(typeof value!=="string"||value.length>800)throw Error("Invalid tags");
  const tags=[...new Set(value.split(",").map(s=>s.trim().toLowerCase()).filter(Boolean))];
  if(tags.length>12||tags.some(s=>s.length>80||/[<>"\x00-\x1f]/.test(s)))throw Error("Invalid tags");
  const total=tags.reduce((n,t)=>n+new TextEncoder().encode(t).length+(t.includes(" ")?2:0),Math.max(0,tags.length-1));
  if(total>500)throw Error("Tags exceed the YouTube budget");
  return tags;
}
export function createPackaging(key:SeriesKey,theme:string,seconds:number){
  const group=SERIES[key];const scene=theme.trim().replace(/\s+/g," ");
  if(scene.length<3||scene.length>48||/[<>\x00-\x1f]/.test(scene)||!Number.isFinite(seconds)||seconds<1)throw Error("Choose a theme and a readable video.");
  const whole=Math.round(seconds);
  const duration=whole<60?whole+" sec":whole<3600?Math.floor(whole/60)+" min":Math.floor(whole/3600)+"h"+(whole%3600>=60?" "+Math.floor(whole%3600/60)+"m":"");
  const title=scene+" | "+group.phrase+" ("+duration+")";
  const description=scene+" is a "+duration+" Limitlessmind Music session for "+group.intent+".\n\nSet it in the background and start your next session.\n\nSeries: "+group.label+".";
  const tags=normalizeYouTubeTags([scene,...group.tags].join(","));
  return {title,description,tags,headline:scene.toLocaleUpperCase("en"),duration,accent:group.accent,layout:group.layout,references:comparableReferences(key,seconds)};
}
export function plannedSeriesKey(value:string):SeriesKey|null {
  const key=value.trim().toUpperCase();
  switch(key){
    case "3AM": return "three-am";
    case "LOCKED IN": return "locked-in";
    case "CEO MODE": return "ceo-mode";
    case "FLOW STATE": return "flow-state";
    case "FOCUS MODE": return "focus-mode";
    default: return null;
  }
}
