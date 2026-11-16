-- PREPARED LOCALLY ONLY. Review against the hosted schema before authorization.
-- No email-based administrator grants. No Auth users are created or deleted.
begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

-- This reviewed variant targets an existing installation with an active admin.
-- Fail closed on drift rather than silently replacing unreviewed server logic.
do $preconditions$
declare relation_name text; relation_oid oid; helper_name text; helper_oid oid;
begin
 foreach relation_name in array array['profiles','departments','catalog_items','work_records','record_audit'] loop
  relation_oid:=to_regclass('public.'||relation_name);
  if relation_oid is null or not exists(select 1 from pg_class where oid=relation_oid and relkind='r' and relrowsecurity) then
   raise exception 'Preflight: falta la tabla public.% o su RLS no está habilitada',relation_name using errcode='55000';
  end if;
  if exists(select 1 from pg_class c where c.oid=relation_oid and
   (pg_has_role('anon',c.relowner,'USAGE') or pg_has_role('authenticated',c.relowner,'USAGE'))) then
   raise exception 'Preflight: un rol cliente hereda la propiedad de %',relation_name using errcode='55000';
  end if;
 end loop;
 if exists(select 1 from pg_roles where rolname in ('anon','authenticated') and (rolsuper or rolbypassrls)) then
  raise exception 'Preflight: un rol cliente omite RLS' using errcode='55000';
 end if;
 if exists(select 1 from pg_class c where c.oid='public.profiles'::regclass and
  (pg_has_role('anon',c.relowner,'USAGE') or pg_has_role('authenticated',c.relowner,'USAGE'))) then
  raise exception 'Preflight: un rol cliente hereda la propiedad de profiles' using errcode='55000';
 end if;
 if to_regnamespace('tareo360_user_admin') is not null or to_regclass('public.user_approval_audit') is not null or
  exists(select 1 from pg_attribute where attrelid='public.profiles'::regclass and not attisdropped and attname in ('approval_status','approved_at','approved_by','revision')) or
  exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('admin_manage_user','admin_list_users')) then
  raise exception 'Preflight: existen objetos de administración; no reaplicar ni sobrescribir' using errcode='55000';
 end if;
 if to_regnamespace('tareo_private') is null then
  raise exception 'Preflight: falta el esquema tareo_private confirmado; no crear una copia alternativa' using errcode='55000';
 end if;
 if not has_schema_privilege('authenticated','tareo_private','USAGE') then
  raise exception 'Preflight: falta tareo_private o el permiso USAGE requerido; revisar ACL sin ampliarlas automaticamente' using errcode='55000';
 end if;
 if has_schema_privilege('authenticated','tareo_private','CREATE') or has_schema_privilege('anon','tareo_private','CREATE') then
  raise exception 'Preflight: un rol cliente puede crear objetos en tareo_private' using errcode='55000';
 end if;
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('is_admin','is_active','is_manager_of','touch_updated_at','create_pending_profile')) then
  raise exception 'Preflight: existen helpers homonimos en public; resolver la duplicidad y sus dependencias' using errcode='55000';
 end if;
 foreach helper_name in array array['tareo_private.is_admin()','tareo_private.is_active()','tareo_private.is_manager_of(uuid)'] loop
  helper_oid:=to_regprocedure(helper_name);
  if helper_oid is null or not exists(
   select 1 from pg_proc p join pg_roles r on r.oid=p.proowner join pg_class c on c.oid='public.profiles'::regclass
   where p.oid=helper_oid and p.prorettype='boolean'::regtype and not p.proretset and p.prosecdef and
    has_function_privilege('authenticated',p.oid,'EXECUTE') and 'search_path=""'=any(coalesce(p.proconfig,array[]::text[])) and
    p.proowner not in (select oid from pg_roles where rolname in ('anon','authenticated','authenticator')) and
    (r.rolsuper or r.rolbypassrls or (p.proowner=c.relowner and not c.relforcerowsecurity))
  ) then raise exception 'Preflight: revisar firma, SECURITY DEFINER, propietario, EXECUTE y search_path fijo de %',helper_name using errcode='55000';end if;
 end loop;
 -- Catalog references are checked before creating new policies/RPC functions.
 if exists(
  select 1 from pg_depend d join pg_policy pol on d.classid='pg_policy'::regclass and pol.oid=d.objid
  join pg_proc p on d.refclassid='pg_proc'::regclass and p.oid=d.refobjid join pg_namespace n on n.oid=p.pronamespace
  where pol.polrelid in ('public.profiles'::regclass,'public.departments'::regclass,'public.catalog_items'::regclass,'public.work_records'::regclass,'public.record_audit'::regclass)
   and p.proname in ('is_admin','is_active','is_manager_of') and n.nspname<>'tareo_private'
 ) then raise exception 'Preflight: una politica depende de otra familia de helpers; revisar pg_depend' using errcode='55000';end if;
 if not exists(
   select 1 from pg_proc p join pg_roles r on r.oid=p.proowner join pg_class c on c.oid='public.profiles'::regclass
   where p.oid=to_regprocedure('tareo_private.create_pending_profile()') and p.prorettype='trigger'::regtype and p.prosecdef and
    'search_path=""'=any(coalesce(p.proconfig,array[]::text[])) and
    p.proowner not in (select oid from pg_roles where rolname in ('anon','authenticated','authenticator')) and
    (r.rolsuper or r.rolbypassrls or (p.proowner=c.relowner and not c.relforcerowsecurity))
  ) or
    not exists(select 1 from pg_trigger where tgrelid='auth.users'::regclass and not tgisinternal and tgfoid=to_regprocedure('tareo_private.create_pending_profile()') and tgenabled='O' and tgtype=5) then
  raise exception 'Preflight: revisar tareo_private.create_pending_profile y su trigger de altas' using errcode='55000';
 end if;
 -- Only the known timestamp trigger may run during the backfill. Other triggers
 -- might update operational tables or change legacy fields and require review.
 if not exists(select 1 from pg_trigger where tgrelid='public.profiles'::regclass and not tgisinternal and tgname='profiles_timestamp' and tgfoid=to_regprocedure('tareo_private.touch_updated_at()') and tgenabled='O' and tgtype=19 and tgqual is null and tgnargs=0) or
  exists(select 1 from pg_trigger where tgrelid='public.profiles'::regclass and not tgisinternal and tgname<>'profiles_timestamp') or
  not exists(select 1 from pg_proc where oid=to_regprocedure('tareo_private.touch_updated_at()') and prorettype='trigger'::regtype and not proretset and not prosecdef and 'search_path=""'=any(coalesce(proconfig,array[]::text[])) and lower(regexp_replace(prosrc,'\s','','g'))='beginnew.updated_at=now();returnnew;end;') then
  raise exception 'Preflight: triggers de profiles distintos del esquema revisado; detener y revisar' using errcode='55000';
 end if;
 if not exists(select 1 from public.profiles where role='admin' and active) then
  raise exception 'Preflight: no hay administrador activo; esta revisión exige conservar uno existente' using errcode='55000';
 end if;
