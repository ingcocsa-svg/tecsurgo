-- Tareo360 - esquema inicial. Ejecutar EN UN PROYECTO NUEVO de Supabase desde SQL Editor.
-- NO ejecutar sobre la base histórica de Apps Script. PostgreSQL 15+.
create extension if not exists pgcrypto;
create table public.departments (
 id uuid primary key default gen_random_uuid(), name text not null unique,
 active boolean not null default true,created_at timestamptz not null default now());
create table public.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 email text,full_name text not null default '',dni text unique,
 role text not null default 'supervisor' check(role in('admin','jefe','supervisor')),
 department_id uuid references public.departments(id),active boolean not null default false,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 constraint dni_format check(dni is null or dni ~ '^[0-9]{8}$')
);
create table public.catalog_items (
 id uuid primary key default gen_random_uuid(),kind text not null check(kind in('actividad','unidad','servicio','contratista','capataz','turno')),
 name text not null,department_id uuid references public.departments(id),active boolean not null default true,
 updated_at timestamptz not null default now()
);
create unique index catalog_unique_name_per_department on public.catalog_items(kind,lower(name),coalesce(department_id,'00000000-0000-0000-0000-000000000000'::uuid));
create table public.work_records (
 id uuid primary key default gen_random_uuid(),owner_id uuid not null references public.profiles(id),
 department_id uuid references public.departments(id),
 kind text not null check(kind in('tareo','salida','acompanamiento')),
 work_date date not null,status text not null default 'borrador' check(status in('borrador','enviado','aprobado','observado')),
 shift text,unit_name text,service_name text,sst text,contractor text,foreman text,
 task_detail text not null default '',parameter text check(parameter is null or parameter in('A','B','C','D','E','F')),
 start_time time,end_time time,duration_minutes integer check(duration_minutes between 0 and 1439),
 comments text,crew jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 constraint required_salida_fields check(kind<>'salida' or (nullif(trim(coalesce(contractor,'')),'') is not null and nullif(trim(coalesce(sst,'')),'') is not null)),
 constraint required_acomp_contract check(kind<>'acompanamiento' or nullif(trim(coalesce(contractor,'')),'') is not null)
);
create index record_owner_date on public.work_records(owner_id,work_date desc);
create index record_dept_date on public.work_records(department_id,work_date desc);
create index record_changed on public.work_records(updated_at);

create function public.touch_updated_at() returns trigger language plpgsql set search_path = '' as $$begin new.updated_at=now(); return new;end;$$;
create trigger profiles_timestamp before update on public.profiles for each row execute function public.touch_updated_at();
create trigger records_timestamp before update on public.work_records for each row execute function public.touch_updated_at();
create trigger catalog_timestamp before update on public.catalog_items for each row execute function public.touch_updated_at();

-- Al crear cuenta Google: perfil pendiente, SIN permiso para operar.
create function public.create_pending_profile() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 insert into public.profiles(id,email,full_name,active,role)
 values(new.id,new.email,coalesce(new.raw_user_meta_data->>'full_name',new.email,''),false,'supervisor')
 on conflict(id) do nothing;
 return new;
end;$$;
create trigger auth_profile_created after insert on auth.users for each row execute function public.create_pending_profile();

-- Helpers solo para sesiones autenticadas; no se basan en datos editables de user_metadata.
create function public.is_admin() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.active and p.role='admin');
$$;
create function public.is_manager_of(p_department uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.active and p.role='jefe' and p.department_id=p_department);
$$;
create function public.is_active() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.active);
$$;
revoke all on function public.is_admin() from public,anon;
revoke all on function public.is_manager_of(uuid) from public,anon;
revoke all on function public.is_active() from public,anon;
grant execute on function public.is_admin(),public.is_manager_of(uuid),public.is_active() to authenticated;

alter table public.departments enable row level security;
alter table public.profiles enable row level security;
alter table public.catalog_items enable row level security;
alter table public.work_records enable row level security;

create policy departments_read on public.departments for select to authenticated using (public.is_active());
create policy departments_admin_insert on public.departments for insert to authenticated with check(public.is_admin());
create policy departments_admin_update on public.departments for update to authenticated using(public.is_admin()) with check(public.is_admin());

create policy profiles_read on public.profiles for select to authenticated using(
 id=(select auth.uid()) or public.is_admin() or (public.is_manager_of(department_id) and active)
);
-- Nunca permitir al supervisor editar su propia fila de perfil (evita escalar role/department/active).
create policy profiles_admin_update on public.profiles for update to authenticated using(public.is_admin()) with check(public.is_admin());

create policy catalog_read on public.catalog_items for select to authenticated using(public.is_active());
create policy catalog_insert on public.catalog_items for insert to authenticated with check(public.is_admin());
create policy catalog_update on public.catalog_items for update to authenticated using(public.is_admin()) with check(public.is_admin());

create policy records_read on public.work_records for select to authenticated using(
 public.is_active() and (owner_id=(select auth.uid()) or public.is_admin() or public.is_manager_of(department_id))
);
create policy records_insert on public.work_records for insert to authenticated with check(
 public.is_active() and owner_id=(select auth.uid()) and
 (department_id=(select department_id from public.profiles where id=(select auth.uid())) or
 (department_id is null and (select department_id from public.profiles where id=(select auth.uid())) is null))
);
create policy records_update on public.work_records for update to authenticated
 using(public.is_active() and (owner_id=(select auth.uid()) or public.is_admin() or public.is_manager_of(department_id)))
 with check(public.is_active() and (owner_id=(select auth.uid()) or public.is_admin() or public.is_manager_of(department_id)));
