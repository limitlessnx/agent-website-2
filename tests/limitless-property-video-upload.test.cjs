const test = require("node:test");
const assert = require("node:assert/strict");
const load = require("./helpers/load-typescript.cjs");
const contract = load("lib/property-video-contract.ts");
const org = "15046426-e520-438b-8694-7662a6986efb";
const propertyId = "8cac8318-928a-4baf-88e0-e35647526cf8";
const scope = { organizationId: org, actorId: "catalog-editor" };
const secret = "local-test-secret";
const size = 8_000_000;
const name = "Property tour.mp4";
const signedUrl = "https://storage.example.test/upload-signed";
const receiptUrl = "https://storage.example.test/video";
const rangeHeaders = { "content-type": "video/mp4", "content-range": `bytes 0-11/${size}`, "content-length": "12" };

function fixture({ missing = false, invalidBytes = false } = {}) {
  const rows = new Map(), calls = [];
  const handlers = load("lib/property-video-upload.ts", {
    "server-only": {},
    "@/lib/supabase-server-rest": { getServerSupabaseConfig: () => ({ key: secret }) },
    "@/lib/property-video-contract": contract,
    "@/lib/supabase/admin": { createAdminClient: () => ({
      from(table) {
        assert.ok(table === "properties" || table === "media_assets");
        const filters = {};
        return {
          select() { return this; },
          eq(k, v) { filters[k] = v; return this; },
          async maybeSingle() {
            assert.equal(filters.organization_id, org);
            if (table === "properties") {
              assert.equal(filters.id, propertyId);
              return { data: missing ? null : { id: propertyId } };
            }
            assert.equal(filters.property_id, propertyId);
            return { data: rows.get(filters.id) || null };
          },
          async insert(row) { assert.equal(table, "media_assets"); rows.set(row.id, row); return {}; },
        };
      },
      storage: { from(bucket) {
        assert.equal(bucket, contract.PROPERTY_VIDEO_BUCKET);
        return {
          async createSignedUploadUrl(path, options) {
            assert.equal(options.upsert, false); calls.push(["sign", path]); return { data: { signedUrl } };
          },
          getPublicUrl(path) { calls.push(["read", path]); return { data: { publicUrl: receiptUrl } }; },
        };
      } },
    }) },
  }, "", { AbortSignal, Uint8Array, fetch: async (url, init) => {
    assert.equal(url, receiptUrl);
    assert.equal(init.headers.Range, "bytes=0-11");
    const bytes = Buffer.alloc(12);
    bytes.write(invalidBytes ? "xxxx" : "ftyp", 4);
    return new Response(bytes, { status: 206, headers: rangeHeaders });
  } });
  return { handlers, rows, calls };
}

