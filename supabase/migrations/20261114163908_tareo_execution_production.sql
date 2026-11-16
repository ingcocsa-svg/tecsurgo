-- Incremental production migration after the approved team migration.
-- No source records are backfilled or rewritten. Derived reservations may reject
-- pre-existing overlaps. Review historical overnight interpretation first.
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';
do $preflight$
begin
 if to_regclass('public.team_assignments') is null or
    to_regclass('tareo360_team.assignment_audit') is null or
    to_regprocedure('tareo360_team.can_access_record(uuid,uuid,date,boolean)') is null or
    not exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_assigned_team_update' and not polpermissive) then
  raise exception 'Requiere migración productiva de equipos y su RLS restrictiva';end if;
 if to_regprocedure('public.admin_create_team_assignment(uuid,uuid,date,text)') is null or
    to_regprocedure('public.admin_close_team_assignment(uuid,bigint,date,text)') is null then
  raise exception 'Falta administración productiva de equipos';end if;
 if to_regnamespace('tareo360_execution') is not null then raise exception 'Ya existe el módulo; no reaplicar ni sobrescribir';end if;
 if not exists(select 1 from pg_trigger t join pg_proc p on p.oid=t.tgfoid join pg_namespace n on n.oid=p.pronamespace
  where t.tgrelid='public.work_records'::regclass and t.tgname='record_no_overlap' and t.tgenabled='O' and p.proname='prevent_overlap' and n.nspname in ('public','tareo_private')) then
  raise exception 'Revisar función y trigger de superposición existentes';end if;
 if not exists(select 1 from pg_trigger t join pg_proc p on p.oid=t.tgfoid where t.tgrelid='public.work_records'::regclass and t.tgname='record_write_authorization' and t.tgenabled='O' and p.proname='prevent_unauthorized_record_change') or
    not exists(select 1 from pg_trigger where tgrelid='public.work_records'::regclass and tgname='record_audit_log' and tgenabled='O') then
  raise exception 'Falta autorización o auditoría histórica';end if;
 if not exists(select 1 from pg_constraint where conrelid='public.work_records'::regclass and conname='work_records_duration_minutes_check' and contype='c') then
  raise exception 'Revisar restricción histórica de duración';end if;
end $preflight$;
lock table public.work_records in access exclusive mode;
create schema tareo360_execution;
revoke all on schema tareo360_execution from public,anon,authenticated;
grant usage on schema tareo360_execution to authenticated;
create extension if not exists btree_gist;

alter table public.work_records
 add column execution_version smallint,
 add column execution_start timestamptz,
 add column execution_end timestamptz,
 add column jornada_date date,
 add column record_revision bigint not null default 0,
 add column client_request_id uuid,
 add constraint execution_version_valid check(execution_version is null or (kind='tareo' and execution_version=1)),
 add constraint execution_legacy_unchanged check(execution_version is not distinct from 1 or (execution_start is null and execution_end is null and jornada_date is null and client_request_id is null)),
 add constraint activity_request_unique unique(owner_id,client_request_id);
alter table public.work_records drop constraint work_records_duration_minutes_check;
alter table public.work_records add constraint work_duration_compatible check(duration_minutes is null or duration_minutes between 0 and case when execution_version=1 then 2147483647 else 1439 end);

-- No second state column: planned/running/finished is derived from the timestamps.
create function tareo360_execution.interval_of(r public.work_records) returns tstzrange
 language plpgsql immutable set search_path='' as $$
declare s timestamptz;e timestamptz;anchor time;
begin
 if r.kind<>'tareo' then return null;end if;
 if r.execution_version=1 then
  if r.execution_start is null then return null;end if;
  return tstzrange(r.execution_start,r.execution_end,'[)');
 end if;
 if r.start_time is null then return null;end if;
 begin anchor:=substring(coalesce(r.shift,'') from '([0-9]{2}:[0-9]{2})')::time;
 exception when others then anchor:=null;end;
 s:=(r.work_date+r.start_time) at time zone 'America/Lima';
 if anchor is not null and r.start_time<anchor then s:=s+interval '1 day';end if;
 if r.end_time is not null then
  e:=(r.work_date+r.end_time) at time zone 'America/Lima';
  if anchor is not null and r.end_time<anchor then e:=e+interval '1 day';end if;
  if e<=s then e:=e+interval '1 day';end if;
 end if;
 return tstzrange(s,e,'[)');
end $$;
revoke all on function tareo360_execution.interval_of(public.work_records) from public,anon,authenticated;

-- Exclusion is checked by PostgreSQL under concurrent writes, across all dates
-- and jornada IDs for this supervisor. Adjacent [start,end) ranges are allowed.
create table tareo360_execution.reservations(
 record_id uuid primary key references public.work_records(id) on delete cascade,
 owner_id uuid not null references public.profiles(id),
 occupied tstzrange not null,
 exclude using gist(owner_id with =,occupied with &&)
);
alter table tareo360_execution.reservations enable row level security;
revoke all on tareo360_execution.reservations from public,anon,authenticated;
insert into tareo360_execution.reservations(record_id,owner_id,occupied)
 select id,owner_id,tareo360_execution.interval_of(r) from public.work_records r
 where tareo360_execution.interval_of(r) is not null;

