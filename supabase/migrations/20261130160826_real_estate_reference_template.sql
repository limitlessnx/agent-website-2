-- Refuse unreviewed production function drift; allow a safe replay of this migration.
do $review$
begin
 if exists(select 1 from pg_proc where oid=to_regprocedure('public.provision_client_workspace(uuid,text,text,text,text)') and md5(prosrc) not in ('8eabd14a6815237ba5b36185fb9b074f','5047e57813dee8677bc88ebc0ec354a9')) then
   raise exception 'Workspace provisioner changed since reference-template review';
 end if;
 if exists(select 1 from pg_proc where oid=to_regprocedure('public.provision_organization_template(uuid,text,uuid)') and md5(prosrc) not in ('cffff7dc4a8606c1b3dc9be927a89d76','14a5d36fb19c50a05074e8ad5c10d646')) then
   raise exception 'Template provisioner changed since reference-template review';
 end if;
end $review$;

-- Reference feature configuration only: no customer, credential, pricing or live automation copies.
-- Limitless Realty is the reference implementation; every tenant owns its runtime and data.
update public.organization_templates set
  modules = (select jsonb_agg(value order by value) from (
    select distinct value from jsonb_array_elements_text(modules || '["crm","properties","estates","property_media","inspections","campaigns","followups","payments","installments","handoffs","knowledge","maia","leo","analytics","integrations"]'::jsonb)
  ) feature),
  metadata = coalesce(metadata,'{}'::jsonb) || '{"industry_slug":"real-estate","reference_organization_slug":"limitless-realty","reference_template_version":1,"customer_content_included":false,"activation_required":true,"tenant_owned_integrations":true}'::jsonb,
  updated_at = now()
where slug='real-estate-ai-suite' and status='active' and industry='Real Estate';
do $$begin
 if not exists(select 1 from public.organization_templates where slug='real-estate-ai-suite' and status='active' and industry='Real Estate') then
   raise exception 'The approved real-estate template is unavailable';
 end if;
end $$;

