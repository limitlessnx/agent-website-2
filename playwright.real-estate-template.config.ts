import {defineConfig} from '@playwright/test';
export default defineConfig({
 testDir:'./tests/real-estate-template',testMatch:'*.spec.ts',workers:1,retries:0,timeout:180000,
 reporter:[['list'],['json',{outputFile:'test-results/real-estate-template/results.json'}]],
 outputDir:'test-results/real-estate-template/traces',
 use:{baseURL:'http://127.0.0.1:4860',headless:true,trace:'retain-on-failure'},
 projects:[
  ...[320,360,390,430,768,1024,1440].map(width=>({name:`chromium-${width}`,use:{browserName:'chromium' as const,viewport:{width,height:900},launchOptions:{executablePath:process.env.CI?undefined:'/usr/bin/chromium'}}})),
  ...[390,430].map(width=>({name:`webkit-${width}`,use:{browserName:'webkit' as const,viewport:{width,height:844},isMobile:true,hasTouch:true}})),
 ],
 webServer:{command:'node tests/real-estate-template/start-fixture.cjs',url:'http://127.0.0.1:4860/account/login',timeout:180000,reuseExistingServer:false},
});
