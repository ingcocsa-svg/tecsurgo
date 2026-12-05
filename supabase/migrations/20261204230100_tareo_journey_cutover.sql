-- Finalize the V9.0.1 cutover after the new client has been deployed.
begin;
set local lock_timeout='5s';
set local statement_timeout='20s';

-- Only the journey RPC may invoke the row-level writer.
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
 if current_setting('tareo360.journey_rpc',true) is distinct from 'authorized' then raise exception 'Usa el guardado atómico de la jornada' using errcode='42501';end if;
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

-- Disable the legacy single-activity review endpoint.
create or replace function public.review_tareo_activity(p_id uuid,p_status text,p_expected_revision bigint,p_client_build bigint)
returns jsonb language plpgsql set search_path='' as $function$
begin
 raise exception 'La revisión se realiza por jornada completa. Usa review_tareo_journey.' using errcode='42501';
end
$function$;
revoke all on function public.review_tareo_activity(uuid,text,bigint,bigint) from public,anon;
grant execute on function public.review_tareo_activity(uuid,text,bigint,bigint) to authenticated,service_role;

-- Reject cached clients after the new frontend is live.
update tareo_private.client_build_policy
 set required_build=20261204230000,updated_at=now()
 where app_key='tareo360';

notify pgrst,'reload schema';
commit;
