-- Atomic jornada editing, safe activity removal and whole-journey review.
begin;
set local lock_timeout='5s';
set local statement_timeout='20s';

alter table public.work_records
 add column if not exists journey_comment text,
 add column if not exists review_comment text;
comment on column public.work_records.journey_comment is 'Observación general compartida por todas las actividades de una jornada.';
comment on column public.work_records.review_comment is 'Motivo de observación del jefe, compartido por las actividades de la jornada.';

create or replace function tareo360_execution.guard_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare actor public.profiles; operational_changed boolean;
begin
 select * into actor from public.profiles where id=(select auth.uid()) and active and approval_status='approved';
 if actor.id is null then raise exception 'Cuenta no autorizada';end if;
 if new.kind='tareo' then
  perform tareo_private.assert_client_build(nullif(current_setting('tareo360.client_build',true),'')::bigint);
 end if;
 if tg_op='UPDATE' then new.record_revision:=old.record_revision+1;else new.record_revision:=0;end if;
 if new.kind<>'tareo' then return new;end if;
 if (new.execution_version=1 or (tg_op='UPDATE' and old.execution_version=1))
    and current_setting('tareo360.execution_rpc',true) is distinct from 'authorized' then
  raise exception 'Usa la RPC de tareo para registros con horario real' using errcode='42501';end if;
 if tg_op='UPDATE' then
  if new.client_request_id is distinct from old.client_request_id then raise exception 'No cambiar la clave de solicitud';end if;
  if old.execution_version=1 and new.execution_version is distinct from 1 then raise exception 'No volver al formato antiguo';end if;
  operational_changed:=(to_jsonb(new)-array['updated_at','record_revision','status','review_comment']) is distinct from (to_jsonb(old)-array['updated_at','record_revision','status','review_comment']);
  if new.owner_id<>actor.id and actor.role<>'admin' and operational_changed then raise exception 'El jefe solo revisa el estado del equipo asignado';end if;
  if actor.role='asistente_operativo' and (new.owner_id=actor.id or new.department_id is distinct from actor.department_id or new.status<>'observado' or old.status not in ('enviado','observado') or length(btrim(coalesce(new.review_comment,'')))<10 or operational_changed) then raise exception 'El asistente operativo solo puede devolver registros de su departamento con un motivo; no puede aprobar ni editar datos';end if;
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
end
$function$;

