-- Administrator-only, atomic deletion of an operational record or its grouped workday.
-- The caller cannot choose an arbitrary set of rows: the database derives the
-- complete Tareo/Salidas group from the selected record.
create or replace function tareo360_execution.guard_activity_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
 actor public.profiles;
begin
 select * into actor
 from public.profiles
 where id=(select auth.uid()) and active and approval_status='approved';

 if actor.id is null then
  raise exception 'Cuenta no autorizada' using errcode='42501';
 end if;

 -- Administrators may delete any operational kind/status, but only through
 -- the authenticated RPC below. Direct table DELETE remains blocked by RLS.
 if actor.role='admin' then
  if pg_catalog.current_setting('tareo360.admin_delete_rpc',true) is distinct from 'authorized' then
   raise exception 'Usa la opción de eliminación administrativa' using errcode='42501';
  end if;
  return old;
 end if;

 -- Preserve the existing supervisor-only Tareo activity-removal rules.
 if actor.role<>'supervisor' or actor.id<>old.owner_id then
  raise exception 'Solo el supervisor propietario puede quitar esta actividad';
 end if;
 if old.kind<>'tareo' or old.execution_version is distinct from 1 then
  raise exception 'Solo se pueden quitar actividades nuevas del Tareo';
 end if;
 if old.status not in ('borrador','observado') then
  raise exception 'Solo se pueden quitar actividades de jornadas en borrador u observadas';
 end if;
 if pg_catalog.current_setting('tareo360.execution_rpc',true) is distinct from 'authorized' then
  raise exception 'Usa el guardado de jornada para quitar una actividad' using errcode='42501';
 end if;
 perform tareo_private.assert_client_build(nullif(pg_catalog.current_setting('tareo360.client_build',true),'')::bigint);
 return old;
end
$function$;

revoke all on function tareo360_execution.guard_activity_delete() from public,anon,authenticated;

drop policy if exists records_admin_delete_allow on public.work_records;
create policy records_admin_delete_allow on public.work_records
 as permissive for delete to authenticated
 using (
  tareo_private.is_admin()
  and pg_catalog.current_setting('tareo360.admin_delete_rpc',true)='authorized'
 );

-- Keep the original supervisor path unchanged while allowing the admin RPC
-- through this restrictive policy. All other restrictive policies still apply.
drop policy if exists records_tareo_delete_guard on public.work_records;
create policy records_tareo_delete_guard on public.work_records
 as restrictive for delete to authenticated
 using (
  (
   tareo_private.is_admin()
   and pg_catalog.current_setting('tareo360.admin_delete_rpc',true)='authorized'
  )
  or
  (
   kind='tareo'
   and execution_version=1
   and owner_id=(select auth.uid())
   and status in ('borrador','observado')
   and pg_catalog.current_setting('tareo360.execution_rpc',true)='authorized'
  )
 );

create or replace function public.admin_delete_work_record(p_record_id uuid)
returns integer
language plpgsql
security invoker
set search_path = ''
as $function$
declare
 actor public.profiles;
 target public.work_records;
 deleted_count integer := 0;
begin
 if p_record_id is null then
  raise exception 'Selecciona un registro válido' using errcode='22004';
 end if;

 select * into actor
 from public.profiles
 where id=(select auth.uid())
 for share;

 if actor.id is null or actor.role<>'admin' or not actor.active or actor.approval_status<>'approved' then
  raise exception 'Solo un administrador activo y aprobado puede eliminar registros' using errcode='42501';
 end if;

 select * into target
 from public.work_records
 where id=p_record_id
 for update;

 if target.id is null then
  raise exception 'El registro ya no existe o no está disponible' using errcode='P0002';
 end if;

 -- This transaction-local flag is set only after checking the real profile.
 -- RLS and the DELETE trigger both require it, so direct DELETE is denied.
 perform pg_catalog.set_config('tareo360.admin_delete_rpc','authorized',true);

 if target.kind='tareo' then
  perform 1
  from public.work_records r
  where r.kind='tareo'
   and r.owner_id=target.owner_id
   and coalesce(r.jornada_date,r.work_date)=coalesce(target.jornada_date,target.work_date)
  for update;

  delete from public.work_records r
  where r.kind='tareo'
   and r.owner_id=target.owner_id
   and coalesce(r.jornada_date,r.work_date)=coalesce(target.jornada_date,target.work_date);

 elsif target.kind='salida' then
  perform 1
  from public.work_records r
  where r.kind='salida'
   and r.owner_id=target.owner_id
   and r.department_id is not distinct from target.department_id
   and r.work_date=target.work_date
  for update;

  delete from public.work_records r
  where r.kind='salida'
   and r.owner_id=target.owner_id
   and r.department_id is not distinct from target.department_id
   and r.work_date=target.work_date;

 elsif target.kind='acompanamiento' then
  delete from public.work_records r where r.id=target.id;
 else
  raise exception 'Tipo de registro no compatible con esta eliminación';
 end if;

 get diagnostics deleted_count = row_count;
 if deleted_count<1 then
  raise exception 'No se eliminó ningún registro';
 end if;
 return deleted_count;
end
$function$;

revoke all on function public.admin_delete_work_record(uuid) from public,anon,authenticated;
grant execute on function public.admin_delete_work_record(uuid) to authenticated;
comment on function public.admin_delete_work_record(uuid) is
 'Elimina como administrador un registro operativo o su jornada agrupada. Cada fila eliminada queda registrada en record_audit.';
