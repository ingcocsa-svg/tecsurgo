-- Incremental production migration. Apply only after reviewed administration
-- and personnel migrations, a recoverable backup, and the read-only preflight.
-- No automatic team assignment or change to historical records.
begin;
set local lock_timeout='5s';
set local statement_timeout='120s';
do $$ begin
 if to_regprocedure('tareo360_user_admin.personnel_is_admin()') is null or
    to_regclass('public.personnel_directory') is null or
    to_regclass('tareo360_user_admin.user_administration_lock') is null then
  raise exception 'Primero preparar administración y personnel_directory';
 end if;
 if to_regclass('public.team_assignments') is not null then
  raise exception 'Asignaciones existentes: no reaplicar ni sobrescribir';
 end if;
 if to_regprocedure('tareo_private.is_active()') is null or
    to_regprocedure('tareo_private.is_admin()') is null or
    to_regprocedure('tareo_private.is_manager_of(uuid)') is null then
  raise exception 'Funciones canónicas privadas no verificadas';
 end if;
 if not exists(select 1 from public.profiles where role='admin' and active and approval_status='approved') then
  raise exception 'No hay administrador aprobado activo';
 end if;
end $$;
create schema tareo360_team;
revoke all on schema tareo360_team from public,anon,authenticated;
grant usage on schema tareo360_team to authenticated;
create table public.team_assignments(
 id uuid primary key default gen_random_uuid(),
 supervisor_id uuid not null references public.profiles(id),
 chief_id uuid not null references public.profiles(id),
 department_id uuid not null references public.departments(id),
 valid_from date not null,
 valid_until date,
 reason text not null check(length(btrim(reason))>=10),
 verified_by uuid not null references public.profiles(id),
 revision bigint not null default 0,
 created_at timestamptz not null default clock_timestamp(),
 check(supervisor_id<>chief_id),
 check(valid_until is null or valid_until>valid_from)
);
create index team_supervisor_dates on public.team_assignments(supervisor_id,valid_from,valid_until);
create index team_chief_dates on public.team_assignments(chief_id,department_id,valid_from,valid_until);
alter table public.team_assignments enable row level security;
revoke all on public.team_assignments from public,anon,authenticated;
grant select on public.team_assignments to authenticated;
create policy team_admin_read on public.team_assignments for select to authenticated
 using((select tareo360_user_admin.personnel_is_admin()));
-- Deny direct writes, including inherited grants. Only authenticated admin RPC
-- enters with elevated privileges after checking the current profile.
create policy team_no_insert on public.team_assignments as restrictive for insert to authenticated with check(false);
create policy team_no_update on public.team_assignments as restrictive for update to authenticated using(false) with check(false);
create policy team_no_delete on public.team_assignments as restrictive for delete to authenticated using(false);
create table tareo360_team.assignment_audit(
 id bigint generated always as identity primary key,
 assignment_id uuid not null,
 actor_id uuid,
 changed_at timestamptz not null default clock_timestamp(),
 before_data jsonb,
 after_data jsonb not null
);
alter table tareo360_team.assignment_audit enable row level security;
revoke all on tareo360_team.assignment_audit from public,anon,authenticated;
revoke all on sequence tareo360_team.assignment_audit_id_seq from public,anon,authenticated;
create function tareo360_team.guard_assignment() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 if tg_op='DELETE' then raise exception 'Conservar la historia; cerrar la vigencia';end if;
 if not tareo360_user_admin.personnel_is_admin() then
  raise exception 'Administrador activo requerido' using errcode='42501';end if;
 if tg_op='UPDATE' then
  if (new.supervisor_id,new.chief_id,new.department_id,new.valid_from,new.verified_by)
   is distinct from (old.supervisor_id,old.chief_id,old.department_id,old.valid_from,old.verified_by) then
   raise exception 'No sobrescribir identidades ni destino; cerrar y crear una asignación';end if;
  if old.valid_until is not null then raise exception 'Una vigencia cerrada es inmutable';end if;
  if new.valid_until is null then raise exception 'Indicar el fin de vigencia';end if;
  new.revision:=old.revision+1;
 else
  if not exists(select 1 from public.profiles s join public.profiles c on c.id=new.chief_id
    join public.personnel_directory ps on ps.auth_user_id=s.id and ps.employment_status='active'
    join public.personnel_directory pc on pc.auth_user_id=c.id and pc.employment_status='active'
    where s.id=new.supervisor_id and s.role='supervisor' and c.role='jefe' and s.active and c.active
    and s.approval_status='approved' and c.approval_status='approved'
    and s.department_id=new.department_id and c.department_id=new.department_id) then
   raise exception 'Supervisor/jefe activos y autorizados del mismo departamento requeridos';end if;
  if not exists(select 1 from public.profiles where id=new.verified_by and role='admin' and active and approval_status='approved') then
   raise exception 'Verificación administrativa requerida';end if;
 end if;
 if exists(select 1 from public.team_assignments a where a.supervisor_id=new.supervisor_id and a.id<>new.id
    and daterange(a.valid_from,a.valid_until,'[)') && daterange(new.valid_from,new.valid_until,'[)')) then
  raise exception 'Vigencias de equipo superpuestas';end if;
 return new;