end;
$preconditions$;

lock table public.profiles in share row exclusive mode;
-- Snapshot the original function definitions/ACLs and existing RLS bindings.
create temporary table tareo360_helpers_before on commit drop as
 select p.oid,pg_get_functiondef(p.oid) as definition,p.proowner,p.proacl,p.proconfig from pg_proc p
 where p.oid in (to_regprocedure('tareo_private.is_admin()'),to_regprocedure('tareo_private.is_active()'),to_regprocedure('tareo_private.is_manager_of(uuid)'),to_regprocedure('tareo_private.touch_updated_at()'),to_regprocedure('tareo_private.create_pending_profile()'));
create temporary table tareo360_policies_before on commit drop as
 select p.oid,to_jsonb(p) as original_data from pg_policy p
 where p.polrelid in ('public.profiles'::regclass,'public.departments'::regclass,'public.catalog_items'::regclass,'public.work_records'::regclass,'public.record_audit'::regclass)
  and not(p.polrelid='public.profiles'::regclass and p.polname='profiles_admin_update');
create temporary table tareo360_policy_dependencies_before on commit drop as
 select d.* from pg_depend d join pg_temp.tareo360_policies_before p on d.classid='pg_policy'::regclass and d.objid=p.oid
 where d.refclassid='pg_proc'::regclass;
