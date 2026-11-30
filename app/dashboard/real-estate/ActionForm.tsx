"use client";
import { useActionState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
export type ActionResult = { ok: boolean; message: string };
export default function ActionForm({ action, children, label = "Save" }: { action: (previous: ActionResult, data: FormData) => Promise<ActionResult>; children: ReactNode; label?: string }) {
  const [state, submit, pending] = useActionState(action, { ok: false, message: "" });
  const pathname = usePathname();
  return <form action={submit} className="admin-form-grid compact">
    <input type="hidden" name="workspace_surface" value={pathname.startsWith("/portal/") ? "portal" : "dashboard"}/>
    {children}
    <button disabled={pending} type="submit">{pending ? "Saving…" : label}</button>
    {state.message ? <p role={state.ok ? "status" : "alert"} style={{ gridColumn: "1/-1" }} className={state.ok ? "admin-status live" : "admin-status warning"}>{state.message}</p> : null}
  </form>;
}
