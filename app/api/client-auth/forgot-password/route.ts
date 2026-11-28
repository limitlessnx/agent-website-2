import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { safeAuthPath } from "@/lib/auth-navigation";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const email = String(body.email || "").trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    const callback = new URL("/auth/recovery", new URL(request.url).origin);
    callback.searchParams.set("next", safeAuthPath(body.next));
    const supabase = await createClient();
    // The server client stores a PKCE verifier and sends redirect_to as a query
    // parameter, matching recovery's exchangeCodeForSession contract.
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: callback.toString() });
    if (error) {
      console.error("Fluxknight password recovery unavailable", { code: error.code, status: error.status });
      return NextResponse.json({ error: "Password recovery is temporarily unavailable. Please try again shortly." }, { status: error.status === 429 ? 429 : 503 });
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Password recovery is temporarily unavailable." }, { status: 503 });
  }
}