-- Allow saving corrections without clearing OBSERVADO before resubmission.
CREATE OR REPLACE FUNCTION tareo_private.prevent_unauthorized_record_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare editor_role text; editor_dept uuid;
begin
 select role,department_id into editor_role,editor_dept from public.profiles where id=auth.uid() and active;
 if editor_role is null then raise exception 'Cuenta no autorizada';end if;
 if tg_op='INSERT' then
  -- La hora de creacion no puede ser fijada por el navegador.
  new.created_at := now();
  new.updated_at := now();
  if new.owner_id<>auth.uid() then raise exception 'Solo puedes crear tus propios registros';end if;
  if new.status='aprobado' then raise exception 'Un registro nuevo no puede iniciar aprobado';end if;
  if new.status='observado' and not exists(select 1 from public.work_records r where r.owner_id=new.owner_id and r.kind='tareo' and coalesce(r.jornada_date,r.work_date)=coalesce(new.jornada_date,new.work_date) and r.status='observado') then raise exception 'Una actividad nueva solo puede añadirse a una jornada ya observada';end if;
 else
  if new.created_at is distinct from old.created_at then
   raise exception 'La fecha de creacion no se puede modificar';
  end if;
  if new.owner_id<>old.owner_id or new.department_id is distinct from old.department_id or new.kind<>old.kind then
   raise exception 'La propiedad, departamento y tipo no se pueden reasignar';
  end if;
  if editor_role='supervisor' and old.status='aprobado' then raise exception 'Registro aprobado: solo lectura'; end if;
  if editor_role='supervisor' and new.status in('aprobado','observado') and not (old.status='observado' and new.status='observado') then raise exception 'Solo un revisor puede aprobar u observar'; end if;
  if editor_role='jefe' and new.department_id is distinct from editor_dept then raise exception 'Departamento no autorizado';end if;
  if editor_role='asistente_operativo' then
   if new.owner_id=auth.uid() or new.department_id is distinct from editor_dept or new.status<>'observado' or old.status not in ('enviado','observado') or length(btrim(coalesce(new.review_comment,'')))<10 then
    raise exception 'El asistente operativo solo puede devolver registros del departamento con un motivo de al menos 10 caracteres';end if;
   if row(new.work_date,new.shift,new.unit_name,new.service_name,new.sst,new.contractor,new.foreman,new.task_detail,new.parameter,new.start_time,new.end_time,new.duration_minutes,new.comments,new.crew,new.displacements)
      is distinct from row(old.work_date,old.shift,old.unit_name,old.service_name,old.sst,old.contractor,old.foreman,old.task_detail,old.parameter,old.start_time,old.end_time,old.duration_minutes,old.comments,old.crew,old.displacements) then
    raise exception 'El asistente operativo no puede modificar datos del registro';
   end if;
  end if;
  if editor_role='jefe' and new.owner_id<>auth.uid() then
    -- El jefe no puede volver al estado borrador ni enviar por el supervisor.
    if new.status not in ('aprobado','observado') then
      raise exception 'El jefe solo puede aprobar u observar registros ajenos';
    end if;
    if old.status not in ('enviado','observado') then
      raise exception 'Solo se revisan registros previamente enviados u observados';
    end if;
    if row(new.work_date,new.shift,new.unit_name,new.service_name,new.sst,new.contractor,new.foreman,new.task_detail,new.parameter,new.start_time,new.end_time,new.duration_minutes,new.comments,new.crew,new.displacements)
       is distinct from row(old.work_date,old.shift,old.unit_name,old.service_name,old.sst,old.contractor,old.foreman,old.task_detail,old.parameter,old.start_time,old.end_time,old.duration_minutes,old.comments,old.crew,old.displacements) then
       raise exception 'El jefe solo puede revisar el estado de registros del equipo';
    end if;
  end if;
 end if;
 return new;
end;$function$;

-- A delete is possible only inside the versioned journey RPC and only for
-- the supervisor's own draft/observed execution activity. The audit trigger
-- and reservation FK preserve history and free the occupied interval.
create or replace function tareo360_execution.guard_activity_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare actor public.profiles;
begin
 select * into actor from public.profiles
 where id=(select auth.uid()) and active and approval_status='approved';
 if actor.id is null or actor.role not in ('supervisor','admin') or actor.id<>old.owner_id then
  raise exception 'Solo el supervisor propietario puede quitar esta actividad';
 end if;
 if old.kind<>'tareo' or old.execution_version is distinct from 1 then
  raise exception 'Solo se pueden quitar actividades nuevas del Tareo';
 end if;
 if old.status not in ('borrador','observado') then
  raise exception 'Solo se pueden quitar actividades de jornadas en borrador u observadas';
 end if;
 if current_setting('tareo360.execution_rpc',true) is distinct from 'authorized' then
  raise exception 'Usa el guardado de jornada para quitar una actividad' using errcode='42501';
 end if;
 perform tareo_private.assert_client_build(nullif(current_setting('tareo360.client_build',true),'')::bigint);
 return old;
end
$function$;
revoke all on function tareo360_execution.guard_activity_delete() from public,anon,authenticated;
drop trigger if exists record_00_execution_delete_guard on public.work_records;
create trigger record_00_execution_delete_guard before delete on public.work_records
 for each row execute function tareo360_execution.guard_activity_delete();

