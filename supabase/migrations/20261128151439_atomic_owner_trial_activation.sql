-- Serialize direct trial activation and combine new workspace + trial provisioning.
begin;
do $$
declare routine regprocedure := 'public.start_fluxknight_basic_free_trial(uuid)'::regprocedure;
definition text;
grant_block text := $grant$
  -- A free workspace already owns a zero-balance wallet. Grant its first
  -- trial once, including an unexpired trial that never received its grant.
  if v_wallet.metadata->>'trial_available' = 'true'
     and v_wallet.balance = 0 and v_wallet.status = 'paused'
     and v_subscription.trial_ends_at > now()
     and not exists (select 1 from public.flux_credit_ledger where organization_id=target_organization_id
       and transaction_type='trial_grant' and credit_delta>0) then
    update public.flux_credit_wallets
    set balance = 250, monthly_allowance = 250, status = 'trialing',
        metadata = metadata || jsonb_build_object('trial_available', false),
        updated_at = now()
    where organization_id = target_organization_id
    returning * into v_wallet;
    insert into public.flux_credit_ledger (
      organization_id, wallet_organization_id, transaction_type, action_key,
      credit_delta, balance_after, source, customer_value_cents, reason
    ) values (
      target_organization_id, target_organization_id, 'trial_grant', 'cycle_grant',
      250, 250, 'system', 250, 'First Basic trial grant for a free workspace'
    );
  end if;

$grant$;
begin
 if (select md5(prosrc) from pg_proc where oid=routine) <> '969d9aac89dce6404ad2f8647bec8047' then
  raise exception 'Trial activation changed; reconcile source before migration';
 end if;
 definition := replace(pg_get_functiondef(routine), 'begin' || chr(10), 'begin' || chr(10) ||
  '  perform pg_advisory_xact_lock(hashtext(''fluxknight_basic_trial''), hashtext(target_organization_id::text));' || chr(10));
 definition := replace(definition, '  insert into public.audit_logs (', grant_block || '  insert into public.audit_logs (');
 definition := replace(definition, '    return jsonb_build_object(' || chr(10) || '      ''started'', false,' || chr(10) || '      ''reason'', ''trial_already_granted'',',
   grant_block || '    return jsonb_build_object(' || chr(10) || '      ''started'', false,' || chr(10) || '      ''reason'', ''trial_already_granted'',');
 execute definition;
end $$;

create or replace function public.provision_client_trial_workspace(
 p_user_id uuid, p_organization_name text, p_organization_slug text,
 p_industry_slug text, p_business_email text
) returns jsonb language plpgsql security invoker set search_path=public as $$
declare workspace jsonb; trial jsonb;
begin
 workspace := public.provision_client_workspace(p_user_id,p_organization_name,p_organization_slug,p_industry_slug,p_business_email);
 trial := public.start_fluxknight_basic_free_trial((workspace->>'organization_id')::uuid);
 return workspace || jsonb_build_object('trial',trial,'trial_started',coalesce((trial->>'started')::boolean,false));
end $$;
revoke all on function public.provision_client_trial_workspace(uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.provision_client_trial_workspace(uuid,text,text,text,text) to service_role;
commit;
