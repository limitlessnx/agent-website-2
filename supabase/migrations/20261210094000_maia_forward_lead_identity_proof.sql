-- Eligibility only. No write, replay, backfill, or changes to authorization.
create or replace function public.prove_maia_forward_lead_identity(
  p_organization_id uuid, p_agent_id uuid, p_inbound_id uuid,
  p_conversation_id uuid, p_customer_id uuid
) returns boolean
language sql stable security invoker set search_path = ''
as $$
  select exists (
    select 1
    from public.maia_inbound_events e
    join public.crm_conversations c
      on c.organization_id = e.organization_id and c.id = p_conversation_id
     and c.agent_id = e.agent_id and c.channel = 'whatsapp'
     and c.external_thread_id = e.external_conversation_id
    join public.crm_customers k
      on k.organization_id = c.organization_id and k.id = c.customer_id and k.id = p_customer_id
     and k.status = 'active'
     and k.external_key = 'whatsapp:' || e.customer_phone
     and k.metadata->>'created_by' = 'maia-whatsapp-runtime'
    join public.crm_messages m
      on m.organization_id = c.organization_id and m.conversation_id = c.id
     and m.external_message_id = 'whatsapp-inbound:' || e.external_event_id
     and m.metadata->>'maia_event_id' = e.id::text
     and m.metadata->>'provider' = 'meta_whatsapp'
     and m.direction = 'inbound' and m.sender_type = 'customer' and m.status = 'received'
    where e.organization_id = p_organization_id and e.agent_id = p_agent_id and e.id = p_inbound_id
      and e.channel = 'whatsapp' and e.provider = 'meta_whatsapp' and e.status = 'processing'
      and e.external_event_id like 'wamid.%'
      and length(e.external_event_id) > 6
      and e.customer_phone ~ '^[1-9][0-9]{6,14}$'
      and e.external_conversation_id = e.customer_phone
      and not exists (
        select 1 from public.customer_identity_conflicts f
        where f.organization_id = e.organization_id and f.status = 'open' and k.id = any(f.customer_ids)
      )
  )
$$;

revoke all on function public.prove_maia_forward_lead_identity(uuid,uuid,uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function public.prove_maia_forward_lead_identity(uuid,uuid,uuid,uuid,uuid) to service_role;
