set local lock_timeout='3s';
create schema goal360;
revoke all on schema goal360 from public,anon,authenticated;
create table goal360.entry(
 k text, d date, subject text, module text, val text not null, amount int not null,
 confirmed boolean not null, note text not null, primary key(k,d,subject,module)
);
create table goal360.log(
 rev bigint generated always as identity primary key, actor uuid not null,
 ts timestamptz default now(),before_row jsonb,after_row jsonb
);
create table goal360.closed(m date primary key, snapshot jsonb not null);
create table goal360.slots(owner_id uuid,d date,n int not null,primary key(owner_id,d));
alter table goal360.entry enable row level security;
alter table goal360.log enable row level security;
alter table goal360.closed enable row level security;
alter table goal360.slots enable row level security;

-- A counter preserves historical duplicates. The unique key serializes competing writes.
create function goal360.reserve() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and (new.kind,new.owner_id,new.work_date) is not distinct from
 (old.kind,old.owner_id,old.work_date) then return new; end if;
 if tg_op<>'INSERT' and old.kind='acompanamiento' then
  update goal360.slots set n=n-1 where owner_id=old.owner_id and d=old.work_date;
 end if;
 if tg_op<>'DELETE' and new.kind='acompanamiento' then
  insert into goal360.slots values(new.owner_id,new.work_date,1)
   on conflict(owner_id,d) do update set n=1 where goal360.slots.n=0;
  if not found then raise exception 'Ya existe un acompañamiento para ese supervisor y fecha. Abra el registro existente.';end if;
 end if;
 return null;
end $$;

create function goal360.people() returns setof public.profiles language sql stable set search_path='' as $$
 select p.* from public.profiles p where p.active and p.approval_status='approved' and p.role='supervisor'
 and (p.id=auth.uid() or tareo360_team.can_access_record(p.id,p.department_id,(now() at time zone 'America/Lima')::date,false))
$$;

create function goal360.days(m date) returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(distinct jsonb_build_array(owner_id,kind,d,status)), '[]')
 from (select r.owner_id,r.kind,r.status,case when r.kind='tareo' then coalesce(r.jornada_date,r.work_date) else r.work_date end d
 from public.work_records r join goal360.people() p on p.id=r.owner_id where r.status in ('enviado','aprobado')) x
 where d>=m and d<m+interval '1 month'
$$;

create function public.read_goals360(p_month date) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 a public.profiles; q date:=date_trunc('quarter',p_month)::date;
 result jsonb;
begin
 select * into a from public.profiles where id=auth.uid() and active and approval_status='approved';
 if a.id is null or a.role not in ('admin','jefe','asistente_operativo','supervisor') or p_month is null then raise exception 'Acceso denegado'; end if;
 with people as materialized (select * from goal360.people()),
 months as (select (q+i*interval '1 month')::date m from generate_series(0,2) i)
 select jsonb_build_object(
 'rev',coalesce((select max(rev) from goal360.log),0),
 'people',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.full_name,'dep',p.department_id,'sec',p.section_id,
 'code',case when a.role='admin' then (select personnel_code from public.personnel_directory where auth_user_id=p.id limit 1) end) order by p.full_name) from people p),'[]'),
 'closed',coalesce((select jsonb_agg(m) from goal360.closed where m in(select m from months)),'[]'),
 'days',(select jsonb_agg(case when c.m is null then goal360.days(b.m) else coalesce((select jsonb_agg(item) from jsonb_array_elements(c.snapshot) item where item->>0 in (select id::text from people)),'[]'::jsonb) end) from months b left join goal360.closed c using(m)),
 'entries',coalesce((select jsonb_agg(case when a.role='supervisor' then (to_jsonb(e)-'note')||jsonb_build_object('val',case when k='absence' then 'Ausencia' else val end) else to_jsonb(e) end order by d)
 from goal360.entry e where d>=q and d<q+interval '3 months'
 and (a.role='admin' or subject='*' or subject in(select id::text from people)
 or (k='rule' and (subject in(select department_id::text from people) or subject in(select section_id::text from people))))),'[]'),
 'history',case when a.role='admin' then coalesce((select jsonb_agg(h order by h.rev desc) from
 (select l.rev,l.ts,p.full_name, l.before_row,l.after_row from goal360.log l left join public.profiles p on l.actor=p.id
 where (coalesce(l.after_row,l.before_row)->>'d')::date>=q and (coalesce(l.after_row,l.before_row)->>'d')::date<q+interval '3 months'
 order by l.rev desc limit 150) h),'[]') else '[]'::jsonb end
 ) into result;
 return result;
end $$;

create function public.write_goals360(p_rev bigint,p_changes jsonb) returns void language plpgsql security definer set search_path='' as $$
declare
 a public.profiles; e goal360.entry; prev goal360.entry; x jsonb; m date; q date; admin boolean; del boolean;
