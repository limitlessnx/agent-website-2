import { createAdminClient } from "@/lib/supabase/admin";
import { getOrganizationAccessContext, assertAnyOrganizationPermission, listOrganizationMembers } from "@/lib/organization-membership";
import type { ClientSession } from "@/lib/client-auth";
import { sendWhatsAppMessage } from "@/lib/whatsapp-delivery";
import { LIMITLESS_REALTY_ORGANIZATION_ID, createLimitlessHumanHandoff } from "@/lib/ai/limitless-handoff-policy.mjs";

type HandoffAssignment = { membershipId:string|null; destinationPhone:string|null; notifyWhatsApp:boolean; notifyDashboard:boolean; source:string };
type StructuredHandoff = {
  customerIntent:string|null;
  property:string|null;
  propertyInterest:string|null;
  keyPoints:string[];
  customerQuestions:string[];
  requestedDate:string|null;
  requestedTime:string|null;
  availability:string|null;
  followUpRequired:boolean|null;
};

function str(value:unknown){ return typeof value==="string"?value.trim():""; }
function rec(value:unknown):Record<string,unknown>{ return value&&typeof value==="object"&&!Array.isArray(value)?value as Record<string,unknown>:{}; }
function phone(value:unknown){ const normalized=str(value).replace(/[^0-9]/g,""); return normalized.length>=8?normalized:null; }
type AdminRpcError = { message: string; code?: string; details?: string; hint?: string };
type AdminRpcResult = { data: unknown; error: AdminRpcError | null };
function callAdminRpc(admin: ReturnType<typeof createAdminClient>, functionName: string, args: Record<string, unknown>): Promise<AdminRpcResult> {
  const rpc = admin.rpc.bind(admin) as unknown as (name: string, params: Record<string, unknown>) => Promise<AdminRpcResult>;
  return rpc(functionName, args);
}
function handoffSendFailure(error:unknown){
  const detail=error&&typeof error==="object"?error as {status?:unknown;code?:unknown}:{};
  const status=Number(detail.status);
  const providerCode=String(detail.code||"").replace(/[^A-Za-z0-9_-]/g,"").slice(0,64);
  const code=providerCode||(Number.isInteger(status)?`HTTP_${status}`:null);
  const definitive=Number.isInteger(status)&&status>=400&&status<500&&![408,409,425].includes(status);
  return {status:definitive?"failed":"unknown",errorCode:code,errorMessage:definitive
    ?`WhatsApp provider rejected the notification (HTTP ${status}${code?`, code ${code}`:""}).`
    :`WhatsApp provider acceptance is uncertain${Number.isInteger(status)?` (HTTP ${status})`:""}. Verify delivery manually before any further attempt.`};
}
async function sendApprovedHandoffTemplateFallback(input:{
  admin:ReturnType<typeof createAdminClient>;organizationId:string;handoffId:string;notificationId:string;recipient:string;
  metadata:Record<string,unknown>;providerMessageId?:string|null;expectedStatus:"pending"|"failed";
}){
  const {data:handoff,error:handoffError}=await input.admin.from("human_handoffs").select("reason,conversation_summary")
    .eq("organization_id",input.organizationId).eq("id",input.handoffId).maybeSingle();
  if(handoffError) throw handoffError;
  const {data:organization,error:organizationError}=await input.admin.from("organizations").select("name")
    .eq("id",input.organizationId).maybeSingle();
  if(organizationError) throw organizationError;
  const now=new Date().toISOString();
  const fallbackMetadata={...input.metadata,fallback_template_attempted:true,fallback_reason:"131047",fallback_started_at:now,original_provider_message_id:input.providerMessageId||null};
  let claimQuery=input.admin.from("handoff_notifications").update({status:"pending",error_message:null,error_code:"131047",metadata:fallbackMetadata})
    .eq("organization_id",input.organizationId).eq("id",input.notificationId).eq("status",input.expectedStatus);
  if(input.providerMessageId) claimQuery=claimQuery.eq("provider_message_id",input.providerMessageId);
  const {data:claim,error:claimError}=await claimQuery.select("id").maybeSingle();
  if(claimError) throw claimError;
  if(!claim) return false;

  try{
    const result=await sendWhatsAppMessage({
      organizationId:input.organizationId,to:input.recipient,deliveryMode:"template",recipientType:"internal_staff",templatePurpose:"human_handoff_staff",
      variables:{
        business_name:String(organization?.name||"Your business"),
        customer_name:String(input.metadata.customer_name||"Customer"),
        customer_phone:String(input.metadata.customer_phone||"Not recorded"),
        handoff_reason:String(handoff?.reason||input.metadata.handoff_reason||handoff?.conversation_summary||"Human assistance requested"),
        conversation_summary:String(handoff?.conversation_summary||input.metadata.conversation_summary||"Review customer conversation"),
      },
    });
    const {data:updated,error:updateError}=await input.admin.from("handoff_notifications").update({
      status:"sent",provider_message_id:result.providerMessageId||null,sent_at:new Date().toISOString(),error_message:null,error_code:null,
      metadata:{...fallbackMetadata,fallback_provider_message_id:result.providerMessageId||null},
    }).eq("organization_id",input.organizationId).eq("id",input.notificationId).eq("status","pending").select("id").maybeSingle();
    if(updateError||!updated) throw new Error("The approved template may have been accepted but its status could not be verified. Check delivery manually.");
    return true;
  }catch(error){
    const failure=handoffSendFailure(error);
    const {error:updateError}=await input.admin.from("handoff_notifications").update({
      status:failure.status,error_code:failure.errorCode,error_message:failure.errorMessage,
      metadata:{...fallbackMetadata,fallback_template_failed:true,fallback_template_error_code:failure.errorCode},
    }).eq("organization_id",input.organizationId).eq("id",input.notificationId).eq("status","pending");
    if(updateError) throw new Error("Approved template result could not be recorded. Verify delivery manually.");
    return true;
  }
}
function stringList(value:unknown,max=8){ return Array.isArray(value)?value.map(str).filter(Boolean).slice(0,max):[]; }
function structuredHandoff(payload:Record<string,unknown>):StructuredHandoff{
  return {
    customerIntent:str(payload.customerIntent||payload.customer_intent)||null,
    property:str(payload.property||payload.propertyTitle||payload.property_title)||null,
    propertyInterest:str(payload.propertyInterest||payload.property_interest)||null,
    keyPoints:stringList(payload.keyPoints||payload.key_points),
    customerQuestions:stringList(payload.customerQuestions||payload.customer_questions),
    requestedDate:str(payload.requestedDate||payload.requested_date)||null,
    requestedTime:str(payload.requestedTime||payload.requested_time)||null,
    availability:str(payload.availability)||null,
    followUpRequired:typeof payload.followUpRequired==="boolean"?payload.followUpRequired:(typeof payload.follow_up_required==="boolean"?payload.follow_up_required:null),
  };
}

