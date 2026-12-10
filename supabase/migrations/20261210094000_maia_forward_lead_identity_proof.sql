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
      and e.processing_started_at between statement_timestamp() - interval '5 minutes' and statement_timestamp()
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

-- Only new records may receive an alias. The two inserts commit or roll back together.
create or replace function public.create_verified_maia_legacy_lead(
  p_organization_id uuid, p_agent_id uuid, p_inbound_id uuid,
  p_conversation_id uuid, p_customer_id uuid, p_draft jsonb
) returns jsonb
language plpgsql volatile security invoker set search_path = ''
as $$
declare
  v_phone text;
  v_lead public.leads%rowtype;
  v_alias text;
begin
  select customer_phone into v_phone from public.maia_inbound_events
   where organization_id = p_organization_id and agent_id = p_agent_id and id = p_inbound_id for update;
  if v_phone is null then return jsonb_build_object('status','ineligible'); end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(p_organization_id::text), pg_catalog.hashtext(v_phone));
  perform 1 from public.crm_conversations where organization_id = p_organization_id and id = p_conversation_id for update;
  perform 1 from public.crm_customers where organization_id = p_organization_id and id = p_customer_id for update;
  if not public.prove_maia_forward_lead_identity(p_organization_id,p_agent_id,p_inbound_id,p_conversation_id,p_customer_id)
    or jsonb_typeof(p_draft) is distinct from 'object'
    or not coalesce(p_draft->>'phone' ~ '^[+0-9(). -]+$', false)
    or regexp_replace(p_draft->>'phone','[^0-9]','','g') is distinct from v_phone
  then return jsonb_build_object('status','ineligible'); end if;

  select l.* into v_lead
  from public.leads l join public.customer_identifiers i
    on i.organization_id = l.organization_id and i.identifier_type = 'external'
    and i.normalized_value = 'legacy-lead:' || l.id::text
  where l.organization_id = p_organization_id and l.phone = v_phone and i.customer_id = p_customer_id
    and i.verified and i.provider = 'meta_whatsapp'
    and i.metadata->>'source' = 'maia_forward_new_lead'
    and i.metadata->>'maia_inbound_id' = p_inbound_id::text;
  if found then
    return jsonb_build_object('status','reused','lead',jsonb_build_object(
      'id',v_lead.id,'name',v_lead.name,'phone',v_lead.phone,'status',v_lead.status,'created_at',v_lead.created_at));
  end if;

  if exists (
    select 1 from public.leads l where l.organization_id = p_organization_id and (
      regexp_replace(l.phone,'[^0-9]','','g') in (v_phone, '00' || v_phone)
      or (v_phone like '234%' and regexp_replace(l.phone,'[^0-9]','','g') = '0' || substr(v_phone,4))
    )
  ) then return jsonb_build_object('status','existing_unlinked'); end if;

  insert into public.leads(organization_id,name,phone,email,status,score,budget,source,property_interest,notes,conversation_log)
  values (p_organization_id,coalesce(nullif(left(btrim(p_draft->>'name'),160),''),'Limitless Realty prospect'),
    v_phone,nullif(left(p_draft->>'email',200),''),coalesce(nullif(left(p_draft->>'status',80),''),'new'),
    coalesce(nullif(left(p_draft->>'score',80),''),'unscored'),coalesce(left(p_draft->>'budget',80),''),
    'maia',nullif(left(p_draft->>'property_interest',500),''),nullif(left(p_draft->>'notes',4000),''),'[]'::jsonb)
  on conflict do nothing returning * into v_lead;
  if not found then return jsonb_build_object('status','existing_unlinked'); end if;
  if v_lead.organization_id <> p_organization_id or v_lead.phone is distinct from v_phone then
    raise exception 'Legacy lead did not preserve the verified scope';
  end if;
  v_alias := 'legacy-lead:' || v_lead.id::text;

  -- Never repair or repoint old aliases. A conflict aborts the whole transaction.
  insert into public.customer_identifiers(organization_id,customer_id,identifier_type,normalized_value,verified,provider,metadata)
  values (p_organization_id,p_customer_id,'external',v_alias,true,'meta_whatsapp',jsonb_build_object(
    'source','maia_forward_new_lead','maia_inbound_id',p_inbound_id,'conversation_id',p_conversation_id));
  return jsonb_build_object('status','created','lead',jsonb_build_object(
    'id',v_lead.id,'name',v_lead.name,'phone',v_lead.phone,'status',v_lead.status,'created_at',v_lead.created_at));
end
$$;

revoke all on function public.create_verified_maia_legacy_lead(uuid,uuid,uuid,uuid,uuid,jsonb) from public, anon, authenticated;
grant execute on function public.create_verified_maia_legacy_lead(uuid,uuid,uuid,uuid,uuid,jsonb) to service_role;