grant delete on public.work_records to authenticated;
-- PostgreSQL requires at least one permissive DELETE policy; the restrictive
-- guard below then narrows it to the atomic journey RPC only.
drop policy if exists records_tareo_delete_allow on public.work_records;
create policy records_tareo_delete_allow on public.work_records
 as permissive for delete to authenticated
 using (kind='tareo' and execution_version=1 and owner_id=(select auth.uid())
  and status in ('borrador','observado'));
drop policy if exists records_tareo_delete_guard on public.work_records;
create policy records_tareo_delete_guard on public.work_records
 as restrictive for delete to authenticated
 using (kind='tareo' and execution_version=1 and owner_id=(select auth.uid())
  and status in ('borrador','observado')
  and current_setting('tareo360.execution_rpc',true)='authorized');

CREATE OR REPLACE FUNCTION tareo_private.assert_client_build(p_client_build bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_required_build bigint;
begin
 select policy.required_build into v_required_build from tareo_private.client_build_policy policy where policy.app_key='tareo360';
 if v_required_build is null or (p_client_build is distinct from v_required_build and p_client_build is distinct from 20261204230000) then
  raise exception 'La versión de TAREO360 está desactualizada. Actualiza la página con Ctrl+F5 antes de registrar o revisar.' using errcode='55000';
 end if;
end
$function$
;

-- The row-level writer is now an internal step of the atomic jornada RPC.
CREATE OR REPLACE FUNCTION public.save_tareo_activities(p_records jsonb, p_client_build bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 item jsonb;
 previous public.work_records;
 written public.work_records;
 result jsonb := '[]';
 actor public.profiles;
 request uuid;
 detail text;
 journey_date date;
 journey_state_count integer;
begin
 select * into actor
 from public.profiles
 where id=(select auth.uid()) and active and approval_status='approved';

 if actor.id is null then
  raise exception 'Cuenta no autorizada';
 end if;

 perform tareo_private.assert_client_build(p_client_build);
 perform set_config('tareo360.client_build',p_client_build::text,true);

 if jsonb_typeof(p_records)<>'array' or jsonb_array_length(p_records) not between 1 and 50 then
  raise exception 'Envía entre 1 y 50 actividades';
 end if;

 perform set_config('tareo360.execution_rpc','authorized',true);

 for item in select value from jsonb_array_elements(p_records) loop
  detail:=btrim(coalesce(item->>'task_detail',''));

  if detail='' and item->>'status'<>'borrador' then
   raise exception 'Escribe el detalle de cada actividad';
  end if;

  if nullif(item->>'id','') is not null then
   select * into previous
   from public.work_records
   where id=(item->>'id')::uuid and kind='tareo'
   for update;

   if not found then
    raise exception 'Registro no disponible o no autorizado';
   end if;

   if (item->>'expected_revision')::bigint is distinct from previous.record_revision then
    -- Identical retries after a committed update return the existing row.
    if row(previous.work_date,previous.jornada_date,previous.execution_start,previous.execution_end,
           previous.status,previous.unit_name,previous.service_name,previous.sst,
           previous.task_detail,previous.parameter,previous.comments)
       is not distinct from
       row((item->>'work_date')::date,(item->>'jornada_date')::date,
           (item->>'execution_start')::timestamptz,(item->>'execution_end')::timestamptz,
           item->>'status',item->>'unit_name',item->>'service_name',item->>'sst',
           detail,item->>'parameter',item->>'comments') then
      written:=previous;
    else
      raise exception 'Otra sesión modificó la actividad. Actualiza antes de guardar.'
       using errcode='40001';
    end if;
   else
    update public.work_records
    set work_date=(item->>'work_date')::date,
     jornada_date=(item->>'jornada_date')::date,
     execution_version=1,
     execution_start=(item->>'execution_start')::timestamptz,
     execution_end=(item->>'execution_end')::timestamptz,
     status=item->>'status',
     unit_name=item->>'unit_name',
     service_name=item->>'service_name',
     sst=item->>'sst',
     task_detail=detail,
     parameter=item->>'parameter',
     comments=item->>'comments'
    where id=previous.id
    returning * into written;

    if not found then
     raise exception 'No autorizado para modificar este registro';
    end if;
   end if;
  else
   request:=(item->>'client_request_id')::uuid;
   if request is null then
    raise exception 'Falta clave estable de solicitud';
   end if;

   perform pg_advisory_xact_lock(hashtextextended(actor.id::text||request::text,0));

   select * into written
   from public.work_records
   where owner_id=actor.id and client_request_id=request;

   if found then
    if row(written.task_detail,written.work_date,written.jornada_date,written.status,written.execution_start,written.execution_end,written.unit_name,written.service_name,written.sst,written.parameter,written.comments)
       is distinct from row(detail,(item->>'work_date')::date,(item->>'jornada_date')::date,item->>'status',(item->>'execution_start')::timestamptz,(item->>'execution_end')::timestamptz,item->>'unit_name',item->>'service_name',item->>'sst',item->>'parameter',item->>'comments') then
     raise exception 'Solicitud reutilizada con datos diferentes; actualiza la consulta';
    end if;
   else
    insert into public.work_records(owner_id,department_id,kind,work_date,jornada_date,execution_version,execution_start,execution_end,client_request_id,status,unit_name,service_name,sst,task_detail,parameter,comments)
    values(actor.id,actor.department_id,'tareo',(item->>'work_date')::date,(item->>'jornada_date')::date,1,(item->>'execution_start')::timestamptz,(item->>'execution_end')::timestamptz,request,item->>'status',item->>'unit_name',item->>'service_name',item->>'sst',detail,item->>'parameter',item->>'comments')
    returning * into written;
   end if;
  end if;

  result:=result||jsonb_build_array(to_jsonb(written));
 end loop;

 for journey_date in select distinct coalesce(nullif(x.value->>'jornada_date','')::date,nullif(x.value->>'work_date','')::date) from jsonb_array_elements(p_records) as x(value) loop
  select count(distinct status)::integer into journey_state_count
  from public.work_records where owner_id=actor.id and kind='tareo'
   and coalesce(jornada_date,work_date)=journey_date;
  if journey_state_count<>1 then raise exception 'Todas las actividades de una jornada deben compartir el mismo estado';end if;
 end loop;
 return result;
end
$function$;

revoke all on function public.save_tareo_activities(jsonb,bigint) from public,anon;
grant execute on function public.save_tareo_activities(jsonb,bigint) to authenticated,service_role;

create or replace function public.review_tareo_activity(p_id uuid,p_status text,p_expected_revision bigint,p_client_build bigint)
returns jsonb language plpgsql security invoker set search_path='' as $function$
declare target public.work_records; expected jsonb; reviewed jsonb; selected jsonb;
begin
 if p_status='observado' then
  raise exception 'Actualiza la página para escribir el motivo de observación de toda la jornada' using errcode='55000';
 end if;
 if p_status<>'aprobado' then raise exception 'Estado de revisión inválido';end if;
 perform tareo_private.assert_client_build(p_client_build);
 select * into target from public.work_records where id=p_id and kind='tareo';
 if not found then raise exception 'Actividad no disponible o fuera de tu equipo';end if;
 if target.record_revision is distinct from p_expected_revision then
  raise exception 'Otra sesión modificó la actividad. Actualiza antes de revisar' using errcode='40001';
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'record_revision',r.record_revision)),'[]'::jsonb)
 into expected from public.work_records r
 where r.owner_id=target.owner_id and r.kind='tareo'
  and coalesce(r.jornada_date,r.work_date)=coalesce(target.jornada_date,target.work_date);
 reviewed:=public.review_tareo_journey(target.owner_id,coalesce(target.jornada_date,target.work_date),p_status,null,expected,p_client_build);
 select x.value into selected from jsonb_array_elements(reviewed) as x(value) where x.value->>'id'=p_id::text;
 return selected;