async function deriveHandoffSummary(organizationId:string,conversationId:string,payload:Record<string,unknown>){
  const supplied=str(payload.conversationSummary||payload.conversation_summary||payload.summary);
  if(supplied) return supplied.slice(0,4000);
  const admin=createAdminClient();
  const {data,error}=await admin.from("crm_messages")
    .select("direction,content,created_at")
    .eq("organization_id",organizationId)
    .eq("conversation_id",conversationId)
    .order("created_at",{ascending:false})
    .limit(12);
  if(error) throw error;
  const rows=[...(data||[])].reverse();
  if(!rows.length) return "No prior conversation summary was available.";
  return rows.map((row)=>`${row.direction==="inbound"?"Customer":"Business"}: ${String(row.content||"").slice(0,500)}`)
    .join("\n").slice(0,4000);
}

async function resolveHandoffAssignment(input:{
  organizationId:string; sourceSystemId:string|null; sourceAgentId:string|null; category:string; payload:Record<string,unknown>;
}):Promise<HandoffAssignment>{
  const admin=createAdminClient();
  const explicit=str(input.payload.assignedMembershipId||input.payload.assigned_membership_id);
  if(explicit){
    const {data}=await admin.from("organization_memberships").select("id")
      .eq("organization_id",input.organizationId).eq("id",explicit).eq("status","active").maybeSingle();
    if(data?.id){
      const {data:pref}=await admin.from("organization_member_notification_preferences").select("metadata,notify_whatsapp_handoffs").eq("organization_id",input.organizationId).eq("membership_id",explicit).maybeSingle();
      if((pref?.metadata as Record<string,unknown>|null)?.supervisor===true) return {membershipId:String(data.id),destinationPhone:null,notifyWhatsApp:pref?.notify_whatsapp_handoffs!==false,notifyDashboard:true,source:"event_payload"};
    }
  }

  let rulesQuery=admin.from("handoff_assignment_rules")
    .select("assigned_membership_id,category,source_system_id,notify_whatsapp,notify_dashboard,priority")
    .eq("organization_id",input.organizationId).eq("status","active");
  if(input.sourceSystemId) rulesQuery=rulesQuery.eq("source_system_id",input.sourceSystemId);
  const {data:rules,error:rulesError}=await rulesQuery.order("priority",{ascending:true}).limit(100);
  if(rulesError) throw rulesError;
  const rule=(rules||[]).find((item)=>
    (!item.category||item.category===input.category)&&(!item.source_system_id||item.source_system_id===input.sourceSystemId)
  );
  if(rule?.assigned_membership_id){
    const {data}=await admin.from("organization_memberships").select("id").eq("organization_id",input.organizationId)
      .eq("id",rule.assigned_membership_id).eq("status","active").maybeSingle();
    if(data?.id){
      const {data:pref}=await admin.from("organization_member_notification_preferences").select("metadata,notify_whatsapp_handoffs").eq("organization_id",input.organizationId).eq("membership_id",String(data.id)).maybeSingle();
      if((pref?.metadata as Record<string,unknown>|null)?.supervisor===true) return {
        membershipId:String(data.id),
        notifyWhatsApp:rule.notify_whatsapp!==false && pref?.notify_whatsapp_handoffs!==false,
        notifyDashboard:rule.notify_dashboard!==false,
        destinationPhone:null,source:"assignment_rule",
      };
    }
  }

  if(input.sourceAgentId){
    const {data:agent}=await admin.from("agents").select("human_handoff_destination")
      .eq("organization_id",input.organizationId).eq("id",input.sourceAgentId).maybeSingle();
    const rawDestination=agent?.human_handoff_destination;
    const destination=rec(rawDestination);
    const destinationPhone=phone(destination.phone||destination.whatsapp_phone||destination.whatsappPhone||destination.number||destination.destination||rawDestination);
    const membershipId=str(destination.membership_id||destination.membershipId||destination.assigned_membership_id);
    if(membershipId){
      const {data}=await admin.from("organization_memberships").select("id").eq("organization_id",input.organizationId)
        .eq("id",membershipId).eq("status","active").maybeSingle();
      if(data?.id){
        const {data:pref}=await admin.from("organization_member_notification_preferences").select("metadata,notify_whatsapp_handoffs").eq("organization_id",input.organizationId).eq("membership_id",membershipId).maybeSingle();
        if((pref?.metadata as Record<string,unknown>|null)?.supervisor===true) return {membershipId:String(data.id),destinationPhone:null,notifyWhatsApp:pref?.notify_whatsapp_handoffs!==false,notifyDashboard:true,source:"agent_destination"};
      }
    }
    if(destinationPhone){
      // A configured team phone is a notification route, not an assignee. If
      // the tenant has exactly one active Owner, assign the handoff to that
      // tenant-local membership while retaining the configured team phone.
      const {data:ownerRole,error:ownerRoleError}=await admin.from("roles").select("id")
        .eq("organization_id",input.organizationId).eq("slug","owner").maybeSingle();
      if(ownerRoleError) throw ownerRoleError;
      if(ownerRole?.id){
        const {data:ownerLinks,error:ownerLinksError}=await admin.from("membership_roles").select("membership_id")
          .eq("role_id",ownerRole.id);
        if(ownerLinksError) throw ownerLinksError;
        const ownerIds=[...new Set((ownerLinks||[]).map((link)=>String(link.membership_id||"")).filter(Boolean))];
        if(ownerIds.length>0){
          const {data:activeOwners,error:activeOwnersError}=await admin.from("organization_memberships").select("id")
            .eq("organization_id",input.organizationId).eq("status","active").in("id",ownerIds);
          if(activeOwnersError) throw activeOwnersError;
          if(activeOwners?.length===1) return {membershipId:String(activeOwners[0].id),destinationPhone,notifyWhatsApp:true,notifyDashboard:true,source:"organization_owner_fallback"};
        }
      }
      return {membershipId:null,destinationPhone,notifyWhatsApp:true,notifyDashboard:true,source:"agent_destination_phone"};
    }
  }

  return {membershipId:null,destinationPhone:null,notifyWhatsApp:false,notifyDashboard:true,source:"unassigned_queue"};
}

