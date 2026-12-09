import { test, expect } from "@playwright/test";
import { createHmac } from "node:crypto";
import { organizationIndustries } from "../../lib/organization-industries";

test.beforeEach(async ({ context }) => {
  await context.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
});

test("trial registration reaches a ready workspace with only name and industry", async ({ page, context }, info) => {
  const started = Date.now();
  const payload = Buffer.from(JSON.stringify({ userId: "qa-progress-edit-chromium-360", email: "owner@example.test", organizationId: "10000000-0000-4000-8000-000000000011", organizationSlug: "qa-general", membershipId: "qa-membership", role: "owner", issuedAt: Date.parse("2026-11-17T08:00:00Z") })).toString("base64url");
  await context.addCookies([{ name: "fluxknight_client_session", value: payload + "." + createHmac("sha256", "synthetic-local-test-secret").update(payload).digest("base64url"), domain: "127.0.0.1", path: "/" }]);
  await page.route("**/api/client-auth/signup", async route => {
    const body = route.request().postDataJSON();
    expect(body.trial_plan).toBe("basic"); expect(body.full_name).toBe("Synthetic Owner");
    await route.fulfill({ json: { ok: true, redirect_to: "/account/setup" } });
  });
  let submissions = 0;
  await page.route("**/api/client-auth/setup-workspace", async route => {
    expect(route.request().postDataJSON()).toEqual({ company_name: "Synthetic Wellness", industry_slug: "beauty-salons" }); submissions++;
    await route.fulfill({ json: { ok: true, redirect_to: "/portal", trial: { trial_ends_at: "2026-12-12T00:00:00Z", credit_limit: 250 } } });
  });
  await page.goto("/account/signup?trial=basic");
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  await page.getByLabel("Full name").fill("Synthetic Owner"); await page.getByLabel("Email", { exact: true }).fill("owner@example.test");
  await page.getByLabel("Password", { exact: true }).fill("synthetic-password"); await page.getByLabel("Confirm password", { exact: true }).fill("synthetic-password");
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page).toHaveURL(/account\/setup/);
  await page.getByLabel("Organization name").fill("Synthetic Wellness");
  await page.getByRole("combobox").fill("beauty");
  await page.getByRole("option", { name: /Beauty/ }).click();
  await page.getByRole("button", { name: "Create workspace", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your workspace is ready" })).toBeVisible();
  await expect(page.getByText(/250 Flux Credits/)).toBeVisible(); expect(submissions).toBe(1);
  await page.getByRole("button", { name: "Open my dashboard" }).click();
  await expect(page).toHaveURL(/\/portal$/); await expect(page.getByText("Getting started", { exact: false }).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  expect(Date.now() - started).toBeLessThan(120000);
  await page.screenshot({ path: info.outputPath("trial-dashboard.png"), fullPage: true, animations: "disabled" });
});

test("every industry is searchable, selectable and keyboard accessible", async ({ page }, info) => {
  await page.goto("/account/setup");
  for (const industry of organizationIndustries) {
    const input = page.getByRole("combobox"); await input.focus(); await input.fill(industry.label);
    const option = page.getByRole("option", { name: industry.label, exact: true }); await expect(option).toBeVisible();
    await input.press("ArrowDown"); await expect(option).toBeFocused(); await option.press("Enter");
    await expect(input).toHaveValue(industry.label);
  }
  await expect(page.getByRole("combobox")).toHaveCSS("font-size", "16px");
  expect(await page.getByRole("button", { name: "Create workspace" }).evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.screenshot({ path: info.outputPath("workspace-industry.png"), fullPage: true, animations: "disabled" });
});

test("failed workspace requests preserve details and can be retried", async ({ page }) => {
  let attempt = 0;
  await page.route("**/api/client-auth/setup-workspace", route => route.fulfill(++attempt === 1 ? { status: 503, json: { error: "Service temporarily unavailable. Try again." } } : { json: { redirect_to: "/portal" } }));
  await page.goto("/account/setup"); await page.getByLabel("Organization name").fill("Synthetic Business");
  await page.getByRole("combobox").fill("hotel"); await page.getByRole("option", { name: /Hotel/ }).click();
  await page.getByRole("button", { name: "Create workspace" }).click(); await expect(page.getByRole("alert").filter({hasText:"temporarily unavailable"})).toContainText("temporarily unavailable");
  await expect(page.getByLabel("Organization name")).toHaveValue("Synthetic Business");
  await page.getByRole("button", { name: "Create workspace" }).click(); await expect(page.getByRole("heading", { name: "Your workspace is ready" })).toBeVisible(); expect(attempt).toBe(2);
});


test("saved setup supports a private Maia preview without connecting channels", async ({ page, context }, info) => {
  const payload = Buffer.from(JSON.stringify({ userId: "qa-progress-edit-chromium-360", email: "owner@example.test", organizationId: "10000000-0000-4000-8000-000000000011", organizationSlug: "qa-general", membershipId: "qa-membership", role: "owner", issuedAt: Date.parse("2026-11-17T08:00:00Z") })).toString("base64url");
  await context.addCookies([{ name: "fluxknight_client_session", value: payload + "." + createHmac("sha256", "synthetic-local-test-secret").update(payload).digest("base64url"), domain: "127.0.0.1", path: "/" }]);
  const calls: string[] = [];
  await page.route("**/api/portal/onboarding-preview", async route => { calls.push(route.request().postDataJSON().request_id); await route.fulfill({ json: { mode: "private_business_preview", reply: "Synthetic Maia preview reply from saved business details." } }); });
  await page.goto("/portal/setup"); await expect(page.getByRole("heading", { name: "Workspace setup", exact: true })).toBeVisible();
  await expect(page.locator("fieldset").first()).toBeEnabled();
  await page.screenshot({ path: info.outputPath("setup-initial.png"), fullPage: true, animations: "disabled", style: "nextjs-portal{display:none!important}" });
  await page.locator("summary").filter({ hasText: /^Setup checklist/ }).click(); await page.getByRole("button", { name: /Maia configuration/ }).click();
  await page.getByLabel("What should Maia help your customers with?", { exact: true }).fill("Answer synthetic service questions for " + info.project.name);
  await expect(page.getByRole("button", { name: "Test Maia", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Save Maia details", exact: true }).click();
  await expect(page.getByRole("button", { name: "Test Maia", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Test Maia", exact: true }).click();
  await expect(page.getByRole("region", { name: "Maia private preview" })).toContainText("Synthetic Maia preview reply");
  expect(calls).toHaveLength(1); await expect(page.getByRole("paragraph").filter({ hasText: /This uses your saved business details.*cannot contact customers, make bookings or change records/ })).toBeVisible();
  await page.getByRole("button", { name: "Test Maia", exact: true }).click(); await expect.poll(() => calls.length).toBe(2); expect(calls[1]).toBe(calls[0]);
  await expect(page.getByRole("button", { name: "Test Maia", exact: true })).toBeEnabled();
  await page.getByLabel("What should Maia help your customers with?", { exact: true }).fill("Updated saved instructions for " + info.project.name);
  await page.getByRole("button", { name: "Save Maia details", exact: true }).click();
  await expect(page.getByRole("button", { name: "Test Maia", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Test Maia", exact: true }).click(); await expect.poll(() => calls.length).toBe(3); expect(calls[2]).not.toBe(calls[0]);
  await expect(page.getByRole("region", { name: "Maia private preview" })).toContainText("Synthetic Maia preview reply");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.screenshot({ path: info.outputPath("maia-private-preview.png"), fullPage: true, animations: "disabled", style: "nextjs-portal{display:none!important}" });
});