create temporary table tareo360_profiles_before on commit drop as
 select id,to_jsonb(p) as original_data from public.profiles p;
do $locked_administrator$
begin
 if not exists(select 1 from pg_temp.tareo360_profiles_before where original_data->>'role'='admin' and (original_data->>'active')::boolean) then
  raise exception 'Preflight: el administrador fue desactivado antes de adquirir el bloqueo' using errcode='55000';
 end if;
end;
$locked_administrator$;

create schema tareo360_user_admin;
revoke all on schema tareo360_user_admin from public, anon, authenticated;
grant usage on schema tareo360_user_admin to authenticated;

-- All administrative writes serialize on an actual row update. Under stricter
-- isolation PostgreSQL aborts stale writers instead of using a stale snapshot.
create table tareo360_user_admin.user_administration_lock (
 singleton boolean primary key default true check (singleton),
 revision bigint not null default 0
);
insert into tareo360_user_admin.user_administration_lock(singleton) values(true);
revoke all on tareo360_user_admin.user_administration_lock from public, anon, authenticated;

alter table public.profiles
 add column approval_status text,
 add column approved_at timestamptz,
 add column approved_by uuid,
 add column revision bigint not null default 0;

-- Historical inactive profiles cannot be classified reliably: retain as pending.
-- Do not invent historical approval dates or approving administrators.
-- The known timestamp trigger is suspended only within this locked transaction
-- and restored before any commit; all original profile fields stay unchanged.
alter table public.profiles disable trigger profiles_timestamp;
update public.profiles set approval_status=case when active then 'approved' else 'pending' end;
alter table public.profiles enable trigger profiles_timestamp;
alter table public.profiles
 alter column approval_status set default 'pending',
 alter column approval_status set not null,
 add constraint profile_approval_state check(approval_status in ('pending','approved','rejected','disabled')),
 add constraint profile_active_matches_approval check(active=(approval_status='approved'));
create index profiles_approval_created_idx on public.profiles(approval_status,created_at desc,id);
create index profiles_department_active_idx on public.profiles(department_id) where active;

-- Keep the canonical functions, owners, ACLs and policy dependencies intact.
-- Their hosted attributes/semantics were independently reported by the user;
-- complete catalog definitions/ACLs remain pending. Do not replace or clone them.
-- The active <=> approved constraint keeps the new status consistent with
-- existing active-based helpers. Their actual semantics still require review.

-- Remove the former direct browser UPDATE path; only the checked RPC can write.
drop policy if exists profiles_admin_update on public.profiles;
revoke insert,update,delete,truncate,references,trigger on public.profiles from public,anon,authenticated;
grant select on public.profiles to authenticated;

-- REVOKE covers the named grantees and their column grants, but rights inherited
-- from another role and unknown permissive policies can survive. These policies
-- block direct writes even when such a legacy privilege path exists.
create policy profiles_rpc_only_insert on public.profiles as restrictive
 for insert to authenticated with check(false);
create policy profiles_rpc_only_update on public.profiles as restrictive
 for update to authenticated using(false) with check(false);
create policy profiles_rpc_only_delete on public.profiles as restrictive
 for delete to authenticated using(false);
create policy profiles_no_anon on public.profiles as restrictive
 for all to anon using(false) with check(false);

create table public.user_approval_audit (
 id bigint generated always as identity primary key,
 target_id uuid not null,
 actor_id uuid,
 actor_name text not null,
 actor_email text,
 target_name text not null,
 target_email text,
 action text not null check(action in ('approve','reject','update','disable','bootstrap')),
 changed_at timestamptz not null default clock_timestamp(),
 reason text,
 previous_data jsonb not null,
 new_data jsonb not null
);
create index user_approval_audit_target_idx on public.user_approval_audit(target_id,changed_at desc,id desc);
alter table public.user_approval_audit enable row level security;
revoke all on public.user_approval_audit from public,anon,authenticated;
grant select on public.user_approval_audit to authenticated;
do $audit_sequence$
begin
 execute format('revoke all on sequence %s from public,anon,authenticated',pg_get_serial_sequence('public.user_approval_audit','id')::regclass);