async function notifyHandoffAssignee(input:{
  organizationId:string; handoffId:string; conversationId:string; membershipId:string|null; destinationPhone?:string|null; sourceAgentId?:string|null; customerName:string; customerPhone?:string|null; stageName:string|null;
  summary:string; nextAction:string|null; notifyWhatsApp:boolean; notifyDashboard:boolean;
}){
  const admin=createAdminClient();
  const now=new Date().toISOString();
  if(input.notifyDashboard&&input.membershipId){
    await admin.from("handoff_notifications").insert({
      organization_id:input.organizationId,handoff_id:input.handoffId,membership_id:input.membershipId,
      channel:"dashboard",status:"sent",sent_at:now,
      metadata:{customer_name:input.customerName,customer_phone:input.customerPhone||null,stage_name:input.stageName,next_action:input.nextAction},
    });
  }

  if(!input.notifyWhatsApp) return;
  let recipient=phone(input.destinationPhone);
  if(input.membershipId){
    const {data:pref,error:prefError}=await admin.from("organization_member_notification_preferences")
      .select("whatsapp_phone,notify_whatsapp_handoffs")
      .eq("organization_id",input.organizationId).eq("membership_id",input.membershipId).maybeSingle();
    if(prefError) throw prefError;
    // The member preference controls personal-number notifications. It must
    // not suppress the separately configured tenant team destination.
    if(pref?.notify_whatsapp_handoffs===false) recipient=phone(input.destinationPhone);
    else recipient=phone(pref?.whatsapp_phone)||recipient;
    if(!recipient) return;
  }
  if(!recipient) return;

  const notificationMetadata={customer_name:input.customerName,customer_phone:input.customerPhone||null,stage_name:input.stageName,next_action:input.nextAction,
    handoff_reason:input.summary,conversation_summary:input.summary,destination_source:input.membershipId?"membership":"agent_configuration",source_agent_id:input.sourceAgentId||null};
  const {data:notification,error:notificationError}=await admin.from("handoff_notifications").insert({
    organization_id:input.organizationId,handoff_id:input.handoffId,membership_id:input.membershipId,
    channel:"whatsapp",recipient,status:"pending",
    metadata:notificationMetadata,
  }).select("id").single();
  if(notificationError) throw notificationError;
  const notificationId=String(notification.id);

  try{
    const result=await sendWhatsAppMessage({
      organizationId:input.organizationId,
      to:recipient,
      text:`New customer handoff: ${input.customerName}\nCustomer WhatsApp: ${input.customerPhone||"Not recorded"}\nStage: ${input.stageName||"Not set"}\nSummary: ${input.summary}\nNext action: ${input.nextAction||"Review customer conversation"}`,
      deliveryMode:"direct",
      recipientType:"internal_staff",
    });
    await admin.from("handoff_notifications").update({
      status:"sent",provider_message_id:result.providerMessageId||null,sent_at:new Date().toISOString(),error_message:null,error_code:null,
    }).eq("organization_id",input.organizationId).eq("id",notificationId);
  }catch(error){
    const failure=handoffSendFailure(error);
    if(failure.errorCode==="131047"){
      const {error:updateError}=await admin.from("handoff_notifications").update({
        status:"failed",error_code:failure.errorCode,error_message:failure.errorMessage,
      }).eq("organization_id",input.organizationId).eq("id",notificationId).eq("status","pending");
      if(updateError) throw updateError;
      try{
        await sendApprovedHandoffTemplateFallback({admin,organizationId:input.organizationId,handoffId:input.handoffId,notificationId,recipient,metadata:notificationMetadata,expectedStatus:"failed"});
      }catch(fallbackError){
        await admin.from("handoff_notifications").update({
          error_message:"The 24-hour text was rejected and the approved staff template fallback could not be verified. Check delivery manually.",
        }).eq("organization_id",input.organizationId).eq("id",notificationId).eq("status","failed");
        console.warn("[human-handoff] template fallback could not be verified",{organizationId:input.organizationId,notificationId,errorType:fallbackError instanceof Error?fallbackError.name:"unknown"});
      }
      return;
    }
    await admin.from("handoff_notifications").update({
      status:failure.status,error_code:failure.errorCode,error_message:failure.errorMessage,
    }).eq("organization_id",input.organizationId).eq("id",notificationId);
  }
}



/**
 * Keep handoff notification state aligned with signed provider callbacks.
 * Provider acceptance is not proof of delivery, and only provider-confirmed
 * failure codes can enable the explicit operator retry flow.
 */