test("the catalog accepts MP4 videos beyond the function body limit but no larger than 16 MB", () => {
  assert.doesNotThrow(() => contract.validatePropertyVideo({ name, size, type: "video/mp4" }));
  assert.throws(() => contract.validatePropertyVideo({ name, size: 16_000_001, type: "video/mp4" }), /16 MB/);
  assert.throws(() => contract.validatePropertyVideo({ name: "tour.mov", size, type: "video/quicktime" }), /MP4/);
});
test("an existing or newly saved listing can attach verified bytes exactly once; property photos are never updated", async () => {
  const { handlers, rows, calls } = fixture();
  const started = await handlers.propertyVideoAction(scope, { action: "start", propertyId, name, size, type: "video/mp4" });
  assert.equal(started.signedUrl, signedUrl);
  assert.equal(rows.size, 0);
  const result = await handlers.propertyVideoAction(scope, { action: "finish", propertyId, receipt: started.receipt });
  const repeat = await handlers.propertyVideoAction(scope, { action: "finish", propertyId, receipt: started.receipt });
  assert.equal(result.mediaId, repeat.mediaId);
  assert.equal(rows.size, 1);
  const row = rows.get(result.mediaId);
  assert.equal(row.property_id, propertyId);
  assert.equal(row.metadata.public_url, receiptUrl);
  assert.equal(row.storage_path, calls[0][1]);
});
test("reject a missing property, another actor, another property, expired receipt, and unverified bytes", async () => {
  const missing = fixture({ missing: true });
  await assert.rejects(missing.handlers.propertyVideoAction(scope, { action: "start", propertyId, name, size, type: "video/mp4" }), /not found/);
  assert.equal(missing.calls.length, 0);
  const { handlers, rows } = fixture({ invalidBytes: true });
  const { receipt, ticket } = handlers.issuePropertyVideoTicket(scope, propertyId, name, size, secret);
  assert.throws(() => handlers.verifyPropertyVideoTicket(receipt, { ...scope, actorId: "other" }, propertyId, secret), /different listing/);
  assert.throws(() => handlers.verifyPropertyVideoTicket(receipt, scope, org, secret), /different listing/);
  assert.throws(() => handlers.verifyPropertyVideoTicket(receipt, scope, propertyId, secret, ticket.expires), /expired/);
  assert.throws(() => handlers.verifyPropertyVideoTicket("a" + receipt, scope, propertyId, secret), /Invalid/);
  await assert.rejects(handlers.propertyVideoAction(scope, { action: "finish", propertyId, receipt }), /supported MP4/);
  assert.equal(rows.size, 0);
});

test("client puts video bytes directly into storage and sends only metadata to Fluxknight", async () => {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, method: init.method, body: init.body });
    return Response.json(init.method === "PUT" ? {} : JSON.parse(init.body).action === "start" ? { signedUrl, receipt: "test-receipt" } : { mediaId: "verified" });
  };
  const client = load("lib/property-video-client.ts", { "@/lib/property-video-contract": contract }, "", { fetch, FormData, AbortSignal });
  const file = new File([Buffer.alloc(size)], name, { type: "video/mp4" });
  await client.attachPropertyVideo(propertyId, "portal", { file });
  assert.deepEqual(calls.map(v => v.method), ["POST", "PUT", "POST"]);
  assert.equal(calls[1].url, signedUrl);
  assert.equal(calls[1].body.get("").size, size);
  assert.equal(JSON.parse(calls[0].body).size, size);
  assert.deepEqual(JSON.parse(calls[2].body), { action: "finish", receipt: "test-receipt", propertyId, surface: "portal" });
});

test("shared template video endpoint uses the authenticated real-estate tenant and denies read-only sessions", async () => {
  const tenant = "2cee2210-9d8c-49a1-92e3-a4351210395a";
  const calls = [];
  let allowed = true;
  const { POST } = load("app/api/real-estate/property-videos/route.ts", {
    "next/server": { NextResponse: { json: (body, options) => Response.json(body, options) } },
    "@/lib/real-estate-access": {
      requireRealEstateAccess: async (permission, surface) => {
        assert.equal(permission, "catalog.write");
        assert.equal(surface, "portal");
        if (!allowed) throw new Error("Tenant preview is read-only.");
        return { organizationId: tenant, actorId: "editor", slug: "new-real-estate-tenant" };
      },
    },
    "@/lib/property-video-upload": { propertyVideoAction: async (auth) => {
      calls.push(auth.organizationId);
      return { mediaId: "mock" };
    } },
  });
  const request = () => ({
    nextUrl: new URL("https://fluxknight.space/api/real-estate/property-videos"),
    headers: new Headers({ origin: "https://fluxknight.space", "content-type": "application/json" }),
    json: async () => ({ surface: "portal", organizationId: org, action: "finish" }),
  });
  assert.equal((await POST(request())).status, 200);
  assert.deepEqual(calls, [tenant]);
  allowed = false;
  assert.equal((await POST(request())).status, 403);
  assert.deepEqual(calls, [tenant]);
});