create or replace function public.provision_organization_template(
  p_organization_id uuid,
  p_template_slug text,
  p_actor_user_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  v_template public.organization_templates%rowtype;
  v_organization_slug text;
  v_assignment_id uuid;
  v_branch_id uuid;
  v_family_id uuid;
  v_project_id uuid;
  v_agent_id uuid;
  v_item text;
  v_name text;
  v_slug text;
  v_agents_created integer := 0;
  v_workflows_created integer := 0;
  v_collections_created integer := 0;
  v_integrations_created integer := 0;
begin
  select * into v_template
  from public.organization_templates
  where slug = p_template_slug and status = 'active'
  limit 1;

  if not found then
    raise exception 'Active organization template not found: %', p_template_slug;
  end if;

  select slug into v_organization_slug from public.organizations
  where id = p_organization_id and status = 'active' for update;
  if not found then raise exception 'Active organization not found'; end if;

  insert into public.organization_template_assignments (
    organization_id, template_id, status, metadata
  ) values (
    p_organization_id, v_template.id, 'provisioning',
    jsonb_build_object('template_slug', v_template.slug, 'started_at', now())
  )
  on conflict (organization_id, template_id) do update set
    status = 'provisioning',
    metadata = coalesce(public.organization_template_assignments.metadata, '{}'::jsonb) ||
      jsonb_build_object('template_slug', v_template.slug, 'started_at', now(), 'last_error', null),
    updated_at = now()
  returning id into v_assignment_id;

  select id into v_branch_id
  from public.branches
  where organization_id = p_organization_id
  order by created_at asc
  limit 1;

  if v_branch_id is null then
    insert into public.branches (organization_id, name, slug, status, metadata)
    values (p_organization_id, 'Main Branch', 'main', 'active', jsonb_build_object('provisioned_by', v_template.slug))
    returning id into v_branch_id;
  end if;

  v_name := v_template.name;
  v_slug := public.slugify_identifier(v_template.slug || '-workforce');

  select id into v_family_id
  from public.agent_families
  where organization_id = p_organization_id and slug = v_slug
  limit 1;

  if v_family_id is null then
    insert into public.agent_families (
      organization_id, branch_id, name, slug, description, status, configuration
    ) values (
      p_organization_id, v_branch_id, v_name, v_slug,
      coalesce(v_template.description, 'Provisioned Fluxknight AI workforce.'),
      'draft',
      jsonb_build_object('template_id', v_template.id, 'template_slug', v_template.slug, 'modules', v_template.modules)
    ) returning id into v_family_id;
  end if;

  select id into v_project_id
  from public.projects
  where organization_id = p_organization_id and agent_family_id = v_family_id and slug = 'platform-starter'
  limit 1;

  if v_project_id is null then
    insert into public.projects (
      organization_id, agent_family_id, branch_id, name, slug, description, status, metadata
    ) values (
      p_organization_id, v_family_id, v_branch_id, 'Platform Starter', 'platform-starter',
      'Starter project provisioned from an organization template.', 'draft',
      jsonb_build_object('template_id', v_template.id, 'template_slug', v_template.slug, 'modules', v_template.modules)
    ) returning id into v_project_id;
  end if;

  for v_item in select distinct value from jsonb_array_elements_text(v_template.agents)
  loop
    v_name := initcap(replace(v_item, '_', ' '));
    v_slug := public.slugify_identifier(v_name);

    select id into v_agent_id
    from public.agents
    where project_id = v_project_id and slug = v_slug
    limit 1;

    if v_agent_id is null then
      insert into public.agents (
        organization_id, agent_family_id, project_id, branch_id,
        name, slug, description, system_prompt, status, configuration
      ) values (
        p_organization_id, v_family_id, v_project_id, v_branch_id,
        v_name, v_slug,
        'Draft agent provisioned from the ' || v_template.name || ' template.',
        format('You are the %s for this organization. Use only approved organization knowledge, never guess, respect permissions, and escalate whenever human approval is required.', v_name),
        'draft',
        jsonb_build_object('agent_key', v_item, 'template_id', v_template.id, 'template_slug', v_template.slug)
      );
      v_agents_created := v_agents_created + 1;
    end if;
  end loop;

  for v_item in select distinct value from jsonb_array_elements_text(v_template.workflows)
  loop
    if exists(select 1 from public.workflow_registry where organization_uuid=p_organization_id and workflow_key=v_item) then continue; end if;
    insert into public.workflow_registry (
      organization_id, project_id, organization_uuid, branch_id, agent_family_id, project_uuid,
      workflow_key, name, description, provider, trigger_type, environment, status,
      current_version, timeout_seconds, max_retries, metadata
    ) values (
      v_organization_slug, 'platform-starter', p_organization_id, v_branch_id, v_family_id, v_project_id,
      v_item, initcap(replace(v_item, '_', ' ')),
      'Draft workflow provisioned from the ' || v_template.name || ' template.',
      'n8n', 'webhook', 'production', 'draft', 1, 60, 2,
      jsonb_build_object('template_id', v_template.id, 'template_slug', v_template.slug)
    )
    on conflict do nothing;
    if found then v_workflows_created := v_workflows_created + 1; end if;
  end loop;

  for v_item in select distinct value from jsonb_array_elements_text(v_template.knowledge_structure)
  loop
    insert into public.knowledge_collections (
      organization_id, name, slug, description, status, metadata
    ) values (
      p_organization_id, v_item, public.slugify_identifier(v_item),
      v_item || ' knowledge collection provisioned by Fluxknight.', 'active',
      jsonb_build_object('template_id', v_template.id, 'template_slug', v_template.slug)
    )
    on conflict (organization_id, slug) do nothing;
    if found then v_collections_created := v_collections_created + 1; end if;
  end loop;

  for v_item in select distinct value from jsonb_array_elements_text(v_template.integration_requirements)
  loop
    insert into public.organization_integrations (
      organization_id, provider, display_name, status, configuration, health
    ) values (
      p_organization_id, v_item, initcap(replace(v_item, '_', ' ')), 'disconnected',
      jsonb_build_object('required_by_template', true, 'template_slug', v_template.slug),
      jsonb_build_object('state', 'not_checked')
    )
    on conflict (organization_id, provider) do nothing;
    if found then v_integrations_created := v_integrations_created + 1; end if;
  end loop;

  update public.organization_template_assignments
  set status = 'active', provisioned_at = now(), updated_at = now(),
      metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
        'completed_at', now(),
        'branch_id', v_branch_id,
        'agent_family_id', v_family_id,
        'project_id', v_project_id,
        'agents_created', v_agents_created,
        'workflows_created', v_workflows_created,
        'knowledge_collections_created', v_collections_created,
        'integrations_created', v_integrations_created
      )
  where id = v_assignment_id;

  insert into public.audit_logs (
    organization_id, branch_id, actor_user_id, action, resource_type, resource_id, metadata
  ) values (
    p_organization_id, v_branch_id, p_actor_user_id,
    'organization.template_provisioned', 'organization_template_assignment', v_assignment_id::text,
    jsonb_build_object(
      'template_id', v_template.id,
      'template_slug', v_template.slug,
      'agent_family_id', v_family_id,
      'project_id', v_project_id,
      'agents_created', v_agents_created,
      'workflows_created', v_workflows_created,
      'knowledge_collections_created', v_collections_created,
      'integrations_created', v_integrations_created
    )
  );

  return jsonb_build_object(
    'ok', true,
    'assignment_id', v_assignment_id,
    'template_id', v_template.id,
    'template_slug', v_template.slug,
    'branch_id', v_branch_id,
    'agent_family_id', v_family_id,
    'project_id', v_project_id,
    'agents_created', v_agents_created,
    'workflows_created', v_workflows_created,
    'knowledge_collections_created', v_collections_created,
    'integrations_created', v_integrations_created
  );