export async function syncHandoffNotificationStatus(input:{
  organizationId:string;
  providerMessageId:string;
  status:"sent"|"delivered"|"read"|"failed";
  errorCode?:string|null;
  errorMessage?:string|null;
}){
  const admin=createAdminClient();
  const {data:notification,error}=await admin.rpc("apply_handoff_notification_receipt",{
    p_organization_id:input.organizationId,
    p_provider_message_id:input.providerMessageId,
    p_status:input.status,
    p_error_message:input.errorMessage||null,
    p_error_code:input.errorCode||null,
  });
  if(error) throw error;
  const receipt=parseHandoffNotificationReceipt(notification as unknown);
  if(!receipt) return false;
  if(receipt.organizationId!==input.organizationId) throw new Error("Handoff receipt organization did not match the requested tenant.");
  if(!receipt.applied) return true;

  const metadata=receipt.metadata;
  if(input.status!=="failed") return true;

  const failureMessage=str(input.errorMessage)||`WhatsApp notification failed${input.errorCode?` (${input.errorCode})`:""}.`;
  const markFailed=async(message:string,extra:Record<string,unknown>={})=>{
    const {error:updateError}=await admin.from("handoff_notifications").update({
      error_message:message.slice(0,2000),metadata:{...metadata,...extra},
    }).eq("organization_id",receipt.organizationId).eq("id",receipt.notificationId).eq("status","failed").eq("provider_message_id",input.providerMessageId);
    if(updateError) throw updateError;
  };

  // Retry only the known 24-hour-window failure, and only once. The tenant's
  // approved human_handoff_staff template is the compliant recovery route.
  if(input.errorCode!=="131047"||metadata.fallback_template_attempted===true){
    await markFailed(failureMessage);
    return true;
  }

  const recipient=phone(receipt.recipient);
  if(!recipient){await markFailed("The approved staff template could not be sent because its destination is missing.",{fallback_template_attempted:true,fallback_template_failed:true});return true;}
  await sendApprovedHandoffTemplateFallback({
    admin,organizationId:receipt.organizationId,handoffId:receipt.handoffId,notificationId:receipt.notificationId,
    recipient,metadata,providerMessageId:input.providerMessageId,expectedStatus:"failed",
  });
  return true;
}

type HandoffNotificationReceipt={
  applied:boolean;status:string;notificationId:string;organizationId:string;handoffId:string;
  recipient:string|null;metadata:Record<string,unknown>;
};
function parseHandoffNotificationReceipt(value:unknown):HandoffNotificationReceipt|null{
  if(!value||typeof value!=="object"||Array.isArray(value)) throw new Error("Handoff receipt RPC returned a non-object payload.");
  const row=value as Record<string,unknown>;
  if(typeof row.applied!=="boolean"||typeof row.status!=="string") throw new Error("Handoff receipt RPC returned an invalid status payload.");
  if(row.applied===false&&!Object.prototype.hasOwnProperty.call(row,"notificationId")){
    if(row.status==="unmatched"||row.status==="ambiguous") return null;
    throw new Error("Handoff receipt RPC omitted the notification identity.");
  }
  if(typeof row.notificationId!=="string"||typeof row.organizationId!=="string"||typeof row.handoffId!=="string"){
    throw new Error("Handoff receipt RPC omitted tenant-bound identifiers.");
  }
  if(row.recipient!==null&&typeof row.recipient!=="string") throw new Error("Handoff receipt RPC returned an invalid recipient.");
  if(row.metadata!==null&&(!row.metadata||typeof row.metadata!=="object"||Array.isArray(row.metadata))){
    throw new Error("Handoff receipt RPC returned invalid metadata.");
  }
  return {applied:row.applied,status:row.status,notificationId:row.notificationId,organizationId:row.organizationId,
    handoffId:row.handoffId,recipient:row.recipient as string|null,metadata:rec(row.metadata)};
}

export type HumanHandoffRow={
  id:string; customer_id:string; conversation_id:string; reason:string; category:string; priority:string; status:string;
  assigned_membership_id?:string|null; claimed_by_membership_id?:string|null; sla_due_at?:string|null;
  conversation_summary?:string|null; stage_id_at_handoff?:string|null; next_action?:string|null; outcome?:string|null;
  follow_up_required?:boolean; follow_up_due_at?:string|null; follow_up_status?:string|null; notified_at?:string|null;
  customer_name?:string|null; stage_name?:string|null; assigned_to_email?:string|null;
  metadata?:Record<string,unknown>|null;
  whatsapp_notification_status?:string|null; whatsapp_notification_error?:string|null;
  whatsapp_notification_id?:string|null; whatsapp_notification_error_code?:string|null;
  whatsapp_notification_retry_count?:number; whatsapp_notification_fallback_attempted?:boolean;
  created_at:string; updated_at:string; resolution_summary?:string|null;
};
export type OperationApprovalRow={
  id:string; approval_type:string; title:string; description?:string|null; risk_level:string; status:string;
  requested_by_type:string; requested_by_id?:string|null; subject_type?:string|null; subject_id?:string|null;
  action_key:string; preview?:Record<string,unknown>|null; assigned_membership_id?:string|null;
  requested_at:string; expires_at?:string|null; decided_at?:string|null;
};