end $$;
revoke all on function tareo360_team.guard_assignment() from public,anon,authenticated;
create trigger team_assignment_guard before insert or update or delete on public.team_assignments
 for each row execute function tareo360_team.guard_assignment();
create function tareo360_team.audit_assignment() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 insert into tareo360_team.assignment_audit(assignment_id,actor_id,before_data,after_data)
 values(new.id,(select auth.uid()),case when tg_op='UPDATE' then to_jsonb(old) else null end,to_jsonb(new));
 return new;
end $$;
revoke all on function tareo360_team.audit_assignment() from public,anon,authenticated;
create trigger team_assignment_audit after insert or update on public.team_assignments
 for each row execute function tareo360_team.audit_assignment();
create trigger team_audit_immutable before update or delete on tareo360_team.assignment_audit
 for each row execute function tareo360_user_admin.prevent_audit_edit();

-- Caller-scoped lookup. No arbitrary actor argument and no editable JWT claims.
-- Only current assignments grant access; historical ownership/department stays intact.
create function tareo360_team.can_access_record(p_owner uuid,p_department uuid,p_work_date date,p_write boolean)
 returns boolean language plpgsql stable security definer set search_path='' as $$
declare actor public.profiles;
begin
 select * into actor from public.profiles where id=(select auth.uid())
  and active and approval_status='approved';
 if actor.id is null then return false;end if;
 if actor.role='admin' then return true;end if;
 if actor.department_id is distinct from p_department then return false;end if;
 if actor.role='supervisor' then return actor.id=p_owner;end if;
 if actor.role<>'jefe' then return false;end if;
 -- p_write is retained for the execution RPC signature. The historical
 -- authorization trigger limits a chief's write to review status alone.
 return exists(select 1 from public.team_assignments a
  join public.profiles target on target.id=a.supervisor_id
  where a.chief_id=actor.id and a.supervisor_id=p_owner and a.department_id=p_department
   and target.active and target.approval_status='approved' and target.role='supervisor'
   and target.department_id=p_department
   and daterange(a.valid_from,a.valid_until,'[)') @> (current_timestamp at time zone 'America/Lima')::date
   and daterange(a.valid_from,a.valid_until,'[)') @> p_work_date);
end;
$$;
revoke all on function tareo360_team.can_access_record(uuid,uuid,date,boolean) from public,anon,authenticated;
grant execute on function tareo360_team.can_access_record(uuid,uuid,date,boolean) to authenticated;
create policy records_assigned_team_read on public.work_records as restrictive for select to authenticated
 using(tareo360_team.can_access_record(owner_id,department_id,work_date,false));
create policy records_assigned_team_update on public.work_records as restrictive for update to authenticated
 using(tareo360_team.can_access_record(owner_id,department_id,work_date,true))
 with check(tareo360_team.can_access_record(owner_id,department_id,work_date,true));
create policy profiles_assigned_team_read on public.profiles as restrictive for select to authenticated
 using(id=(select auth.uid()) or (select tareo360_user_admin.personnel_is_admin()) or (
  active and tareo360_team.can_access_record(id,department_id,(current_timestamp at time zone 'America/Lima')::date,true)
 ));
-- Audits inherit the newly bounded visibility of their actual record.
create policy audits_assigned_team_read on public.record_audit as restrictive for select to authenticated
 using((select tareo360_user_admin.personnel_is_admin()) or exists(select 1 from public.work_records r where r.id=record_id));
