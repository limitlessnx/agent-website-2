import { NextRequest, NextResponse } from "next/server";
import { requireRealEstateAccess } from "@/lib/real-estate-access";
import { propertyVideoAction } from "@/lib/property-video-upload";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (request.headers.get("origin") !== request.nextUrl.origin || !request.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ error: "Use the property catalog to upload videos." }, { status: 403 });
  }
  let body: Record<string, unknown>;
  try {
    body = await request.json();
    if (!body || typeof body !== "object" || (body.surface !== "portal" && body.surface !== "dashboard")) throw new Error();
  } catch {
    return NextResponse.json({ error: "Invalid video upload request." }, { status: 400 });
  }
  let scope;
  try {
    scope = await requireRealEstateAccess("catalog.write", body.surface === "portal" ? "portal" : "dashboard");
    if (scope.slug !== "limitless-realty") throw new Error();
  } catch {
    return NextResponse.json({ error: "Switch to Limitless Realty with catalog editing access." }, { status: 403 });
  }
  try {
    return NextResponse.json(await propertyVideoAction({ organizationId: scope.organizationId, actorId: scope.actorId }, body));
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Video upload failed." }, { status: 400 });
  }
}