end;
$audit_sequence$;
create policy user_approval_audit_admin_read on public.user_approval_audit
 for select to authenticated using((select tareo_private.is_admin()) and exists(
  select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin' and p.active and p.approval_status='approved'
 ));

create function tareo360_user_admin.prevent_audit_edit() returns trigger
language plpgsql set search_path='' as $$
begin raise exception 'El historial de aprobaciones es inmutable' using errcode='42501';end;
$$;
revoke all on function tareo360_user_admin.prevent_audit_edit() from public,anon,authenticated;
create trigger user_approval_audit_immutable before update or delete on public.user_approval_audit
 for each row execute function tareo360_user_admin.prevent_audit_edit();

create function tareo360_user_admin.protect_administrator() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if old.role='admin' and old.active and
    (tg_op='DELETE' or new.role<>'admin' or not new.active or new.approval_status<>'approved') then
  update tareo360_user_admin.user_administration_lock set revision=revision+1 where singleton;
  if old.id=(select auth.uid()) then
   raise exception 'No puedes desactivar ni modificar tu propio acceso' using errcode='42501';
  end if;
  if not exists(select 1 from public.profiles where id<>old.id and role='admin' and active and approval_status='approved') then
   raise exception 'No se puede desactivar ni eliminar el último administrador activo' using errcode='23514';
  end if;
 end if;
 if tg_op='DELETE' then return old;end if;
 new.revision:=old.revision+1;
 return new;
end;
$$;
revoke all on function tareo360_user_admin.protect_administrator() from public,anon,authenticated;
create trigger profiles_protect_administrator before update or delete on public.profiles
 for each row execute function tareo360_user_admin.protect_administrator();

create function tareo360_user_admin.audit_profile_decision() returns trigger
language plpgsql security definer set search_path='' as $$
declare actor public.profiles; decision text;
begin
 select * into actor from public.profiles where id=(select auth.uid());
 decision:=case
  when new.role='admin' and old.role<>'admin' and (select auth.uid()) is null then 'bootstrap'
  when new.approval_status='approved' and old.approval_status<>'approved' then 'approve'
  when new.approval_status='rejected' and old.approval_status<>'rejected' then 'reject'
  when new.approval_status='disabled' and old.approval_status<>'disabled' then 'disable'
  else 'update' end;
 insert into public.user_approval_audit(target_id,actor_id,actor_name,actor_email,target_name,target_email,action,reason,previous_data,new_data)
 values(new.id,(select auth.uid()),coalesce(nullif(actor.full_name,''),'Operador PostgreSQL'),actor.email,new.full_name,new.email,decision,
  nullif(current_setting('tareo360.approval_reason',true),''),
  jsonb_build_object('full_name',old.full_name,'dni',old.dni,'role',old.role,'active',old.active,'department_id',old.department_id,'approval_status',old.approval_status,'approved_at',old.approved_at,'approved_by',old.approved_by,'revision',old.revision),
  jsonb_build_object('full_name',new.full_name,'dni',new.dni,'role',new.role,'active',new.active,'department_id',new.department_id,'approval_status',new.approval_status,'approved_at',new.approved_at,'approved_by',new.approved_by,'revision',new.revision));
 return new;
end;
$$;
revoke all on function tareo360_user_admin.audit_profile_decision() from public,anon,authenticated;
create trigger profiles_decision_audit after update on public.profiles
 for each row when (old.* is distinct from new.*) execute function tareo360_user_admin.audit_profile_decision();

-- Keep existing policies/OIDs intact. Restrictive guards bound their OR branches,
-- notably legacy owner_id/changed_by access after a department transfer.
-- active <=> approved is enforced by profile_active_matches_approval.
create policy departments_active_guard on public.departments as restrictive
 for all to authenticated using((select tareo_private.is_active())) with check((select tareo_private.is_active()));
create policy catalog_active_guard on public.catalog_items as restrictive
 for all to authenticated using((select tareo_private.is_active())) with check((select tareo_private.is_active()));
