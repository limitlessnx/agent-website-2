import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("music-only mix is louder without changing narrated or legacy renders",()=>{
 const comp=readFileSync(new URL("../src/remotion/FluxSocialReel.tsx",import.meta.url),"utf8");
 const worker=readFileSync(new URL("../src/trigger/social-reel-renderer.ts",import.meta.url),"utf8");
 assert.ok(comp.includes("musicOnly = false"));
 assert.ok(comp.includes("musicOnly && narrationClips.length === 0 ? 0.85 : 0.12"));
 assert.ok(worker.includes("musicUrl: music?.signedUrl ?? null,\n      musicOnly,"));
});
