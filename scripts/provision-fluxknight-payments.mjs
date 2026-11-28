import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";

if (process.env.FLUXKNIGHT_PROVISION_PAYMENT_PLANS === "1") {
  assert.equal(process.env.VERCEL_ENV, "production");
  assert.equal(process.env.VERCEL_PROJECT_ID, "prj_FrGwJ3CASajEO9GKOqbrE5QDDA3T");
  assert.ok(process.env.FLW_SECRET_KEY?.trim(), "Flutterwave production credential unavailable");
  await build({
    entryPoints: ["lib/payments/flutterwave-plans.ts"],
    outfile: ".next/flutterwave-plan-provisioning.cjs",
    bundle: true, platform: "node", format: "cjs", packages: "external",
  });
  const { provisionFlutterwaveMonthlyPlans } = createRequire(import.meta.url)("../.next/flutterwave-plan-provisioning.cjs");
  const plans = await provisionFlutterwaveMonthlyPlans();
  for (const plan of plans) console.log(JSON.stringify(plan));
}
