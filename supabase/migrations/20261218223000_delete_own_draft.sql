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
 if old.status='borrador' and old.department_id=actor.department_id
    and pg_catalog.current_setting('tareo360.delete_own_draft',true)='authorized' then
  return old;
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

-- The definer sees the entire group, including any rows hidden by RLS.
-- Direct DELETE policies are unchanged. Only locked, confirmed IDs are removed.
create function public.delete_own_draft(p_record_id uuid,p_expected jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare
 actor public.profiles;
 target public.work_records;
 item public.work_records;
 ids uuid[] := '{}';
 removed integer;
begin
 select * into actor from public.profiles where id=auth.uid()
  and active and approval_status='approved' and role='supervisor' for share;
 if not found or actor.department_id is null then
  raise exception 'Cuenta no autorizada' using errcode='42501';
 end if;
 select * into target from public.work_records where id=p_record_id
  and owner_id=actor.id and department_id=actor.department_id and status='borrador'
  and kind in ('tareo','salida','acompanamiento');
 if not found or jsonb_typeof(p_expected) is distinct from 'object' then
  raise exception 'El borrador no está disponible' using errcode='42501';
 end if;
 for item in select r.* from public.work_records r
  where r.owner_id=actor.id and r.kind=target.kind and (
   (r.kind='tareo' and coalesce(r.jornada_date,r.work_date)=coalesce(target.jornada_date,target.work_date))
   or (r.kind='salida' and r.department_id=actor.department_id and r.work_date=target.work_date)
   or (r.kind='acompanamiento' and r.id=target.id))
  order by r.id for update
 loop
  if item.status is distinct from 'borrador' or item.department_id is distinct from actor.department_id
   or item.updated_at is null or item.updated_at is distinct from (p_expected->>item.id::text)::timestamptz then
   raise exception 'El borrador cambió. Actualiza y vuelve a revisarlo.';
  end if;
  if item.kind='tareo' then
   perform tareo360_execution.assert_month_open(actor.id,coalesce(item.jornada_date,item.work_date));
  end if;
  ids:=array_append(ids,item.id);
 end loop;
 if not (target.id=any(ids)) or cardinality(ids)<>(select count(*) from jsonb_object_keys(p_expected)) then
  raise exception 'La jornada cambió. Actualiza y vuelve a revisarla.';
 end if;
 perform set_config('tareo360.delete_own_draft','authorized',true);
 delete from public.work_records where id=any(ids) and owner_id=actor.id
  and department_id=actor.department_id and status='borrador';
 get diagnostics removed=row_count;
 perform set_config('tareo360.delete_own_draft','',true);
 if removed<>cardinality(ids) then raise exception 'No se pudo eliminar el borrador completo'; end if;
 return removed;
end
$$;
revoke all on function public.delete_own_draft(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.delete_own_draft(uuid,jsonb) to authenticated;