export async function listHumanOperations(session:ClientSession){
  const access=await getOrganizationAccessContext(session.organizationId,session.userId);
  const admin=createAdminClient();
  const canHandoffs=access.permissions.has("handoffs.view")||access.permissions.has("handoffs.manage");
  const canApprovals=access.permissions.has("approvals.view")||access.permissions.has("approvals.manage");
  const [handoffsResult,approvalsResult,members]=await Promise.all([
    canHandoffs
      ? admin.from("human_handoffs").select("id,customer_id,conversation_id,reason,category,priority,status,assigned_membership_id,claimed_by_membership_id,sla_due_at,conversation_summary,stage_id_at_handoff,next_action,outcome,follow_up_required,follow_up_due_at,follow_up_status,notified_at,metadata,created_at,updated_at,resolution_summary").eq("organization_id",session.organizationId).not("status","in",'(resolved,closed)').order("created_at",{ascending:false}).limit(100)
      : Promise.resolve({data:[],error:null}),
    canApprovals
      ? admin.from("operation_approvals").select("id,approval_type,title,description,risk_level,status,requested_by_type,requested_by_id,subject_type,subject_id,action_key,preview,assigned_membership_id,requested_at,expires_at,decided_at").eq("organization_id",session.organizationId).eq("status","pending").order("requested_at",{ascending:false}).limit(100)
      : Promise.resolve({data:[],error:null}),
    canHandoffs ? listOrganizationMembers(session.organizationId,session.userId).catch(()=>[]) : Promise.resolve([]),
  ]);
  if(handoffsResult.error) throw handoffsResult.error;
  if(approvalsResult.error) throw approvalsResult.error;
  const handoffRows=(handoffsResult.data||[]) as HumanHandoffRow[];
  const customerIds=[...new Set(handoffRows.map((item)=>item.customer_id).filter(Boolean))];
  const stageIds=[...new Set(handoffRows.map((item)=>item.stage_id_at_handoff).filter(Boolean))] as string[];
  const [customersResult,stagesResult,notificationsResult]=await Promise.all([
    customerIds.length
      ? admin.from("crm_customers").select("id,full_name,company_name").eq("organization_id",session.organizationId).in("id",customerIds)
      : Promise.resolve({data:[],error:null}),
    stageIds.length
      ? admin.from("organization_customer_stages").select("id,name").eq("organization_id",session.organizationId).in("id",stageIds)
      : Promise.resolve({data:[],error:null}),
    handoffRows.length
      ? admin.from("handoff_notifications").select("id,handoff_id,status,error_code,error_message,retry_count,metadata,created_at").eq("organization_id",session.organizationId).eq("channel","whatsapp").in("handoff_id",handoffRows.map((item)=>item.id)).order("created_at",{ascending:false}).limit(200)
      : Promise.resolve({data:[],error:null}),
  ]);
  if(customersResult.error) throw customersResult.error;
  if(stagesResult.error) throw stagesResult.error;
  if(notificationsResult.error) throw notificationsResult.error;
  const customerNameById=new Map((customersResult.data||[]).map((row)=>[row.id,String(row.full_name||row.company_name||"Customer")]));
  const stageNameById=new Map((stagesResult.data||[]).map((row)=>[row.id,String(row.name||"")]));
  const notificationByHandoff=new Map<string,{id:string;status:string;error_code:string|null;error_message:string|null;retry_count:number;fallback_template_attempted:boolean}>();
  for(const notification of notificationsResult.data||[]){
    if(!notificationByHandoff.has(String(notification.handoff_id))){
      notificationByHandoff.set(String(notification.handoff_id),{id:String(notification.id),status:String(notification.status||"unknown"),error_code:notification.error_code?String(notification.error_code):null,error_message:notification.error_message?String(notification.error_message):null,retry_count:Number(notification.retry_count||0),fallback_template_attempted:rec(notification.metadata).fallback_template_attempted===true});
    }
  }
  const memberEmailById=new Map(members.map((member)=>[member.id,member.email||null]));
  const handoffs=handoffRows.map((item)=>({
    ...item,
    customer_name:customerNameById.get(item.customer_id)||"Customer",
    stage_name:item.stage_id_at_handoff?stageNameById.get(item.stage_id_at_handoff)||null:null,
    assigned_to_email:item.assigned_membership_id?memberEmailById.get(item.assigned_membership_id)||null:null,
    whatsapp_notification_status:notificationByHandoff.get(item.id)?.status||null,
    whatsapp_notification_id:notificationByHandoff.get(item.id)?.id||null,
    whatsapp_notification_error_code:notificationByHandoff.get(item.id)?.error_code||null,
    whatsapp_notification_error:notificationByHandoff.get(item.id)?.error_message||null,
    whatsapp_notification_retry_count:notificationByHandoff.get(item.id)?.retry_count||0,
    whatsapp_notification_fallback_attempted:notificationByHandoff.get(item.id)?.fallback_template_attempted||false,
  }));

  return {
    handoffs,
    approvals:(approvalsResult.data||[]) as OperationApprovalRow[],
    members,
    permissions:[...access.permissions],
    membershipId:access.membershipId,
  };
}

export async function claimHumanHandoff(session:ClientSession,handoffId:string){
  const access=await getOrganizationAccessContext(session.organizationId,session.userId);
  assertAnyOrganizationPermission(access,["handoffs.view","handoffs.manage"]);
  const admin=createAdminClient();
  const {data:handoff,error}=await admin.from("human_handoffs").select("*").eq("organization_id",session.organizationId).eq("id",handoffId).maybeSingle();
  if(error) throw error;
  if(!handoff) throw new Error("Handoff not found.");
  if(["resolved","closed"].includes(handoff.status)) throw new Error("Handoff is already closed.");
  if(handoff.assigned_membership_id&&handoff.assigned_membership_id!==access.membershipId&&!access.permissions.has("handoffs.manage")){
    throw new Error("This handoff is assigned to another team member.");
  }
  if(handoff.claimed_by_membership_id&&handoff.claimed_by_membership_id!==access.membershipId){
    throw new Error("This handoff is already claimed by another team member.");
  }
  let claimQuery=admin.from("human_handoffs").update({
    assigned_membership_id:handoff.assigned_membership_id||access.membershipId,
    claimed_by_membership_id:access.membershipId,status:"in_progress",
    claimed_at:handoff.claimed_at||new Date().toISOString(),updated_at:new Date().toISOString(),
  }).eq("organization_id",session.organizationId).eq("id",handoffId).not("status","in",'(resolved,closed)')
    .or(`claimed_by_membership_id.is.null,claimed_by_membership_id.eq.${access.membershipId}`);
  if(!access.permissions.has("handoffs.manage")){
    claimQuery=claimQuery.or(`assigned_membership_id.is.null,assigned_membership_id.eq.${access.membershipId}`);
  }
  const {data,error:updateError}=await claimQuery.select().maybeSingle();
  if(updateError) throw updateError;
  if(!data) throw new Error("Handoff was claimed, reassigned, or closed by another operator.");
  // Claiming a handoff is an internal ownership action only. It never opens a human chat inside Maia.
  return data;
}

