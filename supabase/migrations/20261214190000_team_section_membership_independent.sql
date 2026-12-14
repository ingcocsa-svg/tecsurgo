-- Section membership belongs to each person, not to the current section chief.
-- Team assignments only define the supervisor-to-reviewer relationship and retain
-- the supervisor's section as a historical snapshot. They never rewrite profiles
-- or personnel_directory.
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $preflight$
begin
 if to_regprocedure('tareo360_team.sync_assignment_section()') is null or
    to_regprocedure('public.admin_create_team_assignment(uuid,uuid,date,text)') is null or
    to_regprocedure('public.admin_auto_assign_unambiguous_teams()') is null or
    to_regclass('public.organizational_sections') is null then
  raise exception 'Primero activar la estructura organizacional y las asignaciones de equipos';
 end if;
end
$preflight$;

create or replace function tareo360_team.sync_assignment_section()
returns trigger language plpgsql security definer set search_path='' as $$
declare
 supervisor_profile_section uuid;
 supervisor_personnel_section uuid;
 supervisor_personnel_id uuid;
 chief_profile_section uuid;
 chief_personnel_section uuid;
 chief_personnel_id uuid;
begin
 if tg_op='UPDATE' then
  if new.section_id is distinct from old.section_id then
   raise exception 'La sección histórica de una asignación no se puede modificar' using errcode='55000';
  end if;
  return new;
 end if;

 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;

 select pr.section_id,pd.section_id,pd.id
 into supervisor_profile_section,supervisor_personnel_section,supervisor_personnel_id
 from public.profiles pr
 join public.personnel_directory pd on pd.auth_user_id=pr.id
 where pr.id=new.supervisor_id
  and pr.role='supervisor' and pr.active and pr.approval_status='approved'
  and pr.department_id=new.department_id
  and pd.authorized_role='supervisor' and pd.employment_status='active'
  and pd.link_status='linked' and pd.department_id=new.department_id
 for update of pr,pd;

 if supervisor_personnel_id is null then
  raise exception 'El supervisor debe tener una ficha activa y vinculada' using errcode='23514';
 end if;
 if supervisor_profile_section is null or supervisor_personnel_section is null then
  raise exception 'Asigna primero una sección al supervisor desde Administración de usuarios' using errcode='23514';
 end if;
 if supervisor_profile_section is distinct from supervisor_personnel_section then
  raise exception 'La sección de la cuenta y del padrón del supervisor no coincide' using errcode='23514';
 end if;

 select c.section_id,cp.section_id,cp.id
 into chief_profile_section,chief_personnel_section,chief_personnel_id
 from public.profiles c
 join public.personnel_directory cp on cp.auth_user_id=c.id
 where c.id=new.chief_id
  and c.role='jefe' and c.active and c.approval_status='approved'
  and c.department_id=new.department_id
  and cp.authorized_role='jefe' and cp.employment_status='active'
  and cp.link_status='linked' and cp.department_id=new.department_id
 for update of c,cp;

 if chief_personnel_id is null then
  raise exception 'El jefe debe tener una ficha activa y vinculada' using errcode='23514';
 end if;
 if chief_profile_section is null or chief_personnel_section is null then
  raise exception 'Asigna primero una sección al jefe desde Administración de usuarios' using errcode='23514';
 end if;
 if chief_profile_section is distinct from chief_personnel_section then
  raise exception 'La sección de la cuenta y del padrón del jefe no coincide' using errcode='23514';
 end if;
 if chief_profile_section is distinct from supervisor_profile_section then
  raise exception 'El supervisor y el jefe responsable deben pertenecer a la misma sección' using errcode='23514';
 end if;
 if not exists(
  select 1 from public.organizational_sections s
  where s.id=supervisor_profile_section and s.department_id=new.department_id and s.active
 ) then
  raise exception 'La sección del supervisor debe estar activa y pertenecer al departamento' using errcode='23514';
 end if;

 -- Keep the snapshot from the supervisor's own section. Never inherit it from
 -- the chief and never update either source-of-truth record here.
 new.section_id:=supervisor_profile_section;
 return new;
end
$$;
revoke all on function tareo360_team.sync_assignment_section() from public,anon,authenticated;

-- Complete only reviewer links that are unambiguous within an already assigned
-- section. This routine does not assign or modify anyone's section.
create or replace function public.admin_auto_assign_unambiguous_teams()
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 sec record;
 supervisor record;
 chief_count integer;
 chief_id uuid;
 today_date date:=(clock_timestamp() at time zone 'America/Lima')::date;
 assigned_count integer:=0;
 skipped_departments jsonb:='[]'::jsonb;
 skipped_supervisors jsonb:='[]'::jsonb;
