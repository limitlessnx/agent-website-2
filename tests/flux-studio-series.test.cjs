const test=require("node:test"),assert=require("node:assert/strict"),path=require("node:path");
const load=require("./helpers/load-typescript.cjs");
const api=load(path.resolve("lib/flux-studio-series.ts"),{}, "",{TextEncoder});
const checked=Date.parse("2026-12-04T04:00Z");
test("same-series and comparable-duration references only; no fabricated matches for previews or stale evidence",()=>{
  const deep=api.comparableReferences("deep-work",7200,checked);
  assert.ok(deep.length);assert.ok(deep.some(r=>r.id==="i0K7ugLjVu0"));assert.ok(!deep.some(r=>r.id==="w1pkHFzB2gg"));
  assert.equal(api.comparableReferences("deep-work",60,checked).length,0);
  assert.equal(api.comparableReferences("deep-work",7200,checked+46*86400000).length,0);
});
test("creates original metadata for the real duration and group",()=>{
  const p=api.createPackaging("night-study","3AM Tokyo",60);
  assert.equal(p.title,"3AM Tokyo | Late-Night Study Music (1 min)");assert.match(p.description,/reading and study/);
  assert.ok(p.tags.includes("3am tokyo"));assert.ok(!p.tags.includes("ambient sleep music"));
});
test("validates tags, input bounds and dedupes",()=>{
  assert.deepEqual(Array.from(api.normalizeYouTubeTags(" Focus, Ambient, focus ")),["focus","ambient"]);
  assert.throws(()=>api.normalizeYouTubeTags("bad <tag>"));
  assert.throws(()=>api.createPackaging("deep-work","x",30));
  assert.throws(()=>api.normalizeYouTubeTags("名".repeat(80)+","+ "字".repeat(80)+","+ "語".repeat(80)));
});