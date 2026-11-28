-- Service-only initial subscription activation after authenticated provider verification.
begin;
create function public.activate_initial_flutterwave_checkout(
 target_checkout_session_id uuid, expected_organization_id uuid, verified_payment jsonb
) returns jsonb language plpgsql security invoker
set search_path=public set timezone='UTC' as $$
declare
 checkout public.checkout_sessions%rowtype;
 plan public.billing_plans%rowtype;
 subscription public.organization_subscriptions%rowtype;
 details jsonb; expected_amount numeric; activated_at timestamptz:=now();
begin
 if expected_organization_id is null then raise exception 'Organization is required'; end if;
 -- Serialize against both first-trial activation and another verified checkout.
 perform pg_advisory_xact_lock(hashtext('fluxknight_basic_trial'),hashtext(expected_organization_id::text));
 select * into checkout from public.checkout_sessions where id=target_checkout_session_id for update;
 if checkout.id is null or checkout.organization_id is distinct from expected_organization_id
    or checkout.billing_type is distinct from 'subscription' or checkout.provider is distinct from 'flutterwave' then
  raise exception 'Checkout does not belong to this organization';
 end if;
 if verified_payment->>'status' is distinct from 'successful'
    or verified_payment->>'tx_ref' is distinct from checkout.tx_ref
    or verified_payment->>'currency' is distinct from checkout.currency
    or lower(verified_payment->>'customer_email') is distinct from lower(checkout.customer_email)
    or coalesce((verified_payment->>'amount')::numeric,0)<checkout.amount
    or nullif(verified_payment->>'provider_subscription_id','') is null
    or nullif(verified_payment->>'provider_transaction_id','') is null then
  raise exception 'Verified payment does not match the checkout';
 end if;
 if checkout.provider_transaction_id is not null and checkout.provider_transaction_id is distinct from verified_payment->>'provider_transaction_id' then
  raise exception 'Checkout is already bound to another provider transaction';
 end if;
 perform pg_advisory_xact_lock(hashtext('flutterwave_subscription'),hashtext(verified_payment->>'provider_subscription_id'));
 perform pg_advisory_xact_lock(hashtext('flutterwave_transaction'),hashtext(verified_payment->>'provider_transaction_id'));
 if exists(select 1 from public.organization_subscriptions where provider='flutterwave'
   and provider_subscription_id=verified_payment->>'provider_subscription_id' and organization_id<>expected_organization_id)
   or exists(select 1 from public.checkout_sessions where provider='flutterwave'
   and provider_transaction_id=verified_payment->>'provider_transaction_id' and id<>checkout.id) then
  raise exception 'Provider receipt already belongs to another checkout or organization';
 end if;
 select * into plan from public.billing_plans where slug=checkout.plan_slug and status='active';
 if plan.id is null or plan.slug not in ('whatsapp-ai-starter','ai-call-receptionist','ai-front-desk-suite')
    or plan.metadata->>'public_catalog' is distinct from 'true'
    or plan.id::text is distinct from verified_payment->>'plan_id' then raise exception 'Billing plan is unavailable'; end if;
 expected_amount:=case when checkout.billing_region='NG' then plan.recurring_fee else (plan.metadata->'international'->>'recurring_fee')::numeric end;
 if checkout.currency is distinct from (case when checkout.billing_region='NG' then 'NGN' else 'USD' end)
    or expected_amount is null or expected_amount<>checkout.amount
    or (plan.metadata->'flutterwave_payment_plans'->>lower(checkout.currency)) is distinct from verified_payment->>'payment_plan_id' then
  raise exception 'Checkout currency, amount or recurring plan changed';
 end if;
 select * into subscription from public.organization_subscriptions
 where organization_id=expected_organization_id
 order by case when status in ('active','past_due','grace_period','suspended') then 0 else 1 end,updated_at desc limit 1 for update;
 if subscription.metadata->>'paid_checkout_session_id'=checkout.id::text then
  perform public.sync_flux_credit_wallet_from_subscription(subscription.id);
  return jsonb_build_object('upgraded',true,'alreadyApplied',true,'subscriptionId',subscription.id);
 end if;
 if subscription.status='cancelled' then subscription:=null; end if;
 if subscription.id is not null and not (
   (subscription.status='trialing' and subscription.metadata->>'trial_type' is not distinct from 'basic_free_trial')
   or (subscription.status='pending' and subscription.provider_subscription_id is null and subscription.metadata->>'paid_checkout_session_id' is null)
 ) then raise exception 'Existing paid subscription requires a reviewed plan change'; end if;
 details:=coalesce(subscription.metadata,'{}'::jsonb)||jsonb_build_object(
  'plan_code',verified_payment->>'plan_code','monthly_credits',(verified_payment->>'monthly_credits')::integer,
  'free_trial',false,'trial_converted',subscription.id is not null,
  'paid_checkout_session_id',checkout.id,'paid_tx_ref',checkout.tx_ref,
  'provider_transaction_id',verified_payment->>'provider_transaction_id',
  'provider_reference',verified_payment->>'provider_reference','provider_customer_email',checkout.customer_email,
  'flutterwave_payment_plan_id',verified_payment->>'payment_plan_id',
  'flutterwave_provider_subscription_id',verified_payment->>'provider_subscription_id',
  'billing_interval','monthly','billing_currency',checkout.currency,'paid_at',activated_at
 );
 if subscription.id is null then
  insert into public.organization_subscriptions(organization_id,plan_id,provider,provider_customer_id,provider_subscription_id,status,current_period_start,current_period_end,metadata)
  values(expected_organization_id,plan.id,'flutterwave',verified_payment->>'provider_customer_id',verified_payment->>'provider_subscription_id','active',activated_at,activated_at+interval '1 month',details)
  returning * into subscription;
 else
  update public.organization_subscriptions set plan_id=plan.id,provider='flutterwave',
   provider_customer_id=verified_payment->>'provider_customer_id',provider_subscription_id=verified_payment->>'provider_subscription_id',
   status='active',current_period_start=activated_at,current_period_end=activated_at+interval '1 month',
   trial_ends_at=null,grace_period_end=null,metadata=details,updated_at=activated_at
  where id=subscription.id returning * into subscription;
 end if;
 perform public.sync_flux_credit_wallet_from_subscription(subscription.id);
 update public.checkout_sessions set status='successful',provider_transaction_id=verified_payment->>'provider_transaction_id',
  provider_reference=verified_payment->>'provider_reference',paid_at=coalesce(paid_at,activated_at),updated_at=activated_at
 where id=checkout.id;
 insert into public.audit_logs(organization_id,action,resource_type,resource_id,metadata)
 values(expected_organization_id,'billing.subscription_activated','organization_subscription',subscription.id::text,
  jsonb_build_object('checkout_session_id',checkout.id,'billing_plan_id',plan.id,'currency',checkout.currency,'amount',checkout.amount));
 return jsonb_build_object('upgraded',true,'alreadyApplied',false,'subscriptionId',subscription.id);
end $$;
revoke all on function public.activate_initial_flutterwave_checkout(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.activate_initial_flutterwave_checkout(uuid,uuid,jsonb) to service_role;
commit;
