import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/universal-onboarding", timeout: 60000, workers: 1, retries: 0,
  forbidOnly: !!process.env.CI, reporter: [["list"], ["json", { outputFile: "test-results/onboarding-results.json" }]],
  outputDir: "test-results/universal-onboarding",
  use: { baseURL: "http://127.0.0.1:4800", headless: true },
  projects: [
    ...[320, 360, 390, 430, 768, 1024, 1440].map(width => ({ name: `chromium-${width}`, use: { browserName: "chromium" as const, viewport: { width, height: 844 }, launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {} } })),
    ...[390, 430].map(width => ({ name: `webkit-${width}`, use: { browserName: "webkit" as const, viewport: { width, height: 844 }, isMobile: true, hasTouch: true } })),
  ],
  webServer: { command: "node tests/industry-presets/start-fixture.cjs", url: "http://127.0.0.1:4800/account/login", timeout: 180000, reuseExistingServer: false },
});
