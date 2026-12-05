import { NextResponse } from "next/server";
import { authorizedFluxStudioWorker, runFluxStudioUpload, verifyFluxStudioPublishingPreflight } from "@/lib/flux-studio-automatic-upload";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  if (!authorizedFluxStudioWorker(request)) return reply({ error: "Not found" }, 404);
  try {
    const exactJobId = request.headers.get("x-flux-studio-job");
    const mode=request.headers.get("x-flux-studio-mode");
    if (mode==="preflight" && !exactJobId) return reply(await verifyFluxStudioPublishingPreflight());
    if (mode && (mode!=="daily-release" || exactJobId)) return reply({error:"Invalid dispatch mode"},400);
    if (exactJobId && !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(exactJobId)) {
      return reply({error:"Invalid continuation job"},400);
    }
    return reply(await runFluxStudioUpload(exactJobId??undefined, mode==="daily-release"));
  } catch {
    return reply({ error: "Flux Studio worker unavailable" }, 503);
  }
}

