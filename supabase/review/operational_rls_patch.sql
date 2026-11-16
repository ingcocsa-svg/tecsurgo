-- REVIEW ONLY: standalone correction for the owner-based policies reported by
-- the independent connection on 2026-11-12. audit_read already checks activity
-- and visible record ownership/management (not changed_by). NOT executed.
-- Does NOT require the user-administration migration, its columns or RPC.
-- Obtain separate authorization and a backup before applying this transaction.
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';
do $preflight$
declare rel text; signature text; f oid;
begin
 foreach rel in array array['profiles','work_records','record_audit'] loop
  if not exists(select 1 from pg_class where oid=to_regclass('public.'||rel) and relkind='r' and relrowsecurity) then raise exception 'Falta tabla o RLS: %',rel using errcode='55000';end if;
  if exists(select 1 from pg_class c where c.oid=to_regclass('public.'||rel) and
   (pg_has_role('authenticated',c.relowner,'USAGE') or pg_has_role('anon',c.relowner,'USAGE'))) then raise exception 'Propiedad heredada cliente: %',rel using errcode='55000';end if;
 end loop;
 if exists(select 1 from pg_roles where rolname in ('authenticated','anon') and (rolsuper or rolbypassrls)) then raise exception 'Cliente puede omitir RLS' using errcode='55000';end if;
 if not has_schema_privilege('authenticated','tareo_private','USAGE') or has_schema_privilege('authenticated','tareo_private','CREATE') or has_schema_privilege('anon','tareo_private','CREATE') then raise exception 'Revisar permisos de tareo_private' using errcode='55000';end if;
 foreach signature in array array['tareo_private.is_admin()','tareo_private.is_active()','tareo_private.is_manager_of(uuid)'] loop
  f:=to_regprocedure(signature);
  if f is null or not exists(select 1 from pg_proc p join pg_roles r on r.oid=p.proowner where p.oid=f and p.prosecdef and p.prorettype='boolean'::regtype and not p.proretset and r.rolname='postgres' and 'search_path=""'=any(coalesce(p.proconfig,array[]::text[])) and has_function_privilege('authenticated',p.oid,'EXECUTE')) then raise exception 'Helper no coincide con revisión: %',signature using errcode='55000';end if;
 end loop;
 if exists(select 1 from pg_policy where polrelid in ('public.work_records'::regclass,'public.record_audit'::regclass) and polname like 'operational\_%' escape '\') then raise exception 'Ya existen políticas operational_: revisar, no sobrescribir' using errcode='55000';end if;
end;
$preflight$;

-- Active is the original schema's approval/access flag. No approval_status used.
create policy operational_records_department_guard on public.work_records as restrictive
 for all to authenticated
 using((select tareo_private.is_active()) and ((select tareo_private.is_admin()) or department_id=(
  select p.department_id from public.profiles p where p.id=(select auth.uid()) and p.active and p.role in ('jefe','supervisor')
 ))) with check((select tareo_private.is_active()) and ((select tareo_private.is_admin()) or department_id=(
  select p.department_id from public.profiles p where p.id=(select auth.uid()) and p.active and p.role in ('jefe','supervisor')
 )));
create policy operational_records_team_read on public.work_records
 for select to authenticated using((select tareo_private.is_active()) and ((select tareo_private.is_admin()) or department_id=(
  select p.department_id from public.profiles p where p.id=(select auth.uid()) and p.active and p.role in ('jefe','supervisor')
 )));
create policy operational_records_update_role_guard on public.work_records as restrictive
 for update to authenticated
 using((select tareo_private.is_admin()) or owner_id=(select auth.uid()) or tareo_private.is_manager_of(department_id))
 with check((select tareo_private.is_admin()) or owner_id=(select auth.uid()) or tareo_private.is_manager_of(department_id));
create policy operational_audit_active_guard on public.record_audit as restrictive
 for all to authenticated using((select tareo_private.is_active())) with check((select tareo_private.is_active()));
create policy operational_audit_department_guard on public.record_audit as restrictive
 for all to authenticated
 using((select tareo_private.is_admin()) or exists(select 1 from public.work_records r where r.id=record_audit.record_id))
 with check((select tareo_private.is_admin()) or exists(select 1 from public.work_records r where r.id=record_audit.record_id));
create policy operational_audit_team_read on public.record_audit
 for select to authenticated using((select tareo_private.is_active()) and ((select tareo_private.is_admin()) or exists(select 1 from public.work_records r where r.id=record_audit.record_id)));

-- Catalogs, departments, profiles, original policies, helpers, grants and all
-- data remain unchanged. No DML, new role, bootstrap or SECURITY DEFINER function.
commit;