export async function assignHumanHandoff(session:ClientSession,handoffId:string,membershipId:string){
  const access=await getOrganizationAccessContext(session.organizationId,session.userId);
  assertAnyOrganizationPermission(access,["handoffs.manage"]);
  const admin=createAdminClient();
  const {data:member,error:memberError}=await admin.from("organization_memberships").select("id").eq("organization_id",session.organizationId).eq("id",membershipId).eq("status","active").maybeSingle();
  if(memberError) throw memberError;
  if(!member) throw new Error("Assignee must be an active member of this organization.");
  const {data,error}=await admin.from("human_handoffs").update({
    assigned_membership_id:membershipId,claimed_by_membership_id:null,status:"assigned",updated_at:new Date().toISOString(),
  }).eq("organization_id",session.organizationId).eq("id",handoffId).not("status","in",'(resolved,closed)').select().maybeSingle();
  if(error) throw error;
  if(!data) throw new Error("Handoff could not be assigned.");
  const {data:customer}=await admin.from("crm_customers").select("full_name,company_name,phone,current_stage_id")
    .eq("organization_id",session.organizationId).eq("id",data.customer_id).maybeSingle();
  let stageName:string|null=null;
  if(customer?.current_stage_id){
    const {data:stage}=await admin.from("organization_customer_stages").select("name")
      .eq("organization_id",session.organizationId).eq("id",customer.current_stage_id).maybeSingle();
    stageName=stage?.name||null;
  }
  await notifyHandoffAssignee({
    organizationId:session.organizationId,
    handoffId,
    conversationId:String(data.conversation_id),
    membershipId,
    customerName:String(customer?.full_name||customer?.company_name||"Customer"),
    customerPhone:phone(customer?.phone),
    stageName,
    summary:String(data.conversation_summary||data.reason||"Review customer conversation"),
    nextAction:data.next_action||null,
    notifyWhatsApp:true,
    notifyDashboard:true,
  }).catch(()=>undefined);
  return data;
}

export async function resolveHumanHandoff(session:ClientSession,handoffId:string,resolution:string,resumeAi:boolean,options:{outcome?:string|null;nextAction?:string|null;stageId?:string|null;followUpRequired?:boolean;followUpMinutes?:number|null}={}){
  const access=await getOrganizationAccessContext(session.organizationId,session.userId);
  const admin=createAdminClient();
  const {data:handoff,error}=await admin.from("human_handoffs").select("*").eq("organization_id",session.organizationId).eq("id",handoffId).maybeSingle();
  if(error) throw error;
  if(!handoff) throw new Error("Handoff not found.");
  if(["resolved","closed"].includes(handoff.status)) throw new Error("Handoff is already closed.");
  const owns=handoff.assigned_membership_id===access.membershipId||handoff.claimed_by_membership_id===access.membershipId;
  if(!owns&&!access.permissions.has("handoffs.manage")) throw new Error("Only the assignee, claimant, or handoff manager can resolve this handoff.");
  const now=new Date().toISOString();
  const followUpRequired=options.followUpRequired!==false;
  const followUpMinutes=Math.max(5,Math.min(10080,Number(options.followUpMinutes||720)));
  const followUpDueAt=followUpRequired?new Date(Date.now()+followUpMinutes*60_000).toISOString():null;
  const resolutionUpdate=admin.from("human_handoffs").update({
    status:"resolved",
    resolved_at:now,
    resolution_summary:resolution.trim()||null,
    outcome:str(options.outcome)||null,
    next_action:str(options.nextAction)||handoff.next_action||null,
    follow_up_required:followUpRequired,
    follow_up_due_at:followUpDueAt,
    follow_up_status:followUpRequired?"scheduled":"not_required",
    updated_at:now,
  }).eq("organization_id",session.organizationId).eq("id",handoffId).not("status","in",'(resolved,closed)');
  const ownedResolutionUpdate=access.permissions.has("handoffs.manage")
    ?resolutionUpdate
    :resolutionUpdate.or(`assigned_membership_id.eq.${access.membershipId},claimed_by_membership_id.eq.${access.membershipId}`);
  const {data,error:updateError}=await ownedResolutionUpdate.select().maybeSingle();
  if(updateError) throw updateError;
  if(!data) throw new Error("Handoff ownership changed or the handoff was resolved by another operator.");

  const {data:conversation}=await admin.from("crm_conversations").select("metadata").eq("organization_id",session.organizationId).eq("id",handoff.conversation_id).maybeSingle();
  const metadata={...((conversation?.metadata||{}) as Record<string,unknown>)};
  delete metadata.active_handoff_id;
  Object.assign(metadata,{ai_response_mode:resumeAi?"active":"stopped",last_resolved_handoff_id:handoffId});
  await admin.from("crm_conversations").update({
    status:resumeAi?"ai_active":"resolved",metadata,updated_at:now,
  }).eq("organization_id",session.organizationId).eq("id",handoff.conversation_id);

  if(str(options.stageId)){
    await callAdminRpc(admin,"update_customer_stage",{
      p_organization_id:session.organizationId,
      p_customer_id:handoff.customer_id,
      p_stage_id:str(options.stageId),
      p_changed_by_type:"human",
      p_changed_by_id:access.membershipId,
      p_reason:resolution.trim()||null,
      p_source:"handoff_resolution",
      p_metadata:{handoff_id:handoffId},
    });
  }

  if(followUpRequired&&followUpDueAt){
    await admin.from("crm_tasks").insert({
      organization_id:session.organizationId,
      customer_id:handoff.customer_id,
      task_type:"handoff_follow_up",
      title:"Post-handoff customer check-in",
      description:"Confirm the customer received the help they needed after human handoff.",
      status:"scheduled",
      due_at:followUpDueAt,
      metadata:{
        handoff_id:handoffId,
        conversation_id:handoff.conversation_id,
        next_action:str(options.nextAction)||handoff.next_action||null,
        source_system_id:handoff.source_system_id||null,
        channel:"whatsapp",
      },
    });
  }

  await callAdminRpc(admin,"add_customer_timeline_event",{
    p_organization_id:session.organizationId,p_customer_id:handoff.customer_id,
    p_event_type:"handoff.resolved",p_title:"Human handoff resolved",p_summary:resolution.trim()||null,
    p_channel:"internal",p_conversation_id:handoff.conversation_id,p_source_table:"human_handoffs",p_source_id:handoffId,
    p_correlation_id:handoff.correlation_id||null,p_actor_type:"human",p_actor_id:access.membershipId,
    p_metadata:{
      resume_ai:resumeAi,
      outcome:str(options.outcome)||null,
      next_action:str(options.nextAction)||handoff.next_action||null,
      follow_up_required:followUpRequired,
      follow_up_due_at:followUpDueAt,
    },p_occurred_at:now,
  });
  return data;
}