create policy records_active_guard on public.work_records as restrictive
 for all to authenticated using((select tareo_private.is_active())) with check((select tareo_private.is_active()));
create policy record_audit_active_guard on public.record_audit as restrictive
 for all to authenticated using((select tareo_private.is_active())) with check((select tareo_private.is_active()));

-- NULL departments are not a shared tenant. Historical rows never move when a
-- profile changes department; only the current department (or admin) can read.
create policy records_department_guard on public.work_records as restrictive
 for all to authenticated
 using((select tareo_private.is_admin()) or department_id=(
  select p.department_id from public.profiles p where p.id=(select auth.uid()) and p.active and p.approval_status='approved' and p.role in ('jefe','supervisor')
 ))
 with check((select tareo_private.is_admin()) or department_id=(
  select p.department_id from public.profiles p where p.id=(select auth.uid()) and p.active and p.approval_status='approved' and p.role in ('jefe','supervisor')
 ));
-- SELECT only: supervisors can consult the team, without acquiring team UPDATE.
create policy records_department_read on public.work_records
 for select to authenticated using((select tareo_private.is_active()) and (
  (select tareo_private.is_admin()) or department_id=(
   select p.department_id from public.profiles p where p.id=(select auth.uid()) and p.active and p.approval_status='approved' and p.role in ('jefe','supervisor')
  )
 ));
create policy records_update_role_guard on public.work_records as restrictive
 for update to authenticated
 using((select tareo_private.is_admin()) or owner_id=(select auth.uid()) or tareo_private.is_manager_of(department_id))
 with check((select tareo_private.is_admin()) or owner_id=(select auth.uid()) or tareo_private.is_manager_of(department_id));
-- Audit is scoped by the actual historical record, never just its actor UUID.
-- Orphan/deleted-record audit stays visible only to admin (no JSON cast trust).
create policy record_audit_department_guard on public.record_audit as restrictive
 for all to authenticated using((select tareo_private.is_admin()) or exists(
  select 1 from public.work_records r where r.id=record_id
 )) with check((select tareo_private.is_admin()) or exists(
  select 1 from public.work_records r where r.id=record_id
 ));
create policy record_audit_department_read on public.record_audit
 for select to authenticated using((select tareo_private.is_active()) and (
  (select tareo_private.is_admin()) or exists(select 1 from public.work_records r where r.id=record_id)
 ));

-- General catalog reads deliberately have NO department predicate. Existing
-- admin INSERT/UPDATE policies are reused; non-admin writes are denied even if
-- an unexpected legacy permissive policy survives.
create policy catalog_admin_insert_guard on public.catalog_items as restrictive
 for insert to authenticated with check((select tareo_private.is_admin()));
create policy catalog_admin_update_guard on public.catalog_items as restrictive
 for update to authenticated using((select tareo_private.is_admin())) with check((select tareo_private.is_admin()));
create policy catalog_admin_delete_guard on public.catalog_items as restrictive
 for delete to authenticated using((select tareo_private.is_admin()));
create policy departments_admin_insert_guard on public.departments as restrictive
 for insert to authenticated with check((select tareo_private.is_admin()));
create policy departments_admin_update_guard on public.departments as restrictive
 for update to authenticated using((select tareo_private.is_admin())) with check((select tareo_private.is_admin()));
create policy departments_admin_delete_guard on public.departments as restrictive
 for delete to authenticated using((select tareo_private.is_admin()));
create policy profiles_read_scope_guard on public.profiles as restrictive
 for select to authenticated using(id=(select auth.uid()) or (select tareo_private.is_admin()) or (
  active and (select tareo_private.is_active()) and tareo_private.is_manager_of(department_id)
 ));
create policy departments_no_anon on public.departments as restrictive
 for all to anon using(false) with check(false);
create policy catalog_no_anon on public.catalog_items as restrictive
 for all to anon using(false) with check(false);
create policy records_no_anon on public.work_records as restrictive
 for all to anon using(false) with check(false);
create policy record_audit_no_anon on public.record_audit as restrictive
 for all to anon using(false) with check(false);
