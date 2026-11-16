-- Local review: additive policy, no historical rows rewritten.
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $preflight$ begin
 if to_regclass('tareo360_execution.reservations') is null or
    to_regprocedure('public.save_tareo_activities(jsonb)') is null or
    to_regclass('public.record_audit') is null then
  raise exception 'Requiere el módulo de tareo y la auditoría existentes';
 end if;
end $preflight$;

-- Configuration is maintained by a database administrator. No Data API grants
-- are given to clients, and the default keeps all historical periods open.
create table tareo360_execution.closing_policy (
 singleton boolean primary key default true check (singleton),
 mode text not null default 'disabled' check (mode in ('disabled','enforced')),
 working_days smallint not null default 3 check (working_days between 1 and 31),
 calendar_version text not null default '',
 updated_at timestamptz not null default now()
);
insert into tareo360_execution.closing_policy(singleton) values(true);
create table tareo360_execution.closing_calendar (
 work_day date primary key,
 is_working boolean not null,
 source text not null check (length(btrim(source))>0),
 calendar_version text not null check (length(btrim(calendar_version))>0)
);
create table tareo360_execution.closing_exceptions (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null references public.profiles(id),
 work_month date not null check (extract(day from work_month)=1),
 allowed_until timestamptz not null,
 approved_by uuid not null references public.profiles(id),
 approved_at timestamptz not null default now(),
 reason text not null check (length(btrim(reason))>=10),
 check (approved_by<>owner_id),
 check (allowed_until>approved_at)
);
create index closing_exceptions_lookup on tareo360_execution.closing_exceptions(owner_id,work_month,allowed_until);
create function tareo360_execution.guard_closing_exception() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.profiles p where p.id=new.approved_by
   and p.active and p.approval_status='approved' and p.role in ('admin','jefe')) then
  raise exception 'La excepción requiere aprobación de un jefe o administrador activo';
 end if;
 return new;
end $$;
revoke all on function tareo360_execution.guard_closing_exception() from public,anon,authenticated;
create trigger closing_exception_guard before insert or update on tareo360_execution.closing_exceptions
 for each row execute function tareo360_execution.guard_closing_exception();
alter table tareo360_execution.closing_policy enable row level security;
alter table tareo360_execution.closing_calendar enable row level security;
alter table tareo360_execution.closing_exceptions enable row level security;
revoke all on tareo360_execution.closing_policy,tareo360_execution.closing_calendar,tareo360_execution.closing_exceptions from public,anon,authenticated;

create function tareo360_execution.assert_month_open(p_owner uuid,p_date date) returns void
 language plpgsql security definer set search_path='' as $$
declare cfg tareo360_execution.closing_policy; day_cursor date; deadline date; counted integer:=0; calendar_row tareo360_execution.closing_calendar;
begin
 select * into cfg from tareo360_execution.closing_policy where singleton;
 if cfg.mode='disabled' then return;end if;
 if cfg.mode is distinct from 'enforced' or nullif(btrim(cfg.calendar_version),'') is null then
  raise exception 'Política de cierre sin calendario validado';end if;
 day_cursor:=(date_trunc('month',p_date::timestamp)+interval '1 month')::date;
 for i in 1..93 loop
  select * into calendar_row from tareo360_execution.closing_calendar where work_day=day_cursor and calendar_version=cfg.calendar_version;
  if not found then raise exception 'Calendario de cierre incompleto para %',day_cursor;end if;
  if calendar_row.is_working then counted:=counted+1;end if;
  if counted=cfg.working_days then deadline:=day_cursor;exit;end if;
  day_cursor:=day_cursor+1;
 end loop;
 if deadline is null then raise exception 'Calendario sin suficientes días hábiles';end if;
 if now() < ((deadline+1)::timestamp at time zone 'America/Lima') then return;end if;
 if exists(select 1 from tareo360_execution.closing_exceptions e
   where e.owner_id=p_owner and e.work_month=date_trunc('month',p_date::timestamp)::date
     and e.allowed_until>=now() and e.approved_at<=now()) then return;end if;
 raise exception 'Mes cerrado para %. Solicita una excepción autorizada.',to_char(p_date,'YYYY-MM') using errcode='P0001';
end $$;
revoke all on function tareo360_execution.assert_month_open(uuid,date) from public,anon,authenticated;