end
$function$;
revoke all on function public.review_tareo_activity(uuid,text,bigint,bigint) from public,anon;
grant execute on function public.review_tareo_activity(uuid,text,bigint,bigint) to authenticated,service_role;

create or replace function public.save_tareo_journey(
 p_owner_id uuid,
 p_jornada_date date,
 p_records jsonb,
 p_delete_ids jsonb,
 p_journey_comment text,
 p_client_build bigint
)
returns jsonb
language plpgsql
security invoker
set search_path=''
as $function$
declare
 actor public.profiles;
 item jsonb;
 removed jsonb;
 existing_count integer;
 existing_states integer;
 existing_status text;
 existing_review_comment text;
 target_status text;
 final_count integer;
 final_states integer;
 final_status text;
 v_comment text;
 result jsonb;
begin
 select * into actor from public.profiles
 where id=(select auth.uid()) and active and approval_status='approved';
 if actor.id is null or actor.id<>p_owner_id or actor.role not in ('supervisor','admin') then
  raise exception 'Solo puedes guardar tu propia jornada';
 end if;
 perform tareo_private.assert_client_build(p_client_build);
 perform set_config('tareo360.client_build',p_client_build::text,true);
 perform set_config('tareo360.execution_rpc','authorized',true);
 perform set_config('tareo360.journey_rpc','authorized',true);

 if p_jornada_date is null then raise exception 'Indica la fecha de la jornada';end if;
 if jsonb_typeof(p_records) is distinct from 'array' then raise exception 'Envía una lista de actividades';end if;
 if jsonb_array_length(p_records)>50 then raise exception 'La jornada admite hasta 50 actividades';end if;
 if p_delete_ids is null then p_delete_ids:='[]'::jsonb;end if;
 if jsonb_typeof(p_delete_ids) is distinct from 'array' then raise exception 'La lista de actividades por quitar no es válida';end if;
 if jsonb_array_length(p_delete_ids)>49 then raise exception 'La lista de actividades por quitar no es válida';end if;
 if jsonb_array_length(p_records)+jsonb_array_length(p_delete_ids)>50 then
  raise exception 'La jornada admite hasta 50 cambios por guardado';
 end if;

 -- Serialize edits against the complete owner/date group.
 perform 1 from public.work_records
 where owner_id=p_owner_id and kind='tareo'
  and coalesce(jornada_date,work_date)=p_jornada_date
 order by id for update;
 select count(*)::integer,count(distinct status)::integer,min(status),min(review_comment)
 into existing_count,existing_states,existing_status,existing_review_comment
 from public.work_records
 where owner_id=p_owner_id and kind='tareo'
  and coalesce(jornada_date,work_date)=p_jornada_date;
 if existing_states>1 then
  raise exception 'La jornada contiene estados históricos mixtos y requiere regularización antes de editarse';
 end if;
 if actor.role='supervisor' and existing_count>0 and existing_status not in ('borrador','observado') then
  raise exception 'Solo puedes corregir jornadas en borrador u observadas';
 end if;

 for item in select value from jsonb_array_elements(p_records) loop
  if nullif(item->>'jornada_date','') is null or nullif(item->>'work_date','') is null
    or (item->>'jornada_date')::date is distinct from p_jornada_date
    or (item->>'work_date')::date<p_jornada_date then
   raise exception 'Todas las actividades deben pertenecer a la fecha de esta jornada';
  end if;
  if coalesce(item->>'status','') not in ('borrador','enviado','observado') then
   raise exception 'Estado no permitido para guardar una jornada';
  end if;
  if target_status is null then target_status:=item->>'status';
  elsif target_status is distinct from item->>'status' then
   raise exception 'Todas las actividades de una jornada deben compartir el mismo estado';
  end if;
  if nullif(item->>'id','') is not null then
   perform 1 from public.work_records
   where id=(item->>'id')::uuid and owner_id=p_owner_id and kind='tareo'
    and coalesce(jornada_date,work_date)=p_jornada_date;
   if not found then raise exception 'Una actividad no pertenece a esta jornada';end if;
  end if;
 end loop;
 if existing_status='observado' and target_status='borrador' then
  raise exception 'Conserva el estado observado hasta reenviar la jornada';
 end if;

 for removed in select value from jsonb_array_elements(p_delete_ids) loop
  if nullif(removed->>'id','') is null or nullif(removed->>'expected_revision','') is null then
   raise exception 'Falta la versión de una actividad que se va a quitar';
  end if;
  if exists(select 1 from jsonb_array_elements(p_records) as x(value) where x.value->>'id'=removed->>'id') then
   raise exception 'Una actividad no puede guardarse y quitarse en la misma operación';
  end if;
  delete from public.work_records
  where id=(removed->>'id')::uuid and owner_id=p_owner_id and kind='tareo'
   and coalesce(jornada_date,work_date)=p_jornada_date
   and record_revision=(removed->>'expected_revision')::bigint
   and status in ('borrador','observado');
  if not found then
   raise exception 'Otra sesión modificó la actividad o ya no se puede quitar'
    using errcode='40001';
  end if;
 end loop;

 if jsonb_array_length(p_records)>0 then
  perform public.save_tareo_activities(p_records,p_client_build);
 end if;

 select count(*)::integer,count(distinct status)::integer,min(status)
 into final_count,final_states,final_status
 from public.work_records
 where owner_id=p_owner_id and kind='tareo'
  and coalesce(jornada_date,work_date)=p_jornada_date;
 if final_count=0 then raise exception 'La jornada debe conservar al menos una actividad';end if;
 if final_states<>1 then raise exception 'No se pudo unificar el estado de la jornada';end if;
 if final_status='enviado' and exists(
  select 1 from public.work_records
  where owner_id=p_owner_id and kind='tareo'
   and coalesce(jornada_date,work_date)=p_jornada_date
   and (nullif(btrim(task_detail),'') is null or execution_start is null or execution_end is null)
 ) then raise exception 'Completa todas las actividades antes de enviar la jornada';end if;

 v_comment:=nullif(btrim(coalesce(p_journey_comment,'')),'');
 update public.work_records
 set journey_comment=v_comment,
  review_comment=case when final_status='observado' then coalesce(review_comment,existing_review_comment) else null end
 where owner_id=p_owner_id and kind='tareo'
  and coalesce(jornada_date,work_date)=p_jornada_date
  and (journey_comment is distinct from v_comment
   or (final_status<>'observado' and review_comment is not null)
   or (final_status='observado' and review_comment is null and existing_review_comment is not null));

 select coalesce(jsonb_agg(to_jsonb(r) order by coalesce(r.execution_start,r.created_at),r.id),'[]'::jsonb)
 into result from public.work_records r
 where r.owner_id=p_owner_id and r.kind='tareo'
  and coalesce(r.jornada_date,r.work_date)=p_jornada_date;
 return result;