grant select on public.departments,public.catalog_items,public.work_records,public.record_audit to authenticated;
-- Reuse existing departments_admin_insert/update policies; no DELETE grant.
grant insert,update on public.departments to authenticated;

create function tareo360_user_admin.manage_user(
 p_target_id uuid,p_action text,p_role text,p_department_id uuid,p_reason text,p_expected_revision bigint,p_full_name text,p_dni text
) returns public.profiles
language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=(select auth.uid()); target public.profiles;
begin
 if actor_id is null or not tareo_private.is_admin() then
  raise exception 'Solo un administrador activo puede procesar solicitudes' using errcode='42501';
 end if;
 update tareo360_user_admin.user_administration_lock set revision=revision+1 where singleton;
 -- Recheck after acquiring the lock: another administrator may have revoked us.
 perform 1 from public.profiles where id=actor_id and role='admin' and active and approval_status='approved' for update;
 if not found then raise exception 'Acceso administrativo revocado' using errcode='42501';end if;
 if p_action is null or p_action not in ('approve','reject','update','disable') then
  raise exception 'Acción no permitida' using errcode='22023';
 end if;
 if p_target_id=actor_id then raise exception 'No puedes cambiar tu propio acceso' using errcode='42501';end if;
 select * into target from public.profiles where id=p_target_id for update;
 if not found then raise exception 'Perfil no encontrado' using errcode='P0002';end if;
 if p_expected_revision is null or target.revision<>p_expected_revision then
  raise exception 'El perfil cambió durante la revisión; actualiza la lista' using errcode='40001';
 end if;
 if p_role is null or (target.role='admin' and p_role<>'admin') or
    (target.role<>'admin' and p_role not in ('supervisor','jefe')) then
  raise exception 'Solo se puede asignar Supervisor o Jefe de Área; un administrador existente conserva su rol' using errcode='22023';
 end if;
 if length(coalesce(p_reason,''))>1000 then raise exception 'Motivo demasiado largo' using errcode='22023';end if;
 if p_action in ('reject','disable') and nullif(btrim(p_reason),'') is null then
  raise exception 'El motivo es obligatorio' using errcode='22023';
 end if;
 if p_action='reject' and (target.approval_status<>'pending' or target.role='admin') then
  raise exception 'Solo se rechazan solicitudes pendientes no administrativas' using errcode='22023';
 end if;
 if p_action in ('update','disable') and target.approval_status<>'approved' then
  raise exception 'La cuenta debe estar aprobada' using errcode='22023';
 end if;
 if p_action='approve' and target.approval_status='approved' then
  raise exception 'La cuenta ya está aprobada' using errcode='22023';
 end if;
 if p_action in ('approve','update') then
  if nullif(btrim(p_full_name),'') is null or length(p_full_name)>200 or
     (nullif(btrim(p_dni),'') is not null and p_dni !~ '^[0-9]{8}$') then
   raise exception 'Nombre o DNI no válido' using errcode='22023';
  end if;
  if target.role<>'admin' and p_department_id is null then
   raise exception 'Selecciona un departamento activo' using errcode='22023';
  end if;
  if p_department_id is not null then
   -- Serialize this check against concurrent renames/deactivation in the admin
   -- department screen. Do not approve using a stale department snapshot.
   perform 1 from public.departments where id=p_department_id and active for share;
   if not found then raise exception 'Selecciona un departamento activo' using errcode='22023';end if;
  end if;
 end if;
 if p_action='approve' and not exists(
  select 1 from auth.users u where u.id=target.id and u.email_confirmed_at is not null
  and exists(select 1 from auth.identities i where i.user_id=u.id and i.provider='google')
 ) then raise exception 'El usuario debe autenticar y verificar su identidad con Google antes de aprobarse' using errcode='22023';end if;
 perform set_config('tareo360.approval_reason',coalesce(btrim(p_reason),''),true);
 update public.profiles set
  full_name=case when p_action in ('approve','update') then btrim(p_full_name) else full_name end,
  dni=case when p_action in ('approve','update') then nullif(btrim(p_dni),'') else dni end,
  role=case when p_action in ('approve','update') then p_role else role end,
  department_id=case when p_action in ('approve','update') then p_department_id else department_id end,
  active=p_action in ('approve','update'),
  approval_status=case p_action when 'reject' then 'rejected' when 'disable' then 'disabled' else 'approved' end,
  approved_at=case when p_action='approve' then clock_timestamp() else approved_at end,
  approved_by=case when p_action='approve' then actor_id else approved_by end
 where id=target.id returning * into target;
 return target;