-- Restringimos desde trigger cambios a campos de propiedad, revisión y registros aprobados.
create function public.prevent_unauthorized_record_change() returns trigger language plpgsql security definer set search_path='' as $$
declare editor_role text; editor_dept uuid;
begin
 select role,department_id into editor_role,editor_dept from public.profiles where id=auth.uid() and active;
 if editor_role is null then raise exception 'Cuenta no autorizada';end if;
 if tg_op='INSERT' then
  if new.owner_id<>auth.uid() then raise exception 'Solo puedes crear tus propios registros';end if;
  if new.status in('aprobado','observado') then raise exception 'Un registro nuevo no puede iniciar aprobado u observado';end if;
 else
  if new.owner_id<>old.owner_id or new.department_id is distinct from old.department_id or new.kind<>old.kind then
   raise exception 'La propiedad, departamento y tipo no se pueden reasignar';
  end if;
  if editor_role='supervisor' and old.status='aprobado' then raise exception 'Registro aprobado: solo lectura'; end if;
  if editor_role='supervisor' and new.status in('aprobado','observado') then raise exception 'Solo un revisor puede aprobar u observar'; end if;
  if editor_role='jefe' and new.department_id is distinct from editor_dept then raise exception 'Departamento no autorizado';end if;
  if editor_role='jefe' and new.owner_id<>auth.uid() then
    if row(new.work_date,new.shift,new.unit_name,new.service_name,new.sst,new.contractor,new.foreman,new.task_detail,new.parameter,new.start_time,new.end_time,new.duration_minutes,new.comments,new.crew)
       is distinct from row(old.work_date,old.shift,old.unit_name,old.service_name,old.sst,old.contractor,old.foreman,old.task_detail,old.parameter,old.start_time,old.end_time,old.duration_minutes,old.comments,old.crew) then
       raise exception 'El jefe solo puede revisar el estado de registros del equipo';
    end if;
  end if;
 end if;
 return new;
end;$$;
create trigger record_write_authorization before insert or update on public.work_records
for each row execute function public.prevent_unauthorized_record_change();

-- Intervalos lineales por jornada. La hora de referencia es el inicio del turno.
-- Si el intervalo comienza antes que el turno, corresponde al día siguiente.
create function public.shift_minute(p_time time,p_shift text) returns integer
language plpgsql immutable set search_path='' as $$
declare shift_start time; value_min integer;
begin
 if p_time is null then return null;end if;
 value_min:=extract(hour from p_time)::integer*60+extract(minute from p_time)::integer;
 begin shift_start:=substring(coalesce(p_shift,'') from '([0-9]{2}:[0-9]{2})')::time;
 exception when others then shift_start:=null;end;
 if shift_start is not null and p_time<shift_start then value_min:=value_min+1440;end if;
 return value_min;
end;$$;
create function public.prevent_overlap() returns trigger language plpgsql security definer set search_path='' as $$
declare cross_count integer; proposed_start integer; proposed_end integer;
begin
 if new.kind<>'tareo' or new.start_time is null or new.end_time is null then return new;end if;
 if new.start_time=new.end_time then raise exception 'Hora de inicio y fin no pueden coincidir';end if;
 proposed_start:=public.shift_minute(new.start_time,new.shift);
 proposed_end:=public.shift_minute(new.end_time,new.shift);
 if proposed_end<=proposed_start then proposed_end:=proposed_end+1440;end if;
 if proposed_end-proposed_start>1440 then raise exception 'Intervalo de duración no válida';end if;
 select count(*) into cross_count from public.work_records r
 where r.owner_id=new.owner_id and r.work_date=new.work_date and r.kind='tareo' and r.id<>new.id
 and r.start_time is not null and r.end_time is not null
 and proposed_start < (
   case when public.shift_minute(r.end_time,r.shift)<=public.shift_minute(r.start_time,r.shift)
   then public.shift_minute(r.end_time,r.shift)+1440 else public.shift_minute(r.end_time,r.shift) end)
 and public.shift_minute(r.start_time,r.shift)<proposed_end;
 if cross_count>0 then raise exception 'Superposición de actividades de tareo';end if;
 return new;
end;$$;
create trigger record_no_overlap before insert or update on public.work_records for each row execute function public.prevent_overlap();

-- Funciones elevadas con ejecución restringida; considerar monitorización y auditoría antes de producción.
revoke execute on function public.create_pending_profile() from public,anon,authenticated;
revoke execute on function public.prevent_unauthorized_record_change() from public,anon,authenticated;
revoke execute on function public.prevent_overlap() from public,anon,authenticated;

-- Primer administrador: tras iniciar con Google, sustituir el correo en el SQL del README y ejecutar manualmente.

-- Auditoría inmutable de modificaciones. No se expone edición al frontend.
create table public.record_audit (
 id bigint generated always as identity primary key,
 record_id uuid not null,
 changed_by uuid,
 action text not null check(action in('INSERT','UPDATE','DELETE')),
 previous_data jsonb,
 new_data jsonb,
 changed_at timestamptz not null default now()
);
create index record_audit_idx on public.record_audit(record_id,changed_at desc);
alter table public.record_audit enable row level security;
create policy audit_read on public.record_audit for select to authenticated using(
 public.is_admin() or changed_by=(select auth.uid()) or exists(
  select 1 from public.work_records r where r.id=record_id and public.is_manager_of(r.department_id))
);
create function public.audit_work_record() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.record_audit(record_id,changed_by,action,previous_data,new_data)
 values(coalesce(new.id,old.id),auth.uid(),tg_op,case when tg_op='INSERT' then null else to_jsonb(old) end,
 case when tg_op='DELETE' then null else to_jsonb(new) end);
 return coalesce(new,old);
end;$$;
create trigger record_audit_log after insert or update or delete on public.work_records
for each row execute function public.audit_work_record();
revoke all on function public.audit_work_record() from public,anon,authenticated;
