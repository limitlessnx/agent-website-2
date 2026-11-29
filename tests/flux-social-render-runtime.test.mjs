import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import ts from "typescript";

test("both brands render every graphical layout as 1080x1350 PNGs with a synthetic cover", async () => {
  const dir = await mkdtemp(new URL("../.render-check-", import.meta.url).pathname);
  try {
    const source = await readFile(new URL("../lib/social-carousel-core.tsx", import.meta.url), "utf8");
    const { outputText } = ts.transpileModule(source, { compilerOptions: {
      target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022, jsx: ts.JsxEmit.ReactJSX,
    } });
    await writeFile(`${dir}/core.mjs`, outputText);
    const { renderSlide } = await import(pathToFileURL(`${dir}/core.mjs`));
    const evidenceDir = new URL("../test-results/social-realty-captures/carousel-layouts/", import.meta.url);
    await mkdir(evidenceDir,{recursive:true});
    let coverCalls=0;
    // Opaque multicolor fixture, so the cover evidence actually exercises photo compositing.
    const fixture="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGAAAABICAIAAACGBWc0AAABeUlEQVR4nO2avW0CQRQGjUUtroXMoheKsQO3gOTMDRCQE1GNAxICn8fi3p/kmfB0t293+PaddOzmcjo+5XD+eEsauZLn7glMR0GAggAFAQoCtt0TWGT3+vLj9a/Pa+U0ZglakrJ0T4GsKYL+ombpqVRNI3rQY3aiHv+d5gRFrS0vSp0JCv/lM6LUJihpX4QP2yMotWvEDt4gKNVOeIkRb7HJVAsqiE9soVJBZXYCy7nFgDpBxfGJKmqCAAUBCgKKBLU0oJDSJghQEKAgQEGAggAFAQoCigQV/9sXWNoEAQoCFATUCWppQ+uLmiCgVFBxiELKVSeozFFUIbcY0CCoIESBJXoSlOoodvC2LZbkKHzYzh4UvpgM6c0nzG5LWv9JP2/PjniLrVxeakebcsr1sSj9o2PAN+4X7EFyoPEb2z0jetBkNof9e/ccRmOCAAUBCgIUBCgIUBCgIEBBgIIABQEKAhQEKAhQEKAgQEGAggAFAQoCFAQoCPgGptJchZFcgb0AAAAASUVORK5CYII=";
    const mockCover=async()=>{coverCalls++;return fixture;};
    const identity={approved:true,background:"#11271e",surface:"#19392c",accent:"#e7c878",text:"#ffffff",muted:"#e2e5dc",font:"geist",footer:"Explore property investment with confidence.",website:"",logoAssetId:"synthetic"};
    for(const brand of [{name:"Fluxknight",identity:undefined,pillar:"Business automation",headline:"Keep every customer follow-up visible",items:[{label:"Enquiry",text:"Capture the guest's request."},{label:"Follow-up",text:"Assign the next action."}]},{name:"Limitless Realty",identity,pillar:"Property education",headline:"Know what you are buying before you commit",items:[{label:"Verify",text:"Review the property documents."},{label:"Inspect",text:"Confirm the property location."}]}]){
      for (const [index, type, layout] of [[1,"hook",null],[2,"problem","blocks"],[3,"solution","flow"],[4,"insight","comparison"],[5,"example","conversation"],[6,"cta","callout"]]) {
        const response = await renderSlide({ brandName:brand.name,identity:brand.identity,logoUrl:null,
          slide:{type,headline:brand.headline,body:"Review the details before taking the next step.",...(layout?{visual:{layout,items:brand.items}}:{})},
          index,total:6,pillar:brand.pillar },mockCover);
        const png=Buffer.from(await response.arrayBuffer());
        assert.equal(png.subarray(0,8).toString("hex"),"89504e470d0a1a0a");
        assert.equal(png.readUInt32BE(16),1080);
        assert.equal(png.readUInt32BE(20),1350);
        await writeFile(new URL(`${brand.name.toLowerCase().replaceAll(" ","-")}-${index}-${layout||"cover"}.png`,evidenceDir),png);
      }
    }
    for(const brand of [{name:"Fluxknight",identity:undefined},{name:"Limitless Realty",identity}]){
      const response=await renderSlide({brandName:brand.name,identity:brand.identity,logoUrl:null,slide:{type:"hook",headline:"Ask before you pay",body:"Get clear answers before making a decision."},index:1,total:1,pillar:"Customer education",standalone:true},mockCover);
      const png=Buffer.from(await response.arrayBuffer());
      assert.equal(png.readUInt32BE(16),1080);assert.equal(png.readUInt32BE(20),1350);
      await writeFile(new URL(`${brand.name.toLowerCase().replaceAll(" ","-")}-standalone.png`,evidenceDir),png);
    }
    assert.equal(coverCalls,4);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
