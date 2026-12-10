-- Let section heads read all active supervisors and records in their own section.
-- Explicit team assignments remain required for review/update rights.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

do $preflight$
begin
 if to_regprocedure('tareo360_team.can_access_record(uuid,uuid,date,boolean)') is null
    or not exists(select 1 from pg_policy where polrelid='public.profiles'::regclass and polname='profiles_assigned_team_read') then
  raise exception 'Requiere el alcance productivo de equipos y su política de perfiles';
 end if;
end
$preflight$;

create or replace function tareo360_team.can_access_record(
 p_owner uuid,p_department uuid,p_work_date date,p_write boolean default false
)
returns boolean
language plpgsql
stable
security definer
set search_path=''
as $function$
declare actor public.profiles;
begin
 select * into actor
 from public.profiles p
 where p.id=(select auth.uid()) and p.active and p.approval_status='approved';

 if actor.id is null then return false;end if;
 if actor.role='admin' then return true;end if;
 if actor.department_id is distinct from p_department then return false;end if;
 if actor.role='supervisor' then return actor.id=p_owner;end if;
 if actor.role='asistente_operativo' then return true;end if;
 if actor.role<>'jefe' or p_work_date is null then return false;end if;

 -- A section head can read every active supervisor and record in the same
 -- department/section without a duplicate per-supervisor assignment.
 -- Review and updates still require the explicit, date-valid team assignment.
 if not p_write and actor.section_id is not null then
  return exists(
   select 1 from public.profiles target
   where target.id=p_owner
    and target.role='supervisor'
    and target.active
    and target.approval_status='approved'
    and target.department_id=p_department
    and target.section_id=actor.section_id
  );
 end if;

 return exists(
  select 1
  from public.team_assignments a
  join public.profiles target on target.id=a.supervisor_id
  where a.chief_id=actor.id
   and a.supervisor_id=p_owner
   and a.department_id=p_department
   and target.role='supervisor'
   and target.active
   and target.approval_status='approved'
   and target.department_id=p_department
   and actor.section_id is not null
   and target.section_id=actor.section_id
   and (a.section_id is null or a.section_id=actor.section_id)
   and daterange(a.valid_from,a.valid_until,'[)') @> (current_timestamp at time zone 'America/Lima')::date
   and daterange(a.valid_from,a.valid_until,'[)') @> p_work_date
 );
end
$function$;

revoke all on function tareo360_team.can_access_record(uuid,uuid,date,boolean) from public,anon,authenticated;
grant execute on function tareo360_team.can_access_record(uuid,uuid,date,boolean) to authenticated;

-- This is a SELECT policy; use the read-only section scope, not the
-- explicit-assignment path reserved for reviewing and updating records.
alter policy profiles_assigned_team_read on public.profiles
 using (
  id=(select auth.uid())
  or (select tareo360_user_admin.personnel_is_admin())
  or (
   active
   and tareo360_team.can_access_record(
    id,department_id,(current_timestamp at time zone 'America/Lima')::date,false
   )
  )
 );

notify pgrst,'reload schema';
commit;