create function tareo360_execution.guard_activity() returns trigger
 language plpgsql security definer set search_path='' as $$
declare actor public.profiles; operational_changed boolean;
begin
 select * into actor from public.profiles where id=(select auth.uid()) and active and approval_status='approved';
 if actor.id is null then raise exception 'Cuenta no autorizada';end if;
 if tg_op='UPDATE' then new.record_revision:=old.record_revision+1;else new.record_revision:=0;end if;
 if new.kind<>'tareo' then return new;end if;
 if (new.execution_version=1 or (tg_op='UPDATE' and old.execution_version=1))
    and current_setting('tareo360.execution_rpc',true) is distinct from 'authorized' then
  raise exception 'Usa la RPC de tareo para registros con horario real' using errcode='42501';end if;
 if tg_op='UPDATE' then
  if new.client_request_id is distinct from old.client_request_id then raise exception 'No cambiar la clave de solicitud';end if;
  if old.execution_version=1 and new.execution_version is distinct from 1 then raise exception 'No volver al formato antiguo';end if;
  operational_changed:=(to_jsonb(new)-array['updated_at','record_revision','status']) is distinct from (to_jsonb(old)-array['updated_at','record_revision','status']);
  if new.owner_id<>actor.id and actor.role<>'admin' and operational_changed then raise exception 'El jefe solo revisa el estado del equipo asignado';end if;
  if old.status='aprobado' and (actor.role='supervisor' or (operational_changed and new.status<>'observado')) then raise exception 'Registro aprobado: solicitar observación antes de corregir';end if;
  if old.status='aprobado' and new.status<>'aprobado' and actor.role='admin' and length(btrim(coalesce(new.comments,'')))<10 then raise exception 'Documenta el motivo de reapertura';end if;
 end if;
 if new.execution_version=1 then
  if new.jornada_date is null or new.jornada_date>new.work_date then raise exception 'Fecha de jornada inválida';end if;
  if new.execution_start is null and new.execution_end is not null then raise exception 'Falta inicio de actividad';end if;
  if new.execution_start is not null and (not isfinite(new.execution_start) or (new.execution_start at time zone 'America/Lima')::date<>new.work_date or date_trunc('minute',new.execution_start)<>new.execution_start) then raise exception 'Inicio y fecha real no coinciden';end if;
  if new.execution_end is not null and (not isfinite(new.execution_end) or new.execution_end<=new.execution_start or date_trunc('minute',new.execution_end)<>new.execution_end) then raise exception 'El fin debe ser posterior al inicio, en minutos completos';end if;
  new.start_time:=(new.execution_start at time zone 'America/Lima')::time;
  new.end_time:=(new.execution_end at time zone 'America/Lima')::time;
  new.duration_minutes:=extract(epoch from(new.execution_end-new.execution_start))/60;
 end if;
 if new.status in('enviado','aprobado') and (tg_op='INSERT' or new.status is distinct from old.status or new.execution_version=1) then
  if nullif(btrim(new.task_detail),'') is null or new.start_time is null or new.end_time is null then raise exception 'Completa la actividad antes de enviarla o aprobarla';end if;
 end if;
 return new;
end $$;
revoke all on function tareo360_execution.guard_activity() from public,anon,authenticated;
-- Normalize first; retain the historical authorization and audit triggers.
create trigger record_00_execution_guard before insert or update on public.work_records
 for each row execute function tareo360_execution.guard_activity();

create function tareo360_execution.reserve_activity() returns trigger
 language plpgsql security definer set search_path='' as $$
declare band tstzrange;
begin
 band:=tareo360_execution.interval_of(new);
 delete from tareo360_execution.reservations where record_id=new.id;
 if band is not null then
  insert into tareo360_execution.reservations(record_id,owner_id,occupied) values(new.id,new.owner_id,band);
 end if;
 return new;
exception when exclusion_violation then
 raise exception 'Cruce de horario: ya existe una actividad del supervisor en ese intervalo. Actualiza la consulta; si está abierta, finalízala primero.' using errcode='23P01';
end $$;
revoke all on function tareo360_execution.reserve_activity() from public,anon,authenticated;
drop trigger record_no_overlap on public.work_records;
create trigger record_no_overlap after insert or update on public.work_records
 for each row execute function tareo360_execution.reserve_activity();

-- INVOKER: all writes still pass RLS, team scope, ownership and audit triggers.
-- One transaction for up to 50 planned activities. Expected revision prevents
-- lost updates. Stable request UUID prevents duplicates after a network retry.
create function public.save_tareo_activities(p_records jsonb) returns jsonb
 language plpgsql security invoker set search_path='' as $$