begin
 select * into a from public.profiles where id=auth.uid() and active and approval_status='approved';
 if a.id is null or a.role not in ('admin','jefe','asistente_operativo') then raise exception 'Acceso denegado'; end if;
 admin:=a.role='admin';
 perform pg_advisory_xact_lock(360,1612);
 if p_rev is distinct from coalesce((select max(rev) from goal360.log),0) then raise exception 'Hay cambios recientes. Actualice antes de guardar.';end if;
 if jsonb_array_length(p_changes)>5000 then raise exception 'Máximo 5000 cambios';end if;
 for x in select jsonb_array_elements(p_changes) loop
  e:=jsonb_populate_record(null::goal360.entry,jsonb_build_object('subject','*','module','','amount',0,'confirmed',false,'note','','val','')||x);
  del:=coalesce((x->>'remove')::boolean,false);
  m:=date_trunc('month',e.d)::date;q:=date_trunc('quarter',e.d)::date;
  if e.k is null or e.d is null or e.subject is null or e.module is null or e.val is null or e.note is null or e.confirmed is null or e.amount is null or
   e.d not between '2025-01-01' and '2100-12-31' or length(e.note)>240 or e.amount not between 0 and 100 or
   (not admin and (e.k<>'absence' or e.confirmed)) then raise exception 'Cambio no permitido';end if;
  select * into prev from goal360.entry where k=e.k and d=e.d and subject=e.subject and module=e.module;
  if not admin and prev.confirmed then raise exception 'Novedad ya confirmada por RR. HH.';end if;
  if e.k='close' then
   if e.d<>m or length(trim(e.note))<3 then raise exception 'Indique un motivo';end if;
   if del then
    if exists(select 1 from goal360.closed where e.d<goal360.closed.m and goal360.closed.m<q+interval '3 months') then raise exception 'Reabra el último mes del trimestre primero';end if;
    delete from goal360.closed c where c.m=e.d;
   else
    if (now() at time zone 'America/Lima')::date<m+interval '1 month' or
     exists(select 1 from goal360.entry where k='absence' and d>=m and d<m+interval '1 month' and not confirmed)
     then raise exception 'Mes en curso o novedades sin confirmar';end if;
    if m=q+interval '2 months' and (select count(*) from goal360.closed c where c.m>=q and c.m<e.d)<2 then raise exception 'Cierre primero los meses anteriores';end if;
    insert into goal360.closed values(m,goal360.days(m));
   end if;
   insert into goal360.log(actor,after_row) values(a.id,x); continue;
  end if;
  if exists(select 1 from goal360.closed c where c.m=case when e.k='review' or e.module='acompanamiento' then (q+interval '2 months')::date else date_trunc('month',e.d)::date end)
   then raise exception 'Periodo cerrado';end if;
  if e.k in ('absence','review') then
   if not exists(select 1 from public.profiles p where p.id=e.subject::uuid and p.role='supervisor' and p.active and p.approval_status='approved' and (admin or tareo360_team.can_access_record(p.id,p.department_id,(now() at time zone 'America/Lima')::date,false))) then raise exception 'Supervisor fuera de su ámbito';end if;
   if e.module<>'' or (e.k='review' and (e.d<>q or length(trim(e.note))<3)) or
    (e.k='absence' and not del and e.val not in ('Vacaciones','Descanso','Feriado','Falta','Descanso médico','Subsidio','Compensación conforme','Compensación con formato pendiente','Licencia con goce','Licencia sindical','Licencia por onomástico','Licencia por fallecimiento','Licencia por paternidad'))
   then raise exception 'Novedad no válida';end if;
  elsif e.k='calendar' then
   if e.subject<>'*' or e.module<>'' or e.val not in ('Laborable','No laborable') then raise exception 'Calendario no válido';end if;
  elsif e.k='rule' then
   if e.module not in ('tareo','salida','acompanamiento') or e.d<>(case when e.module='acompanamiento' then q else m end)
    or e.val not in ('Porcentaje','Cantidad fija','Reducción fija','Exoneración','Automática') or
    (e.subject<>'*' and not exists(select 1 from public.departments where id=e.subject::uuid union all select 1 from public.organizational_sections where id=e.subject::uuid union all select 1 from goal360.people() where id=e.subject::uuid))
   then raise exception 'Regla no válida';end if;
  else raise exception 'Tipo no válido';end if;
  if del then
   delete from goal360.entry where k=e.k and d=e.d and subject=e.subject and module=e.module;
  else
   insert into goal360.entry select e.* on conflict(k,d,subject,module) do update set val=e.val,amount=e.amount,confirmed=e.confirmed,note=e.note;
  end if;
  if del and prev.k is null then raise exception 'Sin novedad para eliminar';end if;
  insert into goal360.log(actor,before_row,after_row) values(a.id,to_jsonb(prev),case when not del then to_jsonb(e) end);
 end loop;
end $$;
revoke all on all functions in schema goal360 from public,anon,authenticated;
revoke all on function public.read_goals360(date),public.write_goals360(bigint,jsonb) from public,anon;
grant execute on function public.read_goals360(date),public.write_goals360(bigint,jsonb) to authenticated;
lock table public.work_records in share row exclusive mode;
insert into goal360.slots select owner_id,work_date,count(*) from public.work_records where kind='acompanamiento' group by 1,2;
create trigger goal360_slot after insert or update or delete on public.work_records for each row execute function goal360.reserve();
