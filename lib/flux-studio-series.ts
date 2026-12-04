export const SERIES = {
  "night-study": { label:"Late-night study", intent:"late-night reading and study", phrase:"Late-Night Study Music", tags:["late night study music","study beats","music for reading"], accent:"#f4ae83", layout:"A warm focal point against a dark scene; use a short place or time cue.", references:[{id:"w1pkHFzB2gg",title:"Daily Lofi · late-night study",minutes:359},{id:"W93Uf-TylMw",title:"Soothing Study Radio · study session format",minutes:41}] },
  "deep-work": { label:"Deep work", intent:"concentrated work and distraction-free focus", phrase:"Deep Work Focus Music", tags:["deep work music","focus music","concentration music"], accent:"#a9dce8", layout:"One clean focal point, high readability, and a direct focus cue.", references:[{id:"40_llEzTTjY",title:"taami study. · focused work session",minutes:183},{id:"i0K7ugLjVu0",title:"on a mission! · ambient flow session",minutes:90},{id:"AMIuDaakVtE",title:"Calm Work Studio · ambient work session",minutes:129}] },
  "ambient-sleep": { label:"Ambient sleep", intent:"a quiet wind-down before sleep", phrase:"Ambient Sleep Music", tags:["ambient sleep music","wind down music","quiet background music"], accent:"#bdc9f3", layout:"Low-light colors and generous negative space; avoid bright or busy text.", references:[{id:"XjYuChWrqaI",title:"Lumina Forest · deep-sleep presentation",minutes:185},{id:"IojeGV57Apk",title:"Black Screen Sound Machine · low-light presentation",minutes:480}] },
} as const;
export type SeriesKey=keyof typeof SERIES;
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