exception when others then
  if v_assignment_id is not null then
    update public.organization_template_assignments
    set status = 'failed', updated_at = now(),
        metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('last_error', sqlerrm, 'failed_at', now())
    where id = v_assignment_id;
  end if;
  raise;
end;
$$;

revoke all on function public.provision_organization_template(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.provision_organization_template(uuid, text, uuid) to service_role;

comment on function public.provision_organization_template(uuid, text, uuid)
is 'Idempotently provisions an organization template into branches, agent assets, workflow records, knowledge collections, integrations and audit history.';

REVOKE EXECUTE ON FUNCTION public.provision_organization_template(uuid,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.provision_organization_template(uuid,text,uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.provision_client_workspace(p_user_id uuid, p_organization_name text, p_organization_slug text DEFAULT NULL::text, p_industry_slug text DEFAULT NULL::text, p_business_email text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'auth'
AS $function$
declare
  v_provisioned jsonb;
  v_org_id uuid;
  v_membership_id uuid;
  v_metadata jsonb;
  v_industry text;
begin
  if nullif(trim(p_industry_slug), '') is null then
    raise exception 'industry_slug is required';
  end if;

  v_provisioned := public.provision_client_organization(
    p_user_id,
    p_organization_name,
    p_organization_slug,
    null,
    null
  );

  v_org_id := (v_provisioned ->> 'organization_id')::uuid;
  v_membership_id := (v_provisioned ->> 'membership_id')::uuid;

  select metadata into v_metadata from public.organizations where id = v_org_id for update;
  select industry into v_industry from public.client_onboarding_profiles where organization_id = v_org_id;
  if coalesce(v_industry, v_metadata->>'industry_slug', trim(p_industry_slug)) <> trim(p_industry_slug) then
    raise exception 'Workspace industry already exists and cannot be changed by provisioning';
  end if;
  update public.organizations
  set metadata = jsonb_build_object(
      'industry_slug', trim(p_industry_slug),
      'workspace_mode', 'free',
      'onboarding_stage', 'workspace_created'
    ) || coalesce(metadata, '{}'::jsonb),
    updated_at = now()
  where id = v_org_id;

  insert into public.flux_credit_wallets (
    organization_id,
    plan_code,
    monthly_allowance,
    balance,
    status,
    metadata
  )
  values (
    v_org_id,
    'basic',
    0,
    0,
    'paused',
    jsonb_build_object('workspace_mode', 'free', 'trial_available', true)
  )
  on conflict (organization_id) do nothing;

  insert into public.client_onboarding_profiles (
    organization_id,
    membership_id,
    user_id,
    status,
    current_step,
    business_name,
    industry,
    business_email,
    channels,
    whatsapp_preferences
  )
  values (
    v_org_id,
    v_membership_id,
    p_user_id,
    'in_progress',
    1,
    trim(p_organization_name),
    trim(p_industry_slug),
    nullif(trim(p_business_email), ''),
    jsonb_build_array('WhatsApp'),
    jsonb_build_object('connection_path', 'need_help')
  )
  on conflict (organization_id) do nothing;

  -- Apply the shared reference configuration atomically; never clone a customer's records.
  if regexp_replace(lower(trim(p_industry_slug)), '[^a-z]', '', 'g') = 'realestate'
     and not exists (select 1 from public.organization_template_assignments a
       join public.organization_templates t on t.id=a.template_id
       where a.organization_id=v_org_id and t.slug='real-estate-ai-suite' and a.status='active') then
    perform public.provision_organization_template(v_org_id, 'real-estate-ai-suite', p_user_id);
  end if;

  return v_provisioned || jsonb_build_object(
    'industry_slug', trim(p_industry_slug),
    'workspace_mode', coalesce(v_metadata->>'workspace_mode', 'free'),
    'trial_started', coalesce((v_metadata->>'trial_started') = 'true', false)
  );
end;
$function$;
REVOKE EXECUTE ON FUNCTION public.provision_client_workspace(uuid,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.provision_client_workspace(uuid,text,text,text,text) TO service_role;