begin
 if not tareo360_user_admin.personnel_is_admin() then
  raise exception 'Administrador activo requerido' using errcode='42501';
 end if;
 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;

 for sec in
  select s.id,s.name,s.department_id,d.name as department_name
  from public.organizational_sections s
  join public.departments d on d.id=s.department_id
  where s.active and d.active
  order by d.name,s.name
 loop
  select count(*) into chief_count
  from public.profiles c
  join public.personnel_directory cp on cp.auth_user_id=c.id
  where c.department_id=sec.department_id and c.section_id=sec.id
   and c.role='jefe' and c.active and c.approval_status='approved'
   and cp.section_id=sec.id and cp.authorized_role='jefe'
   and cp.employment_status='active' and cp.link_status='linked';

  if chief_count<>1 then
   if exists(
    select 1 from public.profiles p
    join public.personnel_directory pd on pd.auth_user_id=p.id
    where p.department_id=sec.department_id and p.section_id=sec.id
     and p.role='supervisor' and p.active and p.approval_status='approved'
     and pd.section_id=sec.id and pd.authorized_role='supervisor'
     and pd.employment_status='active' and pd.link_status='linked'
   ) then
    skipped_departments:=skipped_departments||jsonb_build_array(jsonb_build_object(
     'department',sec.department_name,
     'reason','Sección '||sec.name||': tiene '||chief_count||' jefes activos; no se puede determinar un único responsable de revisión'
    ));
   end if;
   continue;
  end if;

  select c.id into chief_id
  from public.profiles c
  join public.personnel_directory cp on cp.auth_user_id=c.id
  where c.department_id=sec.department_id and c.section_id=sec.id
   and c.role='jefe' and c.active and c.approval_status='approved'
   and cp.section_id=sec.id and cp.authorized_role='jefe'
   and cp.employment_status='active' and cp.link_status='linked'
  order by c.id limit 1;

  for supervisor in
   select p.id
   from public.profiles p
   join public.personnel_directory pd on pd.auth_user_id=p.id
   where p.department_id=sec.department_id and p.section_id=sec.id
    and p.role='supervisor' and p.active and p.approval_status='approved'
    and pd.section_id=sec.id and pd.authorized_role='supervisor'
    and pd.employment_status='active' and pd.link_status='linked'
   order by p.id
   for update of p,pd
  loop
   if exists(
    select 1 from public.team_assignments a
    where a.supervisor_id=supervisor.id
     and daterange(a.valid_from,a.valid_until,'[)') && daterange(today_date,null,'[)')
   ) then
    skipped_supervisors:=skipped_supervisors||jsonb_build_array(jsonb_build_object(
     'department',sec.department_name,'supervisor_id',supervisor.id,
     'reason','Ya existe una vigencia de revisión; se conserva el historial'
    ));
    continue;
   end if;

   execute 'select public.admin_create_team_assignment($1,$2,$3,$4)'
    using supervisor.id,chief_id,today_date,
     'Vínculo automático de revisión: único jefe activo en la sección';
   assigned_count:=assigned_count+1;
  end loop;
 end loop;

 -- Report active supervisors whose own section is missing, inconsistent, or inactive.
 for supervisor in
  select p.id,p.department_id,d.name as department_name,
   p.section_id as profile_section,pd.section_id as personnel_section
  from public.profiles p
  join public.departments d on d.id=p.department_id
  join public.personnel_directory pd on pd.auth_user_id=p.id
  left join public.organizational_sections s on s.id=p.section_id and s.department_id=p.department_id and s.active
  where p.role='supervisor' and p.active and p.approval_status='approved'
   and pd.authorized_role='supervisor' and pd.employment_status='active' and pd.link_status='linked'
   and (p.section_id is null or pd.section_id is null or p.section_id is distinct from pd.section_id or s.id is null)
  order by d.name,p.id
 loop
  skipped_supervisors:=skipped_supervisors||jsonb_build_array(jsonb_build_object(
   'department',supervisor.department_name,'supervisor_id',supervisor.id,
   'reason',case
    when supervisor.profile_section is null or supervisor.personnel_section is null then 'El supervisor no tiene sección asignada; asígnala desde Administración de usuarios'
    when supervisor.profile_section is distinct from supervisor.personnel_section then 'La sección de la cuenta y del padrón no coincide'
    else 'La sección del supervisor está inactiva o no pertenece al departamento'
   end
  ));
 end loop;

 return jsonb_build_object(
  'assigned_count',assigned_count,
  'sectioned_chiefs',0,
  'sectioned_supervisors',0,
  'skipped_departments',skipped_departments,
  'skipped_supervisors',skipped_supervisors
 );
end
$$;
revoke all on function public.admin_auto_assign_unambiguous_teams() from public,anon,authenticated;
grant execute on function public.admin_auto_assign_unambiguous_teams() to authenticated;

notify pgrst,'reload schema';
commit;
