const test=require("node:test"),assert=require("node:assert/strict"),path=require("node:path");
const load=require("./helpers/load-typescript.cjs");
const api=load(path.resolve("lib/flux-studio-series.ts"),{}, "",{TextEncoder});
const checked=Date.parse("2026-12-04T04:00Z");
test("same-series and comparable-duration references only; no fabricated matches for previews or stale evidence",()=>{
  const deep=api.comparableReferences("locked-in",7200,checked);
  assert.ok(deep.length);assert.ok(deep.some(r=>r.id==="i0K7ugLjVu0"));assert.ok(!deep.some(r=>r.id==="w1pkHFzB2gg"));
  assert.equal(api.comparableReferences("locked-in",60,checked).length,0);
  assert.equal(api.comparableReferences("locked-in",7200,checked+46*86400000).length,0);
});
test("creates original metadata for the real duration and group",()=>{
  const p=api.createPackaging("three-am","3AM Tokyo",60);
  assert.equal(p.title,"3AM Tokyo | Late-Night Focus Music (1 min)");assert.match(p.description,/reading, study and focused work/);
  assert.ok(p.tags.includes("3am tokyo"));assert.ok(!p.tags.includes("ambient sleep music"));
});
test("validates tags, input bounds and dedupes",()=>{
  assert.deepEqual(Array.from(api.normalizeYouTubeTags(" Focus, Ambient, focus ")),["focus","ambient"]);
  assert.throws(()=>api.normalizeYouTubeTags("bad <tag>"));
  assert.throws(()=>api.createPackaging("locked-in","x",30));
  assert.throws(()=>api.normalizeYouTubeTags("名".repeat(80)+","+ "字".repeat(80)+","+ "語".repeat(80)));
});
test("preserves the existing calendar franchise names",()=>{assert.equal(api.plannedSeriesKey("CEO MODE"),"ceo-mode");assert.equal(api.plannedSeriesKey("3AM"),"three-am");assert.equal(api.plannedSeriesKey("unknown"),null);});
test("offers only the five approved franchises for new packages while retaining historical definitions",()=>{assert.deepEqual(Array.from(api.ACTIVE_SERIES_KEYS),["locked-in","three-am","ceo-mode","flow-state","focus-mode"]);assert.ok(api.SERIES["ambient-sleep"]);});