-- An old permissive anonymous policy must never bypass the team restriction.
create policy records_team_deny_anon on public.work_records as restrictive for select to anon using(false);
create policy audits_team_deny_anon on public.record_audit as restrictive for select to anon using(false);

create function public.admin_create_team_assignment(
 p_supervisor_id uuid,p_chief_id uuid,p_valid_from date,p_reason text
) returns public.team_assignments language plpgsql security definer set search_path='' as $$
declare result public.team_assignments; department uuid;
begin
 if not tareo360_user_admin.personnel_is_admin() then
  raise exception 'Administrador activo requerido' using errcode='42501';end if;
 if p_supervisor_id is null or p_chief_id is null or p_valid_from is null or
    length(btrim(coalesce(p_reason,'')))<10 then
  raise exception 'Indica identidades, vigencia y evidencia de al menos 10 caracteres' using errcode='22023';end if;
 select s.department_id into department from public.profiles s join public.profiles c on c.id=p_chief_id
  join public.personnel_directory ps on ps.auth_user_id=s.id and ps.employment_status='active'
  join public.personnel_directory pc on pc.auth_user_id=c.id and pc.employment_status='active'
 where s.id=p_supervisor_id and s.role='supervisor' and c.role='jefe'
  and s.active and c.active and s.approval_status='approved' and c.approval_status='approved'
  and s.department_id is not null and s.department_id=c.department_id;
 if department is null then raise exception 'Vincula y verifica en el padrón al supervisor y jefe activos del mismo departamento' using errcode='22023';end if;
 insert into public.team_assignments(supervisor_id,chief_id,department_id,valid_from,reason,verified_by)
 values(p_supervisor_id,p_chief_id,department,p_valid_from,btrim(p_reason),(select auth.uid()))
 returning * into result;
 return result;
end $$;
revoke all on function public.admin_create_team_assignment(uuid,uuid,date,text) from public,anon,authenticated;
grant execute on function public.admin_create_team_assignment(uuid,uuid,date,text) to authenticated;

create function public.admin_close_team_assignment(
 p_assignment_id uuid,p_expected_revision bigint,p_valid_until date,p_reason text
) returns public.team_assignments language plpgsql security definer set search_path='' as $$
declare result public.team_assignments;
begin
 if not tareo360_user_admin.personnel_is_admin() then
  raise exception 'Administrador activo requerido' using errcode='42501';end if;
 if p_assignment_id is null or p_expected_revision is null or p_valid_until is null or
    length(btrim(coalesce(p_reason,'')))<10 then
  raise exception 'Indica asignación, revisión, fecha de cierre y motivo' using errcode='22023';end if;
 update public.team_assignments set valid_until=p_valid_until,reason=btrim(p_reason)
 where id=p_assignment_id and revision=p_expected_revision and valid_until is null
 returning * into result;
 if result.id is null then raise exception 'Asignación modificada o ya cerrada; actualiza antes de continuar' using errcode='40001';end if;
 return result;
end $$;
revoke all on function public.admin_close_team_assignment(uuid,bigint,date,text) from public,anon,authenticated;
grant execute on function public.admin_close_team_assignment(uuid,bigint,date,text) to authenticated;

create function public.team_assignment_status() returns integer language sql stable security invoker set search_path='' as $$
 select case when tareo360_user_admin.personnel_is_admin() and
  to_regprocedure('public.admin_create_team_assignment(uuid,uuid,date,text)') is not null then 1 else null end
$$;
revoke all on function public.team_assignment_status() from public,anon,authenticated;
grant execute on function public.team_assignment_status() to authenticated;

create function public.admin_list_team_assignment_audit()
 returns table(id bigint,assignment_id uuid,actor_id uuid,changed_at timestamptz,before_data jsonb,after_data jsonb)
 language plpgsql stable security definer set search_path='' as $$
begin
 if not tareo360_user_admin.personnel_is_admin() then
  raise exception 'Administrador activo requerido' using errcode='42501';end if;
 return query select a.id,a.assignment_id,a.actor_id,a.changed_at,a.before_data,a.after_data
  from tareo360_team.assignment_audit a order by a.id desc limit 500;
end $$;
revoke all on function public.admin_list_team_assignment_audit() from public,anon,authenticated;
grant execute on function public.admin_list_team_assignment_audit() to authenticated;
commit;
