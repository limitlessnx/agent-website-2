import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function load(name, fetch) {
  const exports = {};
  const src = readFileSync(new URL(`../lib/${name}.ts`, import.meta.url), "utf8");
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(js, { exports, URL, fetch, require: () => ({ DAILY_ORGANIZATION: "flux", DAILY_BRAND: "brand" }) });
  return exports;
}

test("distinguishes genuine zero from missing Meta insights", () => {
  const { reportedMetaInsightValue: value } = load("social-meta-analytics");
  assert.equal(value([], "reach"), null);
  assert.equal(value([{ name: "reach", values: [] }], "reach"), null);
  assert.equal(value([{ name: "reach", total_value: { value: 0 } }], "reach"), 0);
  assert.equal(value([{ name: "reach", values: [{ value: 35 }] }], "reach"), 35);
});

test("failed Instagram exposure reads do not become synthetic zero snapshots", async () => {
  const fetchMock = async () => ({ ok: false, status: 403, json: async () => ({ error: { message: "Insights unavailable" } }) });
  const { collectMetaAnalytics } = load("social-meta-analytics", fetchMock);
  const q = {};
  q.select = q.eq = () => q;
  q.in = async () => ({ data: [{ post_id: "post", platform: "instagram", external_post_id: "media" }] });
  const result = await collectMetaAnalytics({ supabase: { from: () => q }, organizationId: "flux", brandId: "brand", strictInstagram: true,
    config: { apiVersion: "v24.0", accessToken: "synthetic-test-token" } });
  assert.equal(result.postSamples.length, 0);
  assert.equal(result.skippedInstagramPosts, 1);
});

test("the planner gates legacy rankings and checks tenant and format evidence", () => {
  const weekly = readFileSync(new URL("../lib/social-weekly-plan.ts", import.meta.url), "utf8");
  const learning = readFileSync(new URL("../lib/social-learning.ts", import.meta.url), "utf8");
  assert.match(weekly, /isFluxknight && !trustworthyMemory/);
  assert.match(weekly, /Number\(row.reach \|\| 0\) > 0/);
  assert.match(learning, /other.format === row.format/);
  assert.match(learning, /cohort.length >= 3/);
  assert.match(learning, /n\(metric.saves\) \+ n\(metric.shares\)/);
});

test("niche research uses public patterns without copying captions or inferring private metrics", () => {
  const { summarizePublicInstagramPosts } = load("social-instagram-niche");
  const example = { media_type:"CAROUSEL_ALBUM", permalink:"https://www.instagram.com/p/example/",
    timestamp:"2026-11-20T00:00:00Z", caption:"Why do CRM follow-ups stall? Do not copy this phrase.", like_count:12, comments_count:2 };
  const results = summarizePublicInstagramPosts([example,{...example,media_type:"VIDEO"},
    {...example,permalink:"https://invalid.example/p/unsafe"}],new Date("2026-12-02T12:00:00Z"));
  assert.equal(results.length,1);
  assert.equal(results[0].format,"carousel");
  assert.equal(results[0].caption_opening_shape,"question-led");
  assert.equal(results[0].public_likes,12);
  for (const field of ["caption","reach","saves","shares"]) assert.ok(!(field in results[0]));
});
