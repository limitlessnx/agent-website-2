import "server-only";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { getServerSupabaseConfig } from "@/lib/supabase-server-rest";
import { PROPERTY_VIDEO_BUCKET, PROPERTY_VIDEO_TYPE, validatePropertyVideo } from "@/lib/property-video-contract";

export type PropertyVideoScope = { organizationId: string; actorId: string };
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
type Ticket = PropertyVideoScope & { propertyId: string; id: string; name: string; size: number; expires: number };

function sign(body: string, secret: string) {
  return createHmac("sha256", secret).update("flux-property-video:v1:" + body).digest();
}

export function issuePropertyVideoTicket(scope: PropertyVideoScope, propertyId: string, name: string, size: number, secret: string, now = Date.now()) {
  const ticket: Ticket = { ...scope, propertyId, name, size, id: randomUUID(), expires: now + 30 * 60_000 };
  const body = Buffer.from(JSON.stringify(ticket)).toString("base64url");
  return { ticket, receipt: body + "." + sign(body, secret).toString("base64url") };
}

export function verifyPropertyVideoTicket(receipt: string, scope: PropertyVideoScope, propertyId: string, secret: string, now = Date.now()): Ticket {
  if (!/^[A-Za-z0-9_-]{1,1600}\.[A-Za-z0-9_-]{43}$/.test(receipt)) throw new Error("Invalid video upload session.");
  const [body, mac] = receipt.split(".");
  const actual = Buffer.from(mac, "base64url");
  const expected = sign(body, secret);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new Error("Invalid video upload session.");
  const ticket = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Ticket;
  if (ticket.organizationId !== scope.organizationId || ticket.actorId !== scope.actorId || ticket.propertyId !== propertyId || ticket.expires <= now || !uuid.test(ticket.id)) {
    throw new Error("Video upload session expired or belongs to a different listing.");
  }
  return ticket;
}

function pathFor(ticket: Ticket) {
  return `${ticket.organizationId}/${ticket.propertyId}/${ticket.id}.mp4`;
}

export async function propertyVideoAction(scope: PropertyVideoScope, body: Record<string, unknown>) {
  const propertyId = typeof body.propertyId === "string" ? body.propertyId : "";
  if (!uuid.test(propertyId) || !uuid.test(scope.organizationId)) throw new Error("Choose a valid property.");
  if (body.action !== "start" && body.action !== "finish") throw new Error("Unknown video upload action.");
  const admin = createAdminClient();
  const { data: property, error } = await admin.from("properties").select("id")
    .eq("id", propertyId).eq("organization_id", scope.organizationId).maybeSingle();
  if (error || !property) throw new Error("Property not found in this workspace.");
  const { key } = getServerSupabaseConfig();
  if (!key) throw new Error("Video storage is not configured.");
  const bucket = admin.storage.from(PROPERTY_VIDEO_BUCKET);
  if (body.action === "start") {
    const name = typeof body.name === "string" ? body.name : "";
    const size = typeof body.size === "number" ? body.size : 0;
    validatePropertyVideo({ name, size, type: typeof body.type === "string" ? body.type : "unknown" });
    const { ticket, receipt } = issuePropertyVideoTicket(scope, propertyId, name, size, key);
    const signed = await bucket.createSignedUploadUrl(pathFor(ticket), { upsert: false });
    if (signed.error || !signed.data?.signedUrl) throw new Error("Could not start the video upload. Try again.");
    return { signedUrl: signed.data.signedUrl, receipt };
  }

  const ticket = verifyPropertyVideoTicket(String(body.receipt || ""), scope, propertyId, key);
  const path = pathFor(ticket);
  const asset = () => admin.from("media_assets").select("id").eq("id", ticket.id)
    .eq("organization_id", scope.organizationId).eq("property_id", propertyId).eq("storage_path", path).maybeSingle();
  const prior = await asset();
  if (prior.error) throw new Error("Could not check the video attachment. Try again.");
  if (prior.data) return { mediaId: ticket.id };

  const { data: { publicUrl } } = bucket.getPublicUrl(path);
  const response = await fetch(publicUrl, { headers: { Range: "bytes=0-11" }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(12_000) });
  if (!matchesPropertyVideoRange(response, ticket.size)) {
    await response.body?.cancel();
    throw new Error("The uploaded video is missing or does not match the selected MP4.");
  }
  const header = new Uint8Array(await response.arrayBuffer());
  if (header.length !== 12 || Buffer.from(header.subarray(4, 8)).toString("ascii") !== "ftyp") {
    throw new Error("The uploaded file is not a supported MP4.");
  }
  const saved = await admin.from("media_assets").insert({
    id: ticket.id, channel: "whatsapp", direction: "outbound", organization_id: scope.organizationId,
    property_id: propertyId, storage_bucket: PROPERTY_VIDEO_BUCKET, storage_path: path, mime_type: PROPERTY_VIDEO_TYPE,
    file_name: ticket.name, send_status: "stored",
    metadata: { public_url: publicUrl, source: "fluxknight_dashboard", media_type: "video", approved: true, size_bytes: ticket.size },
  });
  if (saved.error && !(saved.error.code === "23505" && (await asset()).data)) throw new Error("Video uploaded, but attaching it failed. Try again.");
  return { mediaId: ticket.id };
}

export function matchesPropertyVideoRange(response: Pick<Response, "status" | "headers">, size: number) {
  return response.status === 206 && response.headers.get("content-range") === `bytes 0-11/${size}` &&
    response.headers.get("content-length") === "12" && response.headers.get("content-type")?.split(";")[0] === PROPERTY_VIDEO_TYPE;
}