end
$function$;
revoke all on function public.save_tareo_journey(uuid,date,jsonb,jsonb,text,bigint) from public,anon,authenticated;
grant execute on function public.save_tareo_journey(uuid,date,jsonb,jsonb,text,bigint) to authenticated;

create or replace function public.review_tareo_journey(
 p_owner_id uuid,
 p_jornada_date date,
 p_status text,
 p_comment text,
 p_expected_revisions jsonb,
 p_client_build bigint
)
returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
 actor public.profiles;
 row_count integer;
 row_states integer;
 current_status text;
 result jsonb;
begin
 select * into actor from public.profiles
 where id=(select auth.uid()) and active and approval_status='approved';
 if actor.id is null or actor.role not in ('jefe','admin','asistente_operativo') or actor.id=p_owner_id then
  raise exception 'No tienes permiso para revisar esta jornada';
 end if;
 if actor.role='asistente_operativo' and p_status<>'observado' then raise exception 'El asistente operativo no puede aprobar jornadas';end if;
 if actor.role in ('jefe','asistente_operativo') and exists(
  select 1 from public.work_records r
  where r.owner_id=p_owner_id and r.kind='tareo'
   and coalesce(r.jornada_date,r.work_date)=p_jornada_date
   and not tareo360_team.can_access_record(r.owner_id,r.department_id,r.work_date,true)
 ) then raise exception 'La jornada incluye actividades fuera de tu equipo';end if;
 if coalesce(p_status,'') not in ('aprobado','observado') then raise exception 'Estado de revisión inválido';end if;
 if p_status='observado' and nullif(btrim(coalesce(p_comment,'')),'') is null then
  raise exception 'Escribe el motivo de observación antes de continuar';
 end if;
 if actor.role='asistente_operativo' and length(btrim(coalesce(p_comment,'')))<10 then
  raise exception 'El motivo de devolución debe tener al menos 10 caracteres';
 end if;
 if jsonb_typeof(p_expected_revisions) is distinct from 'array' then
  raise exception 'Falta la versión de todas las actividades';
 end if;
 perform tareo_private.assert_client_build(p_client_build);
 perform set_config('tareo360.client_build',p_client_build::text,true);
 perform set_config('tareo360.execution_rpc','authorized',true);

 perform 1 from public.work_records
 where owner_id=p_owner_id and kind='tareo'
  and coalesce(jornada_date,work_date)=p_jornada_date
 order by id for update;
 select count(*)::integer,count(distinct status)::integer,min(status)
 into row_count,row_states,current_status
 from public.work_records
 where owner_id=p_owner_id and kind='tareo'
  and coalesce(jornada_date,work_date)=p_jornada_date;
 if row_count=0 then raise exception 'Jornada no disponible o fuera de tu ámbito';end if;
 if row_states<>1 or current_status<>'enviado' then
  raise exception 'Solo se revisan jornadas completas y enviadas';
 end if;
 if (select count(*) from jsonb_to_recordset(p_expected_revisions) as e(id uuid,record_revision bigint))<>row_count
  or exists(
   select 1 from public.work_records r
   left join jsonb_to_recordset(p_expected_revisions) as e(id uuid,record_revision bigint) on e.id=r.id
   where r.owner_id=p_owner_id and r.kind='tareo'
    and coalesce(r.jornada_date,r.work_date)=p_jornada_date
    and (e.id is null or e.record_revision is distinct from r.record_revision)
  ) then
  raise exception 'Otra sesión modificó la jornada. Actualiza antes de revisar'
   using errcode='40001';
 end if;
 if exists(
  select 1 from public.work_records
  where owner_id=p_owner_id and kind='tareo'
   and coalesce(jornada_date,work_date)=p_jornada_date
   and (nullif(btrim(task_detail),'') is null or execution_start is null or execution_end is null)
 ) then raise exception 'La jornada tiene actividades incompletas y no puede revisarse';end if;

 update public.work_records
 set status=p_status,review_comment=case when p_status='observado' then btrim(p_comment) else null end
 where owner_id=p_owner_id and kind='tareo'
  and coalesce(jornada_date,work_date)=p_jornada_date;

 select coalesce(jsonb_agg(to_jsonb(r) order by coalesce(r.execution_start,r.created_at),r.id),'[]'::jsonb)
 into result from public.work_records r
 where r.owner_id=p_owner_id and r.kind='tareo'
  and coalesce(r.jornada_date,r.work_date)=p_jornada_date;
 return result;
end
$function$;
revoke all on function public.review_tareo_journey(uuid,date,text,text,jsonb,bigint) from public,anon,authenticated;
grant execute on function public.review_tareo_journey(uuid,date,text,text,jsonb,bigint) to authenticated;

notify pgrst,'reload schema';
commit;
