"use server";
import { redirect } from "next/navigation";
import { getClientSession } from "@/lib/client-auth";
import { getOrganizationAccessContext } from "@/lib/organization-membership";
import { supabaseServerRequest } from "@/lib/supabase-server-rest";
import { normalizeStudioPlan } from "@/lib/flux-studio-plan";

async function actor() {
  const session=await getClientSession();
  if (!session || session.isAdminPreview) throw new Error("Access denied");
  const access=await getOrganizationAccessContext(session.organizationId,session.userId);
  if (!access.roles.includes("owner")) throw new Error("Access denied");
  return {p_org:session.organizationId,p_actor:session.userId};
}

export async function importStudioWeek(form: FormData) {
  let result="import-failed";
  try {
    const scope=await actor(), raw=form.get("manifest");
    if(typeof raw!=="string") throw new Error("Plan required");
    const manifest=normalizeStudioPlan(raw);
    const response=await supabaseServerRequest<{status:string}>("rpc/flux_studio_import_week",{method:"POST",body:JSON.stringify({...scope,p_manifest:manifest})});
    if(response.status==="imported"||response.status==="unchanged") result=response.status;
  } catch { /* fail closed; no raw error or tenant data in URL */ }
  redirect("/portal/flux-studio?result="+result);
}

export async function requestStudioState(form: FormData) {
  let result="request-failed";
  try {
    const scope=await actor(), id=form.get("productionId"), action=form.get("action");
    if(typeof id!=="string"||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)||(action!=="request"&&action!=="hold")) throw new Error("Invalid request");
    const response=await supabaseServerRequest<{status:string}>("rpc/flux_studio_request_state",{method:"POST",body:JSON.stringify({...scope,p_production:id,p_action:action})});
    if(response.status==="queued"||response.status==="held") result=response.status;
  } catch { /* fail closed */ }
  redirect("/portal/flux-studio?result="+result);
}
