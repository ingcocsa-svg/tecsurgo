-- Allow the current section head to review pending historical reports for supervisors
-- who are currently assigned to that head. Operational fields remain protected:
-- a jefe may only change status/review_comment, and a supervisor may edit only
-- after the record has been returned as OBSERVADO.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

do $preflight$
declare function_oid oid;
begin
 if to_regprocedure('tareo360_team.can_access_record(uuid,uuid,date,boolean)') is null
    or not exists(select 1 from pg_policy where polrelid='public.work_records'::regclass
      and polname='records_assigned_team_update' and not polpermissive) then
  raise exception 'Requiere el alcance restrictivo de equipos en work_records' using errcode='55000';
 end if;
 if to_regnamespace('tareo_private') is null
    or to_regprocedure('tareo_private.prevent_unauthorized_record_change()') is null then
  raise exception 'Falta la función privada de autorización de registros' using errcode='55000';
 end if;
 select p.oid into function_oid
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='tareo_private' and p.proname='prevent_unauthorized_record_change'
   and p.pronargs=0 and p.prorettype='trigger'::regtype and not p.proretset and p.prosecdef
   and 'search_path=""'=any(coalesce(p.proconfig,array[]::text[]));
 if function_oid is null or not exists(
   select 1 from pg_trigger t where t.tgrelid='public.work_records'::regclass
    and t.tgname='record_write_authorization' and not t.tgisinternal and t.tgenabled='O'
    and t.tgfoid=function_oid and t.tgtype=23 and t.tgqual is null and t.tgnargs=0
 ) then
  raise exception 'El trigger de autorización no usa la función privada esperada' using errcode='55000';
 end if;
end;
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
declare
 actor public.profiles;
 local_today date := (current_timestamp at time zone 'America/Lima')::date;
begin
 select * into actor
 from public.profiles p
 where p.id=(select auth.uid()) and p.active and p.approval_status='approved';

 if actor.id is null then return false;end if;
 if actor.role='admin' then return true;end if;
 if actor.department_id is distinct from p_department then return false;end if;
 if actor.role='supervisor' then return actor.id=p_owner;end if;
 if actor.role='asistente_operativo' then return true;end if;
 if actor.role<>'jefe' or p_work_date is null or p_work_date>local_today then return false;end if;

 -- Section heads may read active supervisors in their current section.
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

 -- Review is based on the current team assignment, not the historical report date.
 -- This lets a newly assigned section head return pending older reports.
 -- The row-write trigger below still limits a jefe to review fields only.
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
   and daterange(a.valid_from,a.valid_until,'[)') @> local_today
 );
end
$function$;

revoke all on function tareo360_team.can_access_record(uuid,uuid,date,boolean) from public,anon,authenticated;
grant execute on function tareo360_team.can_access_record(uuid,uuid,date,boolean) to authenticated;

do $patch_supervisor_lock$
declare
 definition text;
 patched text;
 needle text;
 replacement text;
begin
 select pg_get_functiondef('tareo_private.prevent_unauthorized_record_change()'::regprocedure)
 into definition;
 needle := 'if editor_role=''supervisor'' and old.status=''aprobado'' then raise exception ''Registro aprobado: solo lectura''; end if;';
 if position(needle in definition)=0 then
  raise exception 'La guarda del supervisor cambió; revisar manualmente antes de bloquear registros enviados' using errcode='55000';
 end if;
 if position('espera que el jefe de sección lo observe' in definition)>0 then
  raise exception 'La protección de registros enviados ya está instalada' using errcode='55000';
 end if;
 replacement := needle || E'
  if editor_role=''supervisor'' and old.kind in (''salida'',''acompanamiento'') and old.status=''enviado'' then
   if new.status is distinct from old.status
      or new.review_comment is distinct from old.review_comment
      or row(new.work_date,new.shift,new.unit_name,new.service_name,new.sst,new.contractor,new.foreman,
             new.task_detail,new.parameter,new.start_time,new.end_time,new.duration_minutes,new.comments,
             new.journey_comment,new.crew,new.displacements,new.accompaniment_data)
         is distinct from
         row(old.work_date,old.shift,old.unit_name,old.service_name,old.sst,old.contractor,old.foreman,
             old.task_detail,old.parameter,old.start_time,old.end_time,old.duration_minutes,old.comments,
             old.journey_comment,old.crew,old.displacements,old.accompaniment_data)
   then
    raise exception ''Registro enviado: espera que el jefe de sección lo observe para poder corregirlo''
     using errcode=''42501'';
   end if;
  end if;';
 patched := replace(definition,needle,replacement);
 if patched=definition then
  raise exception 'No se pudo instalar el bloqueo de edición de registros enviados' using errcode='55000';
 end if;
 execute patched;
end;
$patch_supervisor_lock$;

do $postcheck$
begin
 if not exists(select 1 from pg_trigger t where t.tgrelid='public.work_records'::regclass
   and t.tgname='record_write_authorization'
   and t.tgfoid='tareo_private.prevent_unauthorized_record_change()'::regprocedure
   and not t.tgisinternal and t.tgenabled='O')
   or position('espera que el jefe de sección lo observe' in
      (select p.prosrc from pg_proc p where p.oid='tareo_private.prevent_unauthorized_record_change()'::regprocedure))=0
   or position('daterange(a.valid_from,a.valid_until,' in
      (select p.prosrc from pg_proc p where p.oid='tareo360_team.can_access_record(uuid,uuid,date,boolean)'::regprocedure))=0
   or position('daterange(a.valid_from,a.valid_until,' in
      (select p.prosrc from pg_proc p where p.oid='tareo360_team.can_access_record(uuid,uuid,date,boolean)'::regprocedure))>0
      and position('daterange(a.valid_from,a.valid_until,' in
      (select p.prosrc from pg_proc p where p.oid='tareo360_team.can_access_record(uuid,uuid,date,boolean)'::regprocedure))=0 then
  raise exception 'No se confirmó la protección de revisión histórica' using errcode='55000';
 end if;
end;
$postcheck$;

comment on function tareo360_team.can_access_record(uuid,uuid,date,boolean) is
 'Jefes revisan reportes históricos solo de supervisores actualmente asignados a su sección; los triggers restringen la revisión a estado y comentario.';

notify pgrst,'reload schema';
commit;
