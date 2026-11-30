/* eslint-disable @typescript-eslint/no-require-imports */
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const USER_A = '10000000-0000-4000-8000-000000000001';
const USER_B = '10000000-0000-4000-8000-000000000002';
const TEMPLATE = '20000000-0000-4000-8000-000000000001';
const retryMigration = fs.readFileSync('supabase/migrations/20261025211315_20261024141900_client_provisioning_retry_safe.sql', 'utf8');
const aclMigration = fs.readFileSync('supabase/migrations/20261024140349_workspace_provisioning_acl.sql', 'utf8');

async function database() {
  const db = new PGlite();
  await db.exec(`
    CREATE SCHEMA auth;
    CREATE ROLE anon NOLOGIN;
    CREATE ROLE authenticated NOLOGIN;
    CREATE ROLE service_role NOLOGIN BYPASSRLS;
    CREATE TABLE auth.users (id uuid PRIMARY KEY);
    INSERT INTO auth.users VALUES ('${USER_A}'), ('${USER_B}');

    CREATE TABLE public.organizations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, slug text NOT NULL UNIQUE,
      status text NOT NULL, metadata jsonb NOT NULL DEFAULT '{}'::jsonb, updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE public.branches (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL,
      name text NOT NULL, slug text NOT NULL, status text NOT NULL, UNIQUE (organization_id, slug)
    );
    CREATE TABLE public.roles (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL,
      name text NOT NULL, slug text NOT NULL, description text, is_system boolean NOT NULL
    );
    CREATE TABLE public.organization_memberships (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, branch_id uuid NOT NULL,
      user_id uuid NOT NULL, status text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (organization_id, user_id)
    );
    CREATE TABLE public.membership_roles (membership_id uuid NOT NULL, role_id uuid NOT NULL, PRIMARY KEY (membership_id, role_id));
    CREATE TABLE public.permissions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), permission_key text UNIQUE);
    CREATE TABLE public.role_permissions (role_id uuid NOT NULL, permission_id uuid NOT NULL, PRIMARY KEY (role_id, permission_id));
    CREATE TABLE public.agent_templates (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), slug text NOT NULL UNIQUE, status text NOT NULL);
    INSERT INTO public.agent_templates(id, slug, status) VALUES ('${TEMPLATE}', 'real-estate-starter', 'published');
    CREATE TABLE public.agent_families (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, template_id uuid NOT NULL,
      branch_id uuid NOT NULL, name text NOT NULL, slug text NOT NULL, description text, status text NOT NULL,
      UNIQUE (organization_id, slug)
    );
    CREATE TABLE public.projects (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, agent_family_id uuid NOT NULL,
      branch_id uuid NOT NULL, name text NOT NULL, slug text NOT NULL, description text, status text NOT NULL,
      UNIQUE (organization_id, slug)
    );
    CREATE TABLE public.audit_logs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL, branch_id uuid NOT NULL,
      actor_user_id uuid NOT NULL, action text NOT NULL, resource_type text NOT NULL,
      resource_id text, metadata jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE public.flux_credit_wallets (
      organization_id uuid PRIMARY KEY, plan_code text NOT NULL, monthly_allowance integer NOT NULL,
      balance integer NOT NULL, status text NOT NULL, metadata jsonb NOT NULL DEFAULT '{}'::jsonb
    );
    CREATE TABLE public.client_onboarding_profiles (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organization_id uuid NOT NULL UNIQUE,
      membership_id uuid NOT NULL, user_id uuid NOT NULL, status text NOT NULL, current_step integer NOT NULL,
      business_name text NOT NULL, industry text NOT NULL, business_email text,
      channels jsonb NOT NULL, whatsapp_preferences jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE FUNCTION public.slugify_identifier(value text) RETURNS text
      LANGUAGE sql IMMUTABLE AS $$ SELECT trim(both '-' from regexp_replace(lower(coalesce(value, '')), '[^a-z0-9]+', '-', 'g')) $$;

    CREATE FUNCTION public.provision_client_workspace(
      p_user_id uuid, p_organization_name text, p_organization_slug text DEFAULT NULL,
      p_industry_slug text DEFAULT NULL, p_business_email text DEFAULT NULL
    ) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'auth' AS $$
    DECLARE v_provisioned jsonb; v_org_id uuid; v_membership_id uuid;
    BEGIN
      IF nullif(trim(p_industry_slug), '') IS NULL THEN RAISE EXCEPTION 'industry_slug is required'; END IF;
      v_provisioned := public.provision_client_organization(p_user_id, p_organization_name, p_organization_slug, null, null);
      v_org_id := (v_provisioned ->> 'organization_id')::uuid;
      v_membership_id := (v_provisioned ->> 'membership_id')::uuid;
      UPDATE public.organizations SET metadata = coalesce(metadata, '{}'::jsonb) ||
        jsonb_build_object('industry_slug', trim(p_industry_slug), 'workspace_mode', 'free', 'onboarding_stage', 'workspace_created'),
        updated_at = now() WHERE id = v_org_id;
      INSERT INTO public.flux_credit_wallets(organization_id, plan_code, monthly_allowance, balance, status, metadata)
        VALUES(v_org_id, 'basic', 0, 0, 'paused', jsonb_build_object('workspace_mode','free','trial_available',true))
        ON CONFLICT(organization_id) DO NOTHING;
      INSERT INTO public.client_onboarding_profiles(organization_id,membership_id,user_id,status,current_step,business_name,industry,business_email,channels,whatsapp_preferences)
        VALUES(v_org_id,v_membership_id,p_user_id,'in_progress',1,trim(p_organization_name),trim(p_industry_slug),nullif(trim(p_business_email),''),'["WhatsApp"]'::jsonb,'{"connection_path":"need_help"}'::jsonb)
        ON CONFLICT(organization_id) DO UPDATE SET industry=excluded.industry,business_name=excluded.business_name,business_email=excluded.business_email,updated_at=now();
      RETURN v_provisioned || jsonb_build_object('industry_slug',trim(p_industry_slug),'workspace_mode','free','trial_started',false);
    END; $$;
    CREATE FUNCTION public.provision_trial_client_organization(p_user_id uuid,p_organization_name text,p_organization_slug text DEFAULT NULL,p_template_slug text DEFAULT NULL,p_agent_family_name text DEFAULT NULL)
      RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO 'public','auth' AS $$ SELECT '{}'::jsonb $$;
    GRANT EXECUTE ON FUNCTION public.provision_client_workspace(uuid,text,text,text,text) TO PUBLIC, anon, authenticated;
    GRANT EXECUTE ON FUNCTION public.provision_trial_client_organization(uuid,text,text,text,text) TO PUBLIC, anon, authenticated;
  `);
  await db.exec(retryMigration);
  await db.exec(aclMigration);
  await db.exec(fs.readFileSync('supabase/migrations/20261125195017_preserve_workspace_state_on_provisioning_retry.sql','utf8'));
  await db.exec(`
    ALTER TABLE branches ADD COLUMN metadata jsonb DEFAULT '{}', ADD COLUMN created_at timestamptz DEFAULT now();
    ALTER TABLE agent_families ALTER COLUMN template_id DROP NOT NULL;
    ALTER TABLE agent_families ADD COLUMN configuration jsonb DEFAULT '{}';
    ALTER TABLE projects ADD COLUMN metadata jsonb DEFAULT '{}';
    CREATE TABLE organization_templates(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text,slug text UNIQUE,industry text,description text,status text,modules jsonb,agents jsonb,workflows jsonb,knowledge_structure jsonb,integration_requirements jsonb,metadata jsonb DEFAULT '{}',created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());
    INSERT INTO organization_templates(name,slug,industry,status,modules,agents,workflows,knowledge_structure,integration_requirements) VALUES('Real Estate AI Suite','real-estate-ai-suite','Real Estate','active','["crm","properties"]','["ai_sales_agent","customer_support_agent","whatsapp_agent","lead_generation_agent"]','["lead_capture","lead_qualification","property_recommendation","inspection_booking","follow_up","campaign_sender","payment_reminder"]','["Properties","FAQs","Pricing","Installments","Policies","Developers","Inspection Guide","Sales Scripts"]','["openai","supabase","n8n","whatsapp"]');
    CREATE TABLE organization_template_assignments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid,template_id uuid,status text,metadata jsonb DEFAULT '{}',provisioned_at timestamptz,updated_at timestamptz DEFAULT now(),UNIQUE(organization_id,template_id));
    CREATE TABLE agents(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid,agent_family_id uuid,project_id uuid,branch_id uuid,name text,slug text,description text,system_prompt text,status text,configuration jsonb DEFAULT '{}',UNIQUE(project_id,slug));
    CREATE TABLE workflow_registry(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id text,project_id text,organization_uuid uuid,branch_id uuid,agent_family_id uuid,project_uuid uuid,workflow_key text,name text,description text,provider text,trigger_type text,environment text,status text,current_version int,timeout_seconds int,max_retries int,metadata jsonb DEFAULT '{}',UNIQUE(organization_id,workflow_key));
    CREATE TABLE knowledge_collections(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid,name text,slug text,description text,status text,metadata jsonb DEFAULT '{}',UNIQUE(organization_id,slug));
    CREATE TABLE organization_integrations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid,provider text,display_name text,status text,configuration jsonb DEFAULT '{}',health jsonb DEFAULT '{}',credential_reference text,UNIQUE(organization_id,provider));
  `);
  await db.exec(fs.readFileSync('supabase/migrations/'+fs.readdirSync('supabase/migrations').find(name=>name.endsWith('_real_estate_reference_template.sql')),'utf8'));
  return db;
}

module.exports={database,USER_A,USER_B};
