set local lock_timeout='5s';
lock table public.work_records in share row exclusive mode;
-- Historical journeys may have several rows. Reserve their day until the last one is removed.
create table tareo_private.salida_days(
 owner_id uuid, d date, n integer not null check(n>=0), primary key(owner_id,d)
);
revoke all on tareo_private.salida_days from public,anon,authenticated;
insert into tareo_private.salida_days
 select owner_id,work_date,count(*) from public.work_records where kind='salida' group by 1,2;
create function tareo_private.reserve_salida_day() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and (old.kind,old.owner_id,old.work_date) is not distinct from
 (new.kind,new.owner_id,new.work_date) then return null; end if;
 if tg_op<>'INSERT' and old.kind='salida' then
  update tareo_private.salida_days set n=n-1 where owner_id=old.owner_id and d=old.work_date
    and (tg_op='DELETE' or n=1);
  if not found then raise exception 'No se puede separar la fecha de una jornada histórica.'; end if;
 end if;
 if tg_op<>'DELETE' and new.kind='salida' then
  insert into tareo_private.salida_days values(new.owner_id,new.work_date,1)
   on conflict(owner_id,d) do update set n=1 where tareo_private.salida_days.n=0;
  if not found then raise exception 'Ya existe una Salida para esta fecha. Abre la jornada existente para agregar desplazamientos.'; end if;
 end if;
 return null;
end $$;
revoke all on function tareo_private.reserve_salida_day() from public,anon,authenticated;
create trigger salida_day after insert or update or delete on public.work_records
 for each row execute function tareo_private.reserve_salida_day();

-- Existing RLS and ownership triggers apply to every update. One error rolls back the batch.
create function public.save_salida_batch(items jsonb) returns setof public.work_records
language plpgsql security invoker set search_path='' as $$
declare x public.work_records; saved public.work_records; d date; seen uuid[]:='{}';
begin
 if auth.uid() is null or jsonb_array_length(items)<2 then raise exception 'Jornada inválida'; end if;
 for x in select * from jsonb_populate_recordset(null::public.work_records,items) order by id loop
  d:=coalesce(d,x.work_date);
  if x.id=any(seen) or x.work_date is distinct from d or x.status not in ('borrador','observado','enviado')
  then raise exception 'Revisa los datos de la jornada.'; end if;
  seen:=array_append(seen,x.id);
  update public.work_records w set status=x.status, contractor=x.contractor,foreman=x.foreman,
    sst=x.sst,task_detail=coalesce(x.task_detail,''),start_time=x.start_time,end_time=x.end_time,
    duration_minutes=x.duration_minutes,comments=x.comments,displacements=x.displacements,
    shift=x.shift,unit_name=x.unit_name,service_name=x.service_name
    where w.id=x.id and w.kind='salida' and w.owner_id=auth.uid() and w.work_date=d
    and w.status in ('borrador','observado') and w.updated_at=x.updated_at returning * into saved;
  if not found then raise exception 'La jornada cambió. Actualiza y vuelve a abrir la Salida.'; end if;
  return next saved;
 end loop;
end $$;
revoke all on function public.save_salida_batch(jsonb) from public,anon;
grant execute on function public.save_salida_batch(jsonb) to authenticated;

-- Check the final state even for older clients and reviews with incomplete visibility.
create function tareo_private.check_salida_status() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.kind='salida' and exists(select from tareo_private.salida_days where owner_id=new.owner_id and d=new.work_date and n>1)
 and (select count(distinct w.status) from public.work_records w
  where w.owner_id=new.owner_id and w.kind='salida' and w.work_date=new.work_date
  and (case when jsonb_array_length(w.displacements)=0 then
    btrim(concat(w.start_time,w.end_time,w.comments,w.contractor,w.sst,w.task_detail))<>''
   else exists(select from jsonb_array_elements(w.displacements) i
    where btrim(concat(i->>'scheduled_time',i->>'start_time',i->>'end_time',i->>'incidents',i->>'comments',
      i->>'contractor',i->>'foreman',i->>'activity',i->>'sst',i->>'status_reason',i->>'delay_reason',i->>'reschedule_at'))<>'') end))>1
 then raise exception 'Actualiza y envía o revisa la jornada completa de Salidas.'; end if;
 return null;
end $$;
revoke all on function tareo_private.check_salida_status() from public,anon,authenticated;
create constraint trigger salida_status after update on public.work_records deferrable initially deferred
 for each row when (new.kind='salida') execute function tareo_private.check_salida_status();