create or replace function tareo360_execution.guard_activity() returns trigger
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
  if new.execution_start is not null and (not isfinite(new.execution_start) or (new.execution_start at time zone 'America/Lima')::date<>new.work_date or date_trunc('minute',new.execution_start)<>new.execution_start or new.execution_start>now()) then raise exception 'Inicio real inválido o futuro';end if;
  if new.execution_end is not null and (not isfinite(new.execution_end) or new.execution_end<=new.execution_start or date_trunc('minute',new.execution_end)<>new.execution_end or new.execution_end>now()) then raise exception 'Fin real inválido o futuro';end if;
  new.start_time:=(new.execution_start at time zone 'America/Lima')::time;
  new.end_time:=(new.execution_end at time zone 'America/Lima')::time;
  new.duration_minutes:=extract(epoch from(new.execution_end-new.execution_start))/60;
 end if;
 if new.status in('enviado','aprobado') and (tg_op='INSERT' or new.status is distinct from old.status or new.execution_version=1) then
  if nullif(btrim(new.task_detail),'') is null or new.start_time is null or new.end_time is null then raise exception 'Completa la actividad antes de enviarla o aprobarla';end if;
 end if;
 if tg_op='INSERT' or operational_changed or new.status in ('borrador','enviado') and new.status is distinct from old.status then
  if tg_op='UPDATE' and old.work_date is distinct from new.work_date then
   perform tareo360_execution.assert_month_open(new.owner_id,old.work_date);
  end if;
  perform tareo360_execution.assert_month_open(new.owner_id,new.work_date);
 end if;
 return new;
end $$;

create or replace function public.save_tareo_activities(p_records jsonb) returns jsonb
 language plpgsql security invoker set search_path='' as $$
declare item jsonb;previous public.work_records;written public.work_records;result jsonb:='[]';actor public.profiles;request uuid;detail text;
begin
 if jsonb_typeof(p_records)<>'array' or jsonb_array_length(p_records) not between 1 and 50 then raise exception 'Envía entre 1 y 50 actividades';end if;
 select * into actor from public.profiles where id=(select auth.uid()) and active and approval_status='approved';
 if actor.id is null then raise exception 'Cuenta no autorizada';end if;
 perform set_config('tareo360.execution_rpc','authorized',true);
 for item in select value from jsonb_array_elements(p_records) loop
  detail:=btrim(coalesce(item->>'task_detail',''));
  if detail='' and item->>'status'<>'borrador' then raise exception 'Escribe el detalle de cada actividad';end if;
  if nullif(item->>'id','') is not null then
   select * into previous from public.work_records where id=(item->>'id')::uuid and kind='tareo' for update;
   if not found then raise exception 'Registro no disponible o no autorizado';end if;
   if (item->>'expected_revision')::bigint is distinct from previous.record_revision then raise exception 'Otra sesión modificó la actividad. Actualiza antes de guardar.' using errcode='40001';end if;
   update public.work_records set work_date=(item->>'work_date')::date,jornada_date=(item->>'jornada_date')::date,
    execution_version=1,execution_start=(item->>'execution_start')::timestamptz,execution_end=(item->>'execution_end')::timestamptz,
    status=item->>'status',unit_name=item->>'unit_name',service_name=item->>'service_name',sst=item->>'sst',task_detail=detail,parameter=item->>'parameter',comments=item->>'comments'
    where id=previous.id returning * into written;
   if not found then raise exception 'No autorizado para modificar este registro';end if;
  else
   request:=(item->>'client_request_id')::uuid;
   if request is null then raise exception 'Falta clave estable de solicitud';end if;
   perform pg_advisory_xact_lock(hashtextextended(actor.id::text||request::text,0));
   select * into written from public.work_records where owner_id=actor.id and client_request_id=request;
   if found then
    if row(written.task_detail,written.work_date,written.jornada_date,written.status,written.execution_start,written.execution_end,written.unit_name,written.service_name,written.sst,written.parameter,written.comments)
       is distinct from row(detail,(item->>'work_date')::date,(item->>'jornada_date')::date,item->>'status',(item->>'execution_start')::timestamptz,(item->>'execution_end')::timestamptz,item->>'unit_name',item->>'service_name',item->>'sst',item->>'parameter',item->>'comments') then
     raise exception 'Solicitud reutilizada con datos diferentes; actualiza la consulta';end if;
   else
    insert into public.work_records(owner_id,department_id,kind,work_date,jornada_date,execution_version,execution_start,execution_end,client_request_id,status,unit_name,service_name,sst,task_detail,parameter,comments)
     values(actor.id,actor.department_id,'tareo',(item->>'work_date')::date,(item->>'jornada_date')::date,1,(item->>'execution_start')::timestamptz,(item->>'execution_end')::timestamptz,request,item->>'status',item->>'unit_name',item->>'service_name',item->>'sst',detail,item->>'parameter',item->>'comments') returning * into written;
   end if;
  end if;
  result:=result||jsonb_build_array(to_jsonb(written));
 end loop;
 return result;
end $$;

create or replace function public.review_tareo_activity(p_id uuid,p_status text,p_expected_revision bigint) returns jsonb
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

commit;
