-- PROTOTYPE FOR ISOLATED REVIEW ONLY. Not an approved production migration.
-- Depends on the administration migration. Preserve the canonical helpers.
-- No source personnel, no automatic assignments and no Auth/record conversion.
begin;
do $$ begin
 if current_setting('tareo360.review_mode',true) is distinct from 'isolated' then
  raise exception 'Solo ensayo aislado; requiere revisión antes de generar una migración';
 end if;
 if to_regprocedure('tareo360_user_admin.personnel_is_admin()') is null then
  raise exception 'Primero preparar administración y personnel_directory';
 end if;
 if to_regclass('public.team_assignments') is not null then
  raise exception 'El prototipo ya está instalado; no reaplicar ni ocultar diferencias con IF NOT EXISTS';
 end if;
end $$;
create schema tareo360_team_review;
revoke all on schema tareo360_team_review from public,anon,authenticated;
grant usage on schema tareo360_team_review to authenticated;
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
-- Deny inherited DML grants as well as direct writes. Assignment RPC is a later stage.
create policy team_no_insert on public.team_assignments as restrictive for insert to authenticated with check(false);
create policy team_no_update on public.team_assignments as restrictive for update to authenticated using(false) with check(false);
create policy team_no_delete on public.team_assignments as restrictive for delete to authenticated using(false);
create table tareo360_team_review.assignment_audit(
 id bigint generated always as identity primary key,
 assignment_id uuid not null,
 actor_id uuid,
 changed_at timestamptz not null default clock_timestamp(),
 before_data jsonb,
 after_data jsonb not null
);
alter table tareo360_team_review.assignment_audit enable row level security;
revoke all on tareo360_team_review.assignment_audit from public,anon,authenticated;
revoke all on sequence tareo360_team_review.assignment_audit_id_seq from public,anon,authenticated;
create function tareo360_team_review.guard_assignment() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 if tg_op='DELETE' then raise exception 'Conservar la historia; cerrar la vigencia';end if;
 if tg_op='UPDATE' then
  if (new.supervisor_id,new.chief_id,new.department_id,new.valid_from,new.verified_by)
   is distinct from (old.supervisor_id,old.chief_id,old.department_id,old.valid_from,old.verified_by) then
   raise exception 'No sobrescribir identidades ni destino; cerrar y crear una asignación';end if;
  if old.valid_until is not null then raise exception 'Una vigencia cerrada es inmutable';end if;
  if new.valid_until is null then raise exception 'Indicar el fin de vigencia';end if;
  new.revision:=old.revision+1;
 else
  if not exists(select 1 from public.profiles s join public.profiles c on c.id=new.chief_id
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
revoke all on function tareo360_team_review.guard_assignment() from public,anon,authenticated;
create trigger team_assignment_guard before insert or update or delete on public.team_assignments
 for each row execute function tareo360_team_review.guard_assignment();
create function tareo360_team_review.audit_assignment() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 insert into tareo360_team_review.assignment_audit(assignment_id,actor_id,before_data,after_data)
 values(new.id,(select auth.uid()),case when tg_op='UPDATE' then to_jsonb(old) else null end,to_jsonb(new));
 return new;
end $$;
revoke all on function tareo360_team_review.audit_assignment() from public,anon,authenticated;
create trigger team_assignment_audit after insert or update on public.team_assignments
 for each row execute function tareo360_team_review.audit_assignment();
create trigger team_audit_immutable before update or delete on tareo360_team_review.assignment_audit
 for each row execute function tareo360_user_admin.prevent_audit_edit();

-- Caller-scoped lookup. No arbitrary actor argument and no editable JWT claims.
-- Only current assignments grant access; historical ownership/department stays intact.
create function tareo360_team_review.can_access_record(p_owner uuid,p_department uuid,p_work_date date,p_write boolean)
 returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles actor where actor.id=(select auth.uid()) and actor.active and actor.approval_status='approved'
  and (actor.role='admin' or (actor.department_id=p_department and (
   actor.id=p_owner or
   (actor.role='jefe' and exists(select 1 from public.team_assignments a join public.profiles target on target.id=a.supervisor_id
     where a.chief_id=actor.id and a.supervisor_id=p_owner and a.department_id=p_department
     and target.active and target.approval_status='approved' and target.role='supervisor' and target.department_id=p_department
     and daterange(a.valid_from,a.valid_until,'[)') @> (current_timestamp at time zone 'America/Lima')::date
     and daterange(a.valid_from,a.valid_until,'[)') @> p_work_date)) or
   (actor.role='supervisor' and not p_write and exists(
    select 1 from public.team_assignments own_team join public.team_assignments other_team
     on other_team.chief_id=own_team.chief_id and other_team.department_id=own_team.department_id
    join public.profiles chief on chief.id=own_team.chief_id
    join public.profiles target on target.id=other_team.supervisor_id
    where own_team.supervisor_id=actor.id and other_team.supervisor_id=p_owner and own_team.department_id=p_department
     and chief.active and chief.role='jefe' and chief.approval_status='approved' and chief.department_id=p_department
     and target.active and target.approval_status='approved' and target.role='supervisor' and target.department_id=p_department
     and daterange(own_team.valid_from,own_team.valid_until,'[)') @> (current_timestamp at time zone 'America/Lima')::date
     and daterange(other_team.valid_from,other_team.valid_until,'[)') @> (current_timestamp at time zone 'America/Lima')::date
     and daterange(own_team.valid_from,own_team.valid_until,'[)') @> p_work_date
     and daterange(other_team.valid_from,other_team.valid_until,'[)') @> p_work_date
   ))
  ))));
$$;
revoke all on function tareo360_team_review.can_access_record(uuid,uuid,date,boolean) from public,anon,authenticated;
grant execute on function tareo360_team_review.can_access_record(uuid,uuid,date,boolean) to authenticated;
create policy records_assigned_team_read on public.work_records as restrictive for select to authenticated
 using(tareo360_team_review.can_access_record(owner_id,department_id,work_date,false));
create policy records_assigned_team_update on public.work_records as restrictive for update to authenticated
 using(tareo360_team_review.can_access_record(owner_id,department_id,work_date,true))
 with check(tareo360_team_review.can_access_record(owner_id,department_id,work_date,true));
create policy profiles_assigned_team_read on public.profiles as restrictive for select to authenticated
 using(id=(select auth.uid()) or (select tareo360_user_admin.personnel_is_admin()) or (
  active and tareo360_team_review.can_access_record(id,department_id,(current_timestamp at time zone 'America/Lima')::date,true)
 ));
-- Audits inherit the newly bounded visibility of their actual record.
create policy audits_assigned_team_read on public.record_audit as restrictive for select to authenticated
 using((select tareo360_user_admin.personnel_is_admin()) or exists(select 1 from public.work_records r where r.id=record_id));
commit;
