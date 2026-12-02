import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
const exports = {};
vm.runInNewContext(ts.transpileModule(readFileSync(new URL("../lib/social-editorial-experiments.ts",import.meta.url),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,AbortSignal});
const now = new Date("2026-12-02T12:00:00Z");
test("only sourced, recent, audience-relevant signals enter the planner",()=>{
  const date="Wed, 02 Dec 2026 08:30:00 GMT";
  const item=(title,pubDate=date)=>`<item><title>${title}</title><pubDate>${pubDate}</pubDate></item>`;
  const found=exports.parseFluxTrendFeed("<rss>"+item("GTA 5")+item("GTA 5 fatal crash")+item("Football")+item("Black Friday","Sun, 29 Nov 2026 09:30:00 GMT")+"</rss>",now);
  assert.equal(found.length,1);
  assert.equal(found[0].topic,"gaming side quests");
  assert.equal(found[0].kind,"search_trend");
  assert.ok(Date.parse(found[0].expires_at)>now.getTime());
});
test("feed failure retains seasonal context and sparse data rotates experiments",async()=>{
  const ideas=await exports.collectFluxTrendIdeas(now,async()=>{throw new Error("offline")});
  assert.equal(ideas[0].kind,"seasonal");
  const dates=["2026-12-07","2026-12-14","2026-12-21","2026-12-28"];
  const slots=dates.map(date=>exports.fluxWeeklyExperiment(date,false,ideas));
  assert.equal(new Set(slots.map(s=>s.variable)).size,4);
  assert.ok(slots.every(s=>s.mode==="explore"));
  assert.equal(exports.fluxWeeklyExperiment(dates[0],true,ideas).mode,"exploit_with_experiment");
});