end;
$$;
revoke all on function tareo360_user_admin.manage_user(uuid,text,text,uuid,text,bigint,text,text) from public,anon,authenticated;
grant execute on function tareo360_user_admin.manage_user(uuid,text,text,uuid,text,bigint,text,text) to authenticated;

-- Only this narrow invoker wrapper is exposed as a PostgREST RPC. Its definer
-- implementation stays in a non-exposed schema and checks auth.uid() itself.
create function public.admin_manage_user(
 p_target_id uuid,p_action text,p_role text,p_department_id uuid,p_reason text,p_expected_revision bigint,p_full_name text,p_dni text
) returns public.profiles language sql security invoker set search_path='' as $$
 select tareo360_user_admin.manage_user(p_target_id,p_action,p_role,p_department_id,p_reason,p_expected_revision,p_full_name,p_dni);
$$;
revoke all on function public.admin_manage_user(uuid,text,text,uuid,text,bigint,text,text) from public,anon,authenticated;
grant execute on function public.admin_manage_user(uuid,text,text,uuid,text,bigint,text,text) to authenticated;

create function public.admin_list_users() returns setof public.profiles
language plpgsql security invoker set search_path='' as $$
begin
 if not tareo_private.is_admin() or not exists(
  select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin' and p.active and p.approval_status='approved'
 ) then raise exception 'Solo un administrador activo puede listar solicitudes' using errcode='42501';end if;
 return query select * from public.profiles order by created_at desc,id;
end;
$$;
revoke all on function public.admin_list_users() from public,anon,authenticated;
grant execute on function public.admin_list_users() to authenticated;

-- Abort everything if a legacy field, row or administrator was changed/lost.
do $preservation$
begin
 if (select count(*) from pg_temp.tareo360_helpers_before)<>5 or exists(
  select 1 from pg_temp.tareo360_helpers_before b left join pg_proc p on p.oid=b.oid where p.oid is null or
   pg_get_functiondef(p.oid) is distinct from b.definition or p.proowner is distinct from b.proowner or p.proacl is distinct from b.proacl or p.proconfig is distinct from b.proconfig
 ) then raise exception 'Validacion: cambio una funcion canonica de tareo_private; revertir' using errcode='55000';end if;
 if exists(select 1 from pg_temp.tareo360_policies_before b left join pg_policy p on p.oid=b.oid where p.oid is null or to_jsonb(p) is distinct from b.original_data) or exists(
  select 1 from pg_temp.tareo360_policy_dependencies_before b where not exists(
   select 1 from pg_depend d where d.classid=b.classid and d.objid=b.objid and d.objsubid=b.objsubid and d.refclassid=b.refclassid and d.refobjid=b.refobjid and d.refobjsubid=b.refobjsubid and d.deptype=b.deptype)
 ) then raise exception 'Validacion: cambio una politica existente o su dependencia; revertir' using errcode='55000';end if;
 if (select count(*) from public.profiles)<>(select count(*) from pg_temp.tareo360_profiles_before) or exists(
  select 1 from pg_temp.tareo360_profiles_before b left join public.profiles p on p.id=b.id
  where p.id is null or (to_jsonb(p)-array['approval_status','approved_at','approved_by','revision']) is distinct from b.original_data
 ) then raise exception 'Validación: cambió un campo o perfil preexistente; se revierte toda la migración' using errcode='55000';end if;
 if exists(
  select 1 from pg_temp.tareo360_profiles_before b left join public.profiles p on p.id=b.id
  where b.original_data->>'role'='admin' and (b.original_data->>'active')::boolean and
   (p.id is null or p.role<>'admin' or not p.active or p.approval_status<>'approved')
 ) then raise exception 'Validación: no se conservó un administrador activo' using errcode='55000';end if;
end;
$preservation$;

notify pgrst,'reload schema';
commit;
