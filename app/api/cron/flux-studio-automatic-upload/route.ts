import { NextResponse } from "next/server";
import { authorizedFluxStudioWorker, runFluxStudioUpload } from "@/lib/flux-studio-automatic-upload";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  if (!authorizedFluxStudioWorker(request)) return reply({ error: "Not found" }, 404);
  try {
    return reply(await runFluxStudioUpload());
  } catch {
    return reply({ error: "Flux Studio worker unavailable" }, 503);
  }
}
