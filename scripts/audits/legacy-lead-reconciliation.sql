-- One read-only, count-only query. Bind $1 to the authorized organization UUID.
-- Do not pass candidates to resolve_crm_customer: it can mutate canonical profiles.
with
legacy as (
  select id, organization_id,
    public.normalize_customer_identifier('phone', phone) as phone,
    public.normalize_customer_identifier('email', email) as email
  from public.leads
  where organization_id = $1::uuid
),
customers as (
  select id, organization_id, status, phone, email from public.crm_customers
  where organization_id = $1::uuid
),
identifiers as (
  select i.* from public.customer_identifiers i
  join customers c on (c.organization_id, c.id) = (i.organization_id, i.customer_id)
  where i.organization_id = $1::uuid
),
aliases as (
  select l.id, i.customer_id, i.verified, c.status
  from legacy l
  join identifiers i on i.organization_id = l.organization_id
    and i.identifier_type = 'external' and i.normalized_value = 'legacy-lead:' || l.id::text
  join customers c on (c.organization_id, c.id) = (i.organization_id, i.customer_id)
),
contacts as (
  select id as customer_id, 'phone' as kind, public.normalize_customer_identifier('phone', phone) as value from customers
  union
  select id, 'email', public.normalize_customer_identifier('email', email) from customers
  union
  select customer_id, case when identifier_type = 'email' then 'email' else 'phone' end, normalized_value
  from identifiers where identifier_type in ('email', 'phone', 'whatsapp')
),
candidates as (
  select distinct l.id, c.customer_id from legacy l
  join contacts c on (c.kind = 'phone' and c.value = l.phone) or (c.kind = 'email' and c.value = l.email)
),
claims as (
  select id, customer_id from candidates
  union
  select id, customer_id from aliases
),
shared as (
  select customer_id from claims group by customer_id having count(*) > 1
),
classified as (
  select l.id,
    case
      when exists(select 1 from claims cl join shared s using(customer_id) where cl.id = l.id)
        or (select count(*) from claims cl where cl.id = l.id) > 1 then 'conflict_review'
      when a.status in ('blocked', 'archived') then 'excluded_customer'
      when a.customer_id is not null and a.verified then 'existing_verified_alias'
      when a.customer_id is not null then 'unverified_alias_review'
      when exists(select 1 from candidates c where c.id = l.id) then 'contact_only_review'
      else 'no_candidate'
    end as outcome
  from legacy l left join aliases a on a.id = l.id
)
select count(*)::integer as total,
  count(*) filter (where outcome = 'existing_verified_alias')::integer as existing_verified_alias,
  count(*) filter (where outcome = 'unverified_alias_review')::integer as unverified_alias_review,
  count(*) filter (where outcome = 'contact_only_review')::integer as contact_only_review,
  count(*) filter (where outcome = 'conflict_review')::integer as conflict_review,
  count(*) filter (where outcome = 'excluded_customer')::integer as excluded_customer,
  count(*) filter (where outcome = 'no_candidate')::integer as no_candidate
from classified;