export async function decideOperationApproval(session:ClientSession,approvalId:string,decision:"approved"|"rejected",reason:string){
  const access=await getOrganizationAccessContext(session.organizationId,session.userId);
  assertAnyOrganizationPermission(access,["approvals.manage"]);
  const admin=createAdminClient();
  const {data:approval,error}=await admin.from("operation_approvals").select("*").eq("organization_id",session.organizationId).eq("id",approvalId).maybeSingle();
  if(error) throw error;
  if(!approval) throw new Error("Approval not found.");
  if(approval.status!=="pending") throw new Error("Approval is no longer pending.");
  if(approval.expires_at&&new Date(approval.expires_at).getTime()<=Date.now()) throw new Error("Approval request has expired.");
  if(approval.requested_by_type==="human"&&approval.requested_by_id===access.membershipId) throw new Error("Requester cannot self-approve.");
  const now=new Date().toISOString();
  const {data,error:updateError}=await admin.from("operation_approvals").update({
    status:decision,decided_by_membership_id:access.membershipId,decision_reason:reason.trim()||null,decided_at:now,updated_at:now,
  }).eq("organization_id",session.organizationId).eq("id",approvalId).eq("status","pending").select().maybeSingle();
  if(updateError) throw updateError;
  if(!data) throw new Error("Approval was already decided.");
  await admin.from("audit_logs").insert({
    organization_id:session.organizationId,action:`operation_approval.${decision}`,
    resource_type:"operation_approval",resource_id:approvalId,reason:reason.trim()||null,
    metadata:{membership_id:access.membershipId,action_key:approval.action_key,risk_level:approval.risk_level},
  });
  return data;
}


export async function createHandoffFromSystemEvent(event:{
  id:string;
  organizationId:string;
  customerId?:string|null;
  conversationId?:string|null;
  sourceSystemId:string;
  source?:string|null;
  correlationId:string;
  payload:Record<string,unknown>;
}){
  if(!event.customerId) throw new Error("handoff.requested requires customerId.");
  if(!event.conversationId) throw new Error("handoff.requested requires conversationId.");
  const admin=createAdminClient();
  const {data:existing,error:lookupError}=await admin.from("human_handoffs")
    .select("id,status,assigned_membership_id")
    .eq("organization_id",event.organizationId)
    .contains("metadata",{source_event_id:event.id})
    .limit(1)
    .maybeSingle();
  if(lookupError) throw lookupError;
  if(existing) return {handoffId:String(existing.id),status:String(existing.status),assignedMembershipId:existing.assigned_membership_id||null,duplicate:true};

  const payload=event.payload||{};
  const reason=str(payload.reason||payload.message)||"AI requested human assistance";
  const category=str(payload.category)||"general";
  const priorityRaw=str(payload.priority).toLowerCase()||"normal";
  const priority=["low","normal","high","critical"].includes(priorityRaw)?priorityRaw:"normal";
  const slaMinutes=Math.max(1,Math.min(10080,Number(payload.slaMinutes||payload.sla_minutes||60)));
  const sourceAgentId=str(event.source).startsWith("agent:")?str(event.source).slice("agent:".length):null;
  const summary=await deriveHandoffSummary(event.organizationId,event.conversationId,payload);
  const nextAction=str(payload.nextAction||payload.next_action)||null;
  const structured=structuredHandoff(payload);

  const {data:customer,error:customerError}=await admin.from("crm_customers")
    .select("full_name,company_name,phone,current_stage_id")
    .eq("organization_id",event.organizationId).eq("id",event.customerId).maybeSingle();
  if(customerError) throw customerError;

  let stageId=customer?.current_stage_id||null;
  const stageKey=str(payload.stageKey||payload.stage_key);
  if(stageKey){
    const {data:stage,error:stageError}=await admin.from("organization_customer_stages")
      .select("id,name")
      .eq("organization_id",event.organizationId).eq("key",stageKey).eq("status","active").maybeSingle();
    if(stageError) throw stageError;
    if(stage?.id){
      stageId=stage.id;
      await callAdminRpc(admin,"update_customer_stage",{
        p_organization_id:event.organizationId,
        p_customer_id:event.customerId,
        p_stage_id:stage.id,
        p_changed_by_type:"agent",
        p_changed_by_id:sourceAgentId,
        p_reason:reason,
        p_source:"handoff_request",
        p_metadata:{source_event_id:event.id},
      });
    }
  }

  let stageName:string|null=null;
  if(stageId){
    const {data:stage}=await admin.from("organization_customer_stages").select("name")
      .eq("organization_id",event.organizationId).eq("id",stageId).maybeSingle();
    stageName=stage?.name||null;
  }

  const assignment=await resolveHandoffAssignment({
    organizationId:event.organizationId,
    sourceSystemId:event.sourceSystemId,
    sourceAgentId,
    category,
    payload,
  });

  const {data,error}=await callAdminRpc(admin,"create_human_handoff",{
    p_organization_id:event.organizationId,
    p_customer_id:event.customerId,
    p_conversation_id:event.conversationId,
    p_reason:reason,
    p_category:category,
    p_priority:priority,
    p_source_system_id:event.sourceSystemId,
    p_source_agent_id:sourceAgentId,
    p_correlation_id:event.correlationId,
    p_sla_due_at:new Date(Date.now()+slaMinutes*60_000).toISOString(),
    p_created_by_type:"agent",
    p_created_by_id:sourceAgentId||event.sourceSystemId,
    p_metadata:{
      source_event_id:event.id,
      source:"system_event",
      assignment_source:assignment.source,
      payload,
      structured_handoff:structured,
    },
  });
  if(error) throw error;
  const handoffId=String(data);

  const updatePayload:Record<string,unknown>={
    conversation_summary:summary,
    stage_id_at_handoff:stageId,
    next_action:nextAction,
    assigned_membership_id:assignment.membershipId,
    status:assignment.membershipId?"assigned":"open",
    updated_at:new Date().toISOString(),
  };
  const {error:updateError}=await admin.from("human_handoffs").update(updatePayload)
    .eq("organization_id",event.organizationId).eq("id",handoffId);
  if(updateError) throw updateError;

  if(assignment.membershipId||assignment.destinationPhone){
    await notifyHandoffAssignee({
      organizationId:event.organizationId,
      handoffId,
      conversationId:event.conversationId,
      membershipId:assignment.membershipId,
      destinationPhone:assignment.destinationPhone,
      customerName:String(customer?.full_name||customer?.company_name||"Customer"),
      customerPhone:phone(customer?.phone),
      stageName,
      summary,
      nextAction,
      notifyWhatsApp:assignment.notifyWhatsApp,
      notifyDashboard:assignment.notifyDashboard,
    }).catch(()=>undefined);
    await admin.from("human_handoffs").update({notified_at:new Date().toISOString()})
      .eq("organization_id",event.organizationId).eq("id",handoffId);
  }

  return {
    handoffId,
    status:assignment.membershipId?"assigned":"open",
    assignedMembershipId:assignment.membershipId,
    stageId,
    stageName,
    summary,
    nextAction,
    structured,
    duplicate:false,
  };
}


