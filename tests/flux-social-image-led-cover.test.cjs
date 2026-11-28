const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ts=require("typescript");
const Module=require("node:module");
const filename=path.resolve(__dirname,"../lib/social-carousel-core.tsx");
const source=fs.readFileSync(filename,"utf8");
const mod=new Module(filename,module);
mod.filename=filename;mod.paths=module.paths;
mod._compile(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText,filename);
const {carouselCoverPrompt,generateCarouselCover}=mod.exports;
const input={brandName:"Fluxknight",pillar:"Hotel enquiry conversion",slide:{type:"hook",headline:"A delayed reply can lose the booking",body:"A hotel guest needs a response."}};
test("cover prompt uses actual topic and prohibits generated text and branding",()=>{const p=carouselCoverPrompt(input);assert.match(p,/Hotel enquiry conversion/);assert.match(p,/delayed reply/);assert.match(p,/no lettering, logos/);assert.match(p,/purple accents/);});
test("Realty cover avoids fake property evidence",()=>{const p=carouselCoverPrompt({...input,brandName:"Limitless Realty",identity:{}});assert.match(p,/Nigerian real estate/);assert.match(p,/No fabricated property evidence/);assert.doesNotMatch(p,/purple accents/);});
test("one bounded image request; fail closed on errors or malformed payload",async()=>{const old=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY="synthetic-test-key";try{let calls=0;const img=await generateCarouselCover(input,async(url,init)=>{calls++;assert.equal(url,"https://api.openai.com/v1/images/generations");const b=JSON.parse(init.body);assert.equal(b.n,1);assert.equal(b.size,"1536x1024");assert.equal(b.quality,"medium");assert.ok(init.signal);return new Response(JSON.stringify({data:[{b64_json:"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l2sAAAAASUVORK5CYII="}]}));});assert.equal(calls,1);assert.match(img,/^data:image\/png;base64,/);await assert.rejects(generateCarouselCover(input,async()=>new Response("{}",{status:429})),/HTTP 429/);await assert.rejects(generateCarouselCover(input,async()=>new Response(JSON.stringify({data:[{b64_json:"bad"}]}))),/no valid PNG/);}finally{if(old===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=old;}});
test("only slide one requests generated photography, both rendering entry points share core",()=>{assert.match(source,/input\.index === 1 \? await coverGenerator\(input\) : null/);for(const file of ["lib/social-carousels.tsx","src/trigger/social-carousel-renderer.tsx"]){const s=fs.readFileSync(path.resolve(__dirname,"..",file),"utf8");assert.match(s,/social-carousel-core/);assert.match(s,/await renderSlide\(/);}});

test("visual selection checks layout cardinality and rejects oversized or invalid text",()=>{const {resolveCarouselVisual}=mod.exports;const items=[{label:"One",text:"Capture the enquiry."},{label:"Two",text:"Assign a follow-up."}];for(const layout of ["blocks","flow","comparison","conversation"]){assert.equal(resolveCarouselVisual({...input.slide,type:"insight",visual:{layout,items}}).layout,layout);}assert.deepEqual(resolveCarouselVisual({...input.slide,visual:{layout:"flow",items:items.slice(0,1)}}),{layout:"callout",items:[]});assert.deepEqual(resolveCarouselVisual({...input.slide,visual:{layout:"blocks",items:[{label:"Bad",text:"x".repeat(77)}]}}),{layout:"callout",items:[]});assert.equal(resolveCarouselVisual({...input.slide,type:"cta",visual:{layout:"flow",items}}).layout,"callout");});
