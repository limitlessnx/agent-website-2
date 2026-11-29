-- Exact upload membership includes existing contacts without duplicating CRM records.
-- Dates, names, consent and suppression on existing contacts remain unchanged.
begin;
do $$ begin
 if (select md5(prosrc) from pg_proc where oid='public.gencouv_import_contacts(uuid,uuid,text,jsonb,uuid,boolean,text,text,text)'::regprocedure) is distinct from '49df663e0fe8a1f52c0904189e290870' then
  raise exception 'Gencouv import source changed; review before applying';
 end if;
end $$;
create or replace function public.gencouv_import_contacts(p_organization_id uuid,p_batch_id uuid,p_hash text,p_contacts jsonb,p_category_id uuid,p_consent boolean,p_consent_source text,p_filename text,p_actor text)
returns jsonb language plpgsql security invoker set search_path=public as $$
declare v_prior record;v_row jsonb;v_id uuid;v_new integer:=0;v_existing integer:=0;v_names_added integer:=0;v_name_rows integer:=0;v_email text;v_ids jsonb:='[]';v_result jsonb;
begin
  if p_organization_id<>'05737e03-f8f0-4202-8e9b-0a8982a1091c'::uuid or length(coalesce(p_actor,''))<3 or jsonb_array_length(p_contacts) not between 1 and 500 then raise exception 'Invalid import'; end if;
  if p_consent and length(btrim(coalesce(p_consent_source,'')))<8 then raise exception 'Document the actual permission source'; end if;
  perform pg_advisory_xact_lock(hashtext('gencouv_import'),hashtext(p_organization_id::text));
  select * into v_prior from public.gencouv_sync_runs where id=p_batch_id and organization_id=p_organization_id;
  if found then
    if v_prior.metadata->>'request_hash'<>p_hash then raise exception 'Import request ID already used'; end if;
    return v_prior.metadata->'result';
  end if;
  if p_category_id is not null and not exists(select 1 from public.crm_lead_categories where id=p_category_id and organization_id=p_organization_id) then raise exception 'Invalid category'; end if;
  insert into public.gencouv_sync_runs(id,organization_id,source,direction,status,records_read,metadata)
    values(p_batch_id,p_organization_id,'dashboard','inbound','running',jsonb_array_length(p_contacts),jsonb_build_object('import_kind','document_import','request_hash',p_hash,'filename',left(p_filename,180),'consent_confirmed',p_consent,'consent_source',case when p_consent then p_consent_source else null end,'confirmed_by',p_actor,'confirmed_at',now()));
  for v_row in select value from jsonb_array_elements(p_contacts) loop
    v_email:=lower(btrim(v_row->>'email'));
    if v_email is null or v_email!~'^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$' then raise exception 'Invalid email'; end if;
    select id into v_id from public.crm_customers where organization_id=p_organization_id and lower(btrim(email))=v_email limit 1;
    if found then
      v_existing:=v_existing+1;
      if nullif(btrim(v_row->>'full_name'),'') is not null then
        update public.crm_customers set full_name=left(btrim(v_row->>'full_name'),200),updated_at=now()
          where organization_id=p_organization_id and id=v_id and nullif(btrim(full_name),'') is null;
        get diagnostics v_name_rows=row_count;
        v_names_added:=v_names_added+v_name_rows;
      end if;
    else
      insert into public.crm_customers(organization_id,full_name,email,company_name,metadata)
        values(p_organization_id,nullif(v_row->>'full_name',''),v_email,nullif(v_row->>'company_name',''),jsonb_build_object('source','gencouv_document_import','import_batch_id',p_batch_id,'import_filename',left(p_filename,180),'marketing_consent',case when p_consent then 'granted' else 'unknown' end,'consent_source',case when p_consent then p_consent_source else null end,'consent_recorded_at',case when p_consent then now() else null end,'consent_recorded_by',case when p_consent then p_actor else null end,'imported_at',now())) returning id into v_id;
      v_new:=v_new+1;
    end if;
    v_ids:=v_ids||jsonb_build_array(v_id);
    if p_category_id is not null then insert into public.crm_customer_category_assignments(organization_id,customer_id,category_id) values(p_organization_id,v_id,p_category_id) on conflict do nothing; end if;
  end loop;
  v_result:=jsonb_build_object('imported',v_new,'already_saved',v_existing,'names_added',v_names_added,'failed',0,'batch_id',p_batch_id,'filename',left(p_filename,180),'uploaded_at',now(),'total',jsonb_array_length(p_contacts));
  update public.gencouv_sync_runs set status='completed',records_written=v_new,completed_at=now(),metadata=metadata||jsonb_build_object('contact_ids',v_ids,'result',v_result) where id=p_batch_id and organization_id=p_organization_id;
  insert into public.audit_logs(organization_id,action,resource_type,resource_id,metadata) values(p_organization_id,'gencouv.contacts_imported','gencouv_sync_run',p_batch_id::text,jsonb_build_object('actor_email',p_actor,'imported',v_new,'existing',v_existing,'names_added',v_names_added,'consent_confirmed_for_new_contacts',p_consent));
  return v_result;
end;
$$;
revoke all on function public.gencouv_import_contacts(uuid,uuid,text,jsonb,uuid,boolean,text,text,text) from public,anon,authenticated;
grant execute on function public.gencouv_import_contacts(uuid,uuid,text,jsonb,uuid,boolean,text,text,text) to service_role;
commit;