export async function createHumanHandoffFromMaia(input:{
  organizationId:string;
  customerId:string;
  conversationId:string;
  sourceAgentId:string;
  reason:string;
  category?:string;
  priority?:string;
  summary?:string|null;
  nextAction?:string|null;
  assignedMembershipId?:string|null;
  correlationId?:string|null;
  relatedPropertyId?:string|null;
  propertyWorkflow?:boolean;
}){
  const admin=createAdminClient();
  const isLimitlessRealty=input.organizationId===LIMITLESS_REALTY_ORGANIZATION_ID;
  const category=str(input.category)||"general";
  const priorityRaw=str(input.priority).toLowerCase()||"normal";
  const priority=["low","normal","high","critical"].includes(priorityRaw)?priorityRaw:"normal";
  const payload:Record<string,unknown>={
    assignedMembershipId:input.assignedMembershipId||null,
  };
  const assignment=await resolveHandoffAssignment({
    organizationId:input.organizationId,
    sourceSystemId:null,
    sourceAgentId:input.sourceAgentId,
    category,
    payload,
  });
  if(isLimitlessRealty || input.propertyWorkflow === true){
    return createLimitlessHumanHandoff({
      admin,
      input,
      assignment,
      sendWhatsAppMessage,
    });
  }
  const summary=String(input.summary||input.reason||"Human assistance requested").slice(0,4000);
  const {data,error}=await callAdminRpc(admin,"create_human_handoff",{
    p_organization_id:input.organizationId,
    p_customer_id:input.customerId,
    p_conversation_id:input.conversationId,
    p_reason:str(input.reason).slice(0,1000),
    p_category:category,
    p_priority:priority,
    p_source_system_id:null,
    p_source_agent_id:input.sourceAgentId,
    p_correlation_id:input.correlationId||null,
    p_sla_due_at:new Date(Date.now()+60*60*1000).toISOString(),
    p_created_by_type:"agent",
    p_created_by_id:input.sourceAgentId,
    p_metadata:{
      source:"maia_runtime",
      assignment_source:assignment.source,
      structured_handoff:{
        customerIntent:str(input.reason)||null,
        keyPoints:[],
        customerQuestions:[],
        followUpRequired:true,
      },
    },
  });
  if(error) throw error;
  const handoffId=String(data);
  const {data:customer}=await admin.from("crm_customers").select("full_name,company_name,phone,current_stage_id")
    .eq("organization_id",input.organizationId).eq("id",input.customerId).maybeSingle();
  let stageName:string|null=null;
  if(customer?.current_stage_id){
    const {data:stage}=await admin.from("organization_customer_stages").select("name")
      .eq("organization_id",input.organizationId).eq("id",customer.current_stage_id).maybeSingle();
    stageName=stage?.name||null;
  }
  await admin.from("human_handoffs").update({
    conversation_summary:summary,
    stage_id_at_handoff:customer?.current_stage_id||null,
    next_action:str(input.nextAction)||null,
    assigned_membership_id:assignment.membershipId,
    status:assignment.membershipId?"assigned":"open",
    updated_at:new Date().toISOString(),
  }).eq("organization_id",input.organizationId).eq("id",handoffId);
  if(assignment.membershipId||assignment.destinationPhone){
    await notifyHandoffAssignee({
      organizationId:input.organizationId,
      handoffId,
      conversationId:input.conversationId,
      membershipId:assignment.membershipId,
      destinationPhone:assignment.destinationPhone,
      sourceAgentId:input.sourceAgentId,
      customerName:String(customer?.full_name||customer?.company_name||"Customer"),
      customerPhone:phone(customer?.phone),
      stageName,
      summary,
      nextAction:str(input.nextAction)||null,
      notifyWhatsApp:assignment.notifyWhatsApp,
      notifyDashboard:assignment.notifyDashboard,
    }).catch((error)=>loggerSafeHandoffError(error));
    await admin.from("human_handoffs").update({notified_at:new Date().toISOString()})
      .eq("organization_id",input.organizationId).eq("id",handoffId);
  }
  return {handoffId,status:assignment.membershipId?"assigned":"open",assignedMembershipId:assignment.membershipId,summary,nextAction:str(input.nextAction)||null};
}

function loggerSafeHandoffError(error:unknown){
  // Notification delivery must not roll back the canonical handoff record.
  return error;
}
