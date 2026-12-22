-- Practice uploads are available to approved Data Updaters in their own practice.
ALTER TABLE public.iq_memberships
 DROP CONSTRAINT iq_memberships_role_check,
 ADD CONSTRAINT iq_memberships_role_check CHECK (role IN ('practice_admin','data_updater','viewer'));

CREATE FUNCTION iq_private.iq_can_update_reports(p_practice uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO ''
AS $$
 SELECT iq_private.iq_can_access(p_practice, false) AND EXISTS (
   SELECT 1 FROM public.iq_memberships
   WHERE practice_id = p_practice AND user_id = auth.uid()
     AND status = 'approved' AND role IN ('practice_admin','data_updater')
 );
$$;
REVOKE ALL ON FUNCTION iq_private.iq_can_update_reports(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION iq_private.iq_set_member_data_role(p_practice uuid, p_user uuid, p_role text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
BEGIN
 IF NOT iq_private.iq_can_access(p_practice, true) OR p_user IS NOT DISTINCT FROM auth.uid() THEN
   RAISE EXCEPTION 'Practice administrator required' USING ERRCODE = '42501';
 END IF;
 IF p_role IS NULL OR p_role NOT IN ('viewer', 'data_updater') THEN
   RAISE EXCEPTION 'Invalid report access role' USING ERRCODE = '22023';
 END IF;
 UPDATE public.iq_memberships
 SET role = p_role
 WHERE practice_id = p_practice AND user_id = p_user
   AND status = 'approved' AND role IN ('viewer','data_updater');
 IF NOT FOUND THEN
   RAISE EXCEPTION 'An approved practice user is required' USING ERRCODE = '42501';
 END IF;
 INSERT INTO public.iq_audit(practice_id,actor,action)
 VALUES(p_practice,auth.uid(),CASE WHEN p_role='data_updater' THEN 'membership_data_updater' ELSE 'membership_viewer' END);
END;
$$;

CREATE FUNCTION public.iq_set_member_data_role(p_practice uuid, p_user uuid, p_role text)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path TO ''
AS $$ SELECT iq_private.iq_set_member_data_role($1,$2,$3); $$;

-- Append only the clinician labels extracted during import. Existing locum
-- assignments and the administrator-only clinician directory remain protected.
CREATE FUNCTION iq_private.iq_import_named_clinicians(p_practice uuid, p_rows jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
BEGIN
 IF NOT iq_private.iq_can_update_reports(p_practice) THEN
   RAISE EXCEPTION 'Report upload access required' USING ERRCODE = '42501';
 END IF;
 IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) > 10000 THEN
   RAISE EXCEPTION 'Invalid clinician import' USING ERRCODE = '22023';
 END IF;
 INSERT INTO public.iq_named_clinicians(practice_id,name,user_type)
 SELECT p_practice, btrim(r.name), btrim(r.user_type)
 FROM jsonb_to_recordset(p_rows) AS r(name text, user_type text)
 ON CONFLICT (practice_id,name,user_type) DO NOTHING;
END;
$$;

CREATE FUNCTION public.iq_import_named_clinicians(p_practice uuid, p_rows jsonb)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path TO ''
AS $$ SELECT iq_private.iq_import_named_clinicians($1,$2); $$;

REVOKE ALL ON FUNCTION
 iq_private.iq_set_member_data_role(uuid,uuid,text), public.iq_set_member_data_role(uuid,uuid,text),
 iq_private.iq_import_named_clinicians(uuid,jsonb), public.iq_import_named_clinicians(uuid,jsonb)
 FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
 iq_private.iq_set_member_data_role(uuid,uuid,text), public.iq_set_member_data_role(uuid,uuid,text),
 iq_private.iq_import_named_clinicians(uuid,jsonb), public.iq_import_named_clinicians(uuid,jsonb)
 TO authenticated;

CREATE OR REPLACE FUNCTION iq_private.iq_save_analytics_source(p_practice uuid, p_key text, p_kind text, p_name text, p_clinical timestamp with time zone, p_count integer, p_payload text, p_expected bigint)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare current_revision bigint; next_revision bigint;
begin
 if not iq_private.iq_can_update_reports(p_practice) then raise exception 'Report upload access required' using errcode='42501';end if;
 perform 1 from public.iq_practices where id=p_practice for update;
 select revision into current_revision from public.iq_analytics_sources where practice_id=p_practice and source_key=p_key;
 if coalesce(current_revision,0) is distinct from p_expected then raise exception 'Report changed. Refresh before uploading again.' using errcode='P0001';end if;
 if p_payload !~ '^[A-Za-z0-9+/]+={0,2}$' then raise exception 'Invalid compressed report';end if;
 if p_clinical is null or p_clinical>'2100-01-01' or p_clinical<'2000-01-01' then raise exception 'Invalid report date';end if;
 next_revision:=coalesce(current_revision,0)+1;
 insert into public.iq_analytics_sources(practice_id,source_key,kind,source_name,clinical_at,row_count,payload,imported_by,revision)
 values(p_practice,p_key,p_kind,trim(p_name),p_clinical,p_count,p_payload,auth.uid(),next_revision)
 on conflict(practice_id,source_key) do update set kind=excluded.kind,source_name=excluded.source_name,clinical_at=excluded.clinical_at,row_count=excluded.row_count,payload=excluded.payload,imported_by=excluded.imported_by,revision=excluded.revision,imported_at=now();
 insert into public.iq_audit(practice_id,actor,action) values(p_practice,auth.uid(),'analytics_report_saved');
 return next_revision;
end $function$;

CREATE OR REPLACE FUNCTION iq_private.iq_import_rh(p_practice uuid, p_tenant text, p_source text, p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_cutoff timestamp;v_added integer;v_skipped integer;v_first date;v_last date;v_latest timestamp;v_import uuid;
begin
 if not iq_private.iq_can_update_reports(p_practice) then raise exception 'Report upload access required' using errcode='42501'; end if;
 if not exists(select 1 from public.iq_practices where id=p_practice and tenant_name=p_tenant) then raise exception 'CSV tenant does not match the selected practice'; end if;
 if p_rows is null or jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)=0 or jsonb_array_length(p_rows)>100000 then raise exception 'Invalid import batch'; end if;
 if exists(select 1 from jsonb_array_elements(p_rows) r where
  (r->>'at') is null or (r->>'at') !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:00$'
  or (r->>'total') is null or (r->>'total') !~ '^[0-9]{1,6}$' or (r->>'total')::int<1
  or (r->>'other') is null or (r->>'other') !~ '^[0-9]{1,6}$' or (r->>'other')::int>(r->>'total')::int) then raise exception 'Invalid request timestamp or counts'; end if;
 -- Reject duplicate minute groups rather than accidentally double counting a malformed batch.
 if exists(select 1 from jsonb_array_elements(p_rows) r group by r->>'at' having count(*)>1) then raise exception 'Duplicate minute groups in import'; end if;
 insert into public.iq_rh_state(practice_id) values(p_practice) on conflict do nothing;
 select latest_request into v_cutoff from public.iq_rh_state where practice_id=p_practice for update;
 select coalesce(sum((r->>'total')::int) filter(where v_cutoff is null or (r->>'at')::timestamp>v_cutoff),0),
 coalesce(sum((r->>'total')::int) filter(where v_cutoff is not null and (r->>'at')::timestamp<=v_cutoff),0),
 min((r->>'at')::date) filter(where v_cutoff is null or (r->>'at')::timestamp>v_cutoff),
 max((r->>'at')::date) filter(where v_cutoff is null or (r->>'at')::timestamp>v_cutoff),
 max((r->>'at')::timestamp) filter(where v_cutoff is null or (r->>'at')::timestamp>v_cutoff)
 into v_added,v_skipped,v_first,v_last,v_latest from jsonb_array_elements(p_rows) r;
 if v_added=0 then return jsonb_build_object('added',0,'skipped',v_skipped,'latest_request',v_cutoff); end if;
 insert into public.iq_rh_daily(practice_id,request_date,other_enquiries)
 select p_practice,(r->>'at')::date,sum((r->>'other')::int)::int from jsonb_array_elements(p_rows) r
 where v_cutoff is null or (r->>'at')::timestamp>v_cutoff group by (r->>'at')::date
 on conflict(practice_id,request_date) do update set other_enquiries=public.iq_rh_daily.other_enquiries+excluded.other_enquiries;
 update public.iq_rh_state set latest_request=v_latest,coverage_start=least(coverage_start,v_first),coverage_end=greatest(coverage_end,v_last),record_count=record_count+v_added,updated_at=now() where practice_id=p_practice;
 insert into public.iq_rh_imports(practice_id,imported_by,source_name,added,skipped) values(p_practice,auth.uid(),p_source,v_added,v_skipped) returning id into v_import;
 insert into public.iq_audit(practice_id,actor,action) values(p_practice,auth.uid(),'rapid_health_imported');
 return jsonb_build_object('added',v_added,'skipped',v_skipped,'latest_request',v_latest,'import_id',v_import);
end $function$;

CREATE OR REPLACE FUNCTION iq_private.iq_set_member_status(p_practice uuid, p_user uuid, p_status text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare platform boolean := iq_private.iq_is_platform_admin();
begin
 if platform then
   if not exists (select 1 from public.iq_practices where id=p_practice and active) then
     raise exception 'Active practice required' using errcode='42501';
   end if;
 elsif not iq_private.iq_can_access(p_practice,true) then
   raise exception 'Practice administrator required' using errcode='42501';
 end if;
 if p_user=auth.uid() then raise exception 'You cannot change your own approval status'; end if;
 if p_status is null or p_status not in ('approved','suspended') then raise exception 'Invalid approval status'; end if;
 update public.iq_memberships set status=p_status
 where practice_id=p_practice and user_id=p_user
   and ((platform and role='practice_admin') or (not platform and role IN ('viewer','data_updater')));
 if not found then raise exception 'You cannot manage this membership' using errcode='42501'; end if;
 insert into public.iq_audit(practice_id,actor,action) values(p_practice,auth.uid(),'membership_'||p_status);
end $function$;

CREATE OR REPLACE FUNCTION iq_private.iq_remove_practice_viewer(p_practice uuid, p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not iq_private.iq_can_access(p_practice, true) then
    raise exception 'Practice administrator required' using errcode = '42501';
  end if;

  -- Redemption locks the invitation before touching the membership. Use the
  -- same order so an in-flight redemption cannot restore a removed viewer.
  delete from public.iq_invites
  where practice_id = p_practice and role = 'viewer'
    and (used_by = p_user or email = (
      select lower(email) from auth.users where id = p_user
    ));

  delete from public.iq_memberships
  where practice_id = p_practice and user_id = p_user and role IN ('viewer','data_updater');
  if not found then
    raise exception 'You cannot remove this membership' using errcode = '42501';
  end if;

  insert into public.iq_audit(practice_id, actor, action)
  values (p_practice, auth.uid(), 'membership_removed');
end;
$function$;
