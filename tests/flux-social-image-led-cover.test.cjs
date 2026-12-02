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

test("approved Fluxknight cover uses uppercase headline, accent emphasis and adaptive sizing",()=>{const {fluxCoverHeadline}=mod.exports;const h=fluxCoverHeadline("A delayed reply can lose the booking.");assert.equal(h.lead+" "+h.highlight,"A DELAYED REPLY CAN LOSE THE BOOKING.");assert.match(h.highlight,/BOOKING/);assert.ok(fluxCoverHeadline("A considerably longer headline that needs a smaller font to stay readable within the cover").fontSize<h.fontSize);assert.match(source,/width:1080,height:805,objectFit:"cover"/);assert.match(source,/linear-gradient\(180deg/);assert.match(source,/coverImage && !input.identity/);});

test("standalone image copy is short, public-facing and scoped to the brand",async()=>{const {generateStaticGraphicCopy,staticGraphicCopyPrompt}=mod.exports;assert.match(staticGraphicCopyPrompt(false),/busy business owner/);assert.match(staticGraphicCopyPrompt(true),/never invent a listing/);const key=process.env.OPENAI_API_KEY;process.env.OPENAI_API_KEY="fixture";const brief={title:"Delayed replies",hook:"A delayed reply can cost a booking.",caption:"Reply promptly to guests.",pillar:"Hotels",cta:"Explore Fluxknight",realty:false};const scene={setting:"A busy shop counter",action:"Cashier searches a stack of unsent estimates",detail:"The dusty quote sits under a fresh stack"};const reply=(headline,body,hookScene=scene)=>async(url,init)=>{assert.equal(url,"https://api.openai.com/v1/responses");assert.ok(init.signal);return new Response(JSON.stringify({output_text:JSON.stringify({headline,body,hookScene})}));};try{assert.deepEqual(await generateStaticGraphicCopy(brief,reply("A guest asked. Did you reply?","Help customers get answers while your team is busy.")),{type:"hook",headline:"A guest asked. Did you reply?",body:"Help customers get answers while your team is busy.",hookScene:scene});await assert.rejects(generateStaticGraphicCopy(brief,reply("Can you find that quote?","Follow up while the customer is waiting.",null)),/specific visual scene/);await assert.rejects(generateStaticGraphicCopy(brief,reply("x".repeat(73),"Short body")),/short poster layout/);await assert.rejects(generateStaticGraphicCopy({...brief,realty:true},reply("Talk to Leo","Learn more.")),/another organization/);}finally{if(key===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=key;}});
test("standalone shares the hook renderer without a false swipe indicator and preserves approval safety",()=>{const s=fs.readFileSync(path.resolve(__dirname,"../lib/social-static-graphics.tsx"),"utf8");assert.match(s,/await generateStaticGraphicCopy/);assert.match(s,/await renderSlide/);assert.match(s,/standalone:true/);assert.match(s,/status:"review",approved_at:null/);assert.match(s,/eq\("updated_at",post.updated_at\)/);assert.doesNotMatch(s,/footer: objective/);assert.match(source,/input.standalone\?"Explore Fluxknight":"Swipe →"/);});

test("expressive imagery is relevant, restrained and isolated from Realty",()=>{const p=carouselCoverPrompt(input);assert.match(p,/subtle, relatable visual humor/);assert.match(p,/only when it helps the headline/);assert.match(p,/Serious complaints, sensitive or high-stakes situations/);assert.match(p,/Vary gestures and subjects/);const realty=carouselCoverPrompt({...input,brandName:"Limitless Realty",identity:{}});assert.doesNotMatch(realty,/subtle, relatable visual humor/);assert.match(realty,/natural, dignified/);});

test("the hook planner passes a concrete scene to the image generator and preserves existing brands",async()=>{
  const {generateCarouselPlan}=mod.exports;
  const prev=process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY="fixture";
  const brief={title:"Missed bookings",hook:"Who answered?",caption:"Follow up on enquiries.",cta:"Learn more",contentPillar:"Hotels",objective:"Explain follow-up",creativeBrief:"",audience:"Hotel owners"};
  const scene={setting:"Small hotel reception desk at check-in",action:"The guest reaches for the last room key as the receptionist answers a ringing phone",detail:"Three untouched call slips beside one remaining brass key"};
  const slides=["hook","problem","insight","solution","cta"].map((type,i)=>({type,headline:i?"Reply while they are still waiting":"That last room has two buyers",body:"A guest is waiting for an answer.",visual:{layout:"callout",items:[]},hookScene:i?null:scene}));
  const mock=(payload,check=()=>{})=>async(_url,init)=>{
    check(JSON.parse(init.body));
    return new Response(JSON.stringify({output_text:JSON.stringify({title:brief.title,slides:payload})}));
  };
  try {
    const {plan}=await generateCarouselPlan(brief,mock(slides,body=>{
      assert.match(JSON.stringify(body.input),/Slide two immediately pays off/);
      assert.match(JSON.stringify(body.text),/hookScene/);
    }));
    assert.deepEqual(plan.slides[0].hookScene,scene);
    assert.ok(plan.slides.slice(1).every(slide=>!slide.hookScene));
    const prompt=carouselCoverPrompt({...input,slide:plan.slides[0]});
    assert.ok(prompt.includes(scene.setting)&&prompt.includes(scene.action)&&prompt.includes(scene.detail));
    assert.doesNotMatch(carouselCoverPrompt({...input,identity:{},slide:plan.slides[0]}),/brass key/);
    for(const hookScene of [null,{setting:"office",action:"office",detail:"office"},{...scene,detail:"x".repeat(121)}]){
      await assert.rejects(generateCarouselPlan(brief,mock([{...slides[0],hookScene},...slides.slice(1)])),/specific visual scene/);
    }
    const realty=await generateCarouselPlan({...brief,brandContext:{name:"Limitless Realty",editorialPolicy:"Only supported property information."}},mock(slides));
    assert.ok(realty.plan.slides.every(slide=>!slide.hookScene));
  } finally {
    if(prev===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=prev;
  }
});