declare item jsonb;previous public.work_records;written public.work_records;result jsonb:='[]';actor public.profiles;request uuid;
begin
 if jsonb_typeof(p_records)<>'array' or jsonb_array_length(p_records) not between 1 and 50 then raise exception 'Envía entre 1 y 50 actividades';end if;
 select * into actor from public.profiles where id=(select auth.uid()) and active and approval_status='approved';
 if actor.id is null then raise exception 'Cuenta no autorizada';end if;
 perform set_config('tareo360.execution_rpc','authorized',true);
 for item in select value from jsonb_array_elements(p_records) loop
  if nullif(btrim(item->>'task_detail'),'') is null then raise exception 'Escribe el detalle de cada actividad';end if;
  if nullif(item->>'id','') is not null then
   select * into previous from public.work_records where id=(item->>'id')::uuid and kind='tareo' for update;
   if not found then raise exception 'Registro no disponible o no autorizado';end if;
   if (item->>'expected_revision')::bigint is distinct from previous.record_revision then raise exception 'Otra sesión modificó la actividad. Actualiza antes de guardar.' using errcode='40001';end if;
   update public.work_records set work_date=(item->>'work_date')::date,jornada_date=(item->>'jornada_date')::date,
    execution_version=1,execution_start=(item->>'execution_start')::timestamptz,execution_end=(item->>'execution_end')::timestamptz,
    status=item->>'status',unit_name=item->>'unit_name',service_name=item->>'service_name',sst=item->>'sst',task_detail=btrim(item->>'task_detail'),parameter=item->>'parameter',comments=item->>'comments'
    where id=previous.id returning * into written;
   if not found then raise exception 'No autorizado para modificar este registro';end if;
  else
   request:=(item->>'client_request_id')::uuid;
   if request is null then raise exception 'Falta clave estable de solicitud';end if;
   -- Serialize identical requests, including two concurrent retries.
   perform pg_advisory_xact_lock(hashtextextended(actor.id::text||request::text,0));
   select * into written from public.work_records where owner_id=actor.id and client_request_id=request;
   if found then
    if row(written.task_detail,written.work_date,written.jornada_date,written.status,written.execution_start,written.execution_end,written.unit_name,written.service_name,written.sst,written.parameter,written.comments)
       is distinct from row(btrim(item->>'task_detail'),(item->>'work_date')::date,(item->>'jornada_date')::date,item->>'status',(item->>'execution_start')::timestamptz,(item->>'execution_end')::timestamptz,item->>'unit_name',item->>'service_name',item->>'sst',item->>'parameter',item->>'comments') then
     raise exception 'Solicitud reutilizada con datos diferentes; actualiza la consulta';end if;
   else
    insert into public.work_records(owner_id,department_id,kind,work_date,jornada_date,execution_version,execution_start,execution_end,client_request_id,status,unit_name,service_name,sst,task_detail,parameter,comments)
     values(actor.id,actor.department_id,'tareo',(item->>'work_date')::date,(item->>'jornada_date')::date,1,(item->>'execution_start')::timestamptz,(item->>'execution_end')::timestamptz,request,item->>'status',item->>'unit_name',item->>'service_name',item->>'sst',btrim(item->>'task_detail'),item->>'parameter',item->>'comments') returning * into written;
   end if;
  end if;
  result:=result||jsonb_build_array(to_jsonb(written));
 end loop;
 return result;
end $$;
revoke all on function public.save_tareo_activities(jsonb) from public,anon,authenticated;
grant execute on function public.save_tareo_activities(jsonb) to authenticated;
create function public.review_tareo_activity(p_id uuid,p_status text,p_expected_revision bigint) returns jsonb
 language plpgsql security invoker set search_path='' as $$
declare previous public.work_records;written public.work_records;
begin
 if p_status not in('aprobado','observado') then raise exception 'Estado de revisión inválido';end if;
 perform set_config('tareo360.execution_rpc','authorized',true);
 select * into previous from public.work_records where id=p_id and kind='tareo' for update;
 if not found then raise exception 'Registro no disponible o no autorizado';end if;
 if previous.record_revision is distinct from p_expected_revision then raise exception 'Otra sesión modificó la actividad. Actualiza antes de revisar.' using errcode='40001';end if;
 update public.work_records set status=p_status where id=p_id returning * into written;
 if not found then raise exception 'Revisión no autorizada';end if;
 return to_jsonb(written);
end $$;
revoke all on function public.review_tareo_activity(uuid,text,bigint) from public,anon,authenticated;
grant execute on function public.review_tareo_activity(uuid,text,bigint) to authenticated;
create function public.tareo_execution_status() returns integer language sql stable security invoker set search_path='' as $$
 select case when tareo_private.is_active() then 1 else null end
$$;
revoke all on function public.tareo_execution_status() from public,anon,authenticated;
grant execute on function public.tareo_execution_status() to authenticated;
commit;
