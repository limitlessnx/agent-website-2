import {defineConfig} from '@playwright/test';
export default defineConfig({
  testDir:'./tests/gencouv-marketing',testMatch:'*.spec.ts',workers:1,maxFailures:1,retries:0,timeout:90000,
  reporter:[['list'],['json',{outputFile:'test-results/gencouv-results.json'}]],outputDir:'test-results/gencouv-marketing',
  use:{baseURL:'http://127.0.0.1:4400',headless:true,actionTimeout:12000,trace:'retain-on-failure'},
  projects:[
    ...[320,360,390,430,768,1024,1440,1920].map(width=>({name:`chromium-${width}`,use:{browserName:'chromium' as const,viewport:{width,height:1000},launchOptions:{executablePath:process.env.CI?undefined:'/usr/bin/chromium'}}})),
    ...[390,430].map(width=>({name:`webkit-${width}`,use:{browserName:'webkit' as const,viewport:{width,height:844},isMobile:true,hasTouch:true}})),
  ],
  webServer:{command:'node tests/gencouv-marketing/start-fixture.cjs',url:'http://127.0.0.1:4400/account/login',timeout:180000,reuseExistingServer:false},
});
