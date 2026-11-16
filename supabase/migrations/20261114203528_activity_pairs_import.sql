-- Paired activity catalog. Install after administration and personnel schema.
-- No departments, roster rows, team assignments or activities are seeded.
begin;
set local lock_timeout='5s';
set local statement_timeout='120s';
do $preflight$
begin
 if to_regclass('public.departments') is null or
    to_regprocedure('tareo360_user_admin.personnel_is_admin()') is null or
    to_regclass('tareo360_user_admin.user_administration_lock') is null then
  raise exception 'Requiere administración y padrón; no crear catálogos sin permisos revisados';
 end if;
 if to_regclass('public.activity_pairs') is not null or
    to_regclass('public.activity_import_batches') is not null or
    to_regprocedure('public.admin_import_activity_pairs(text,jsonb)') is not null then
  raise exception 'El catálogo de pares ya existe; no reaplicar';
 end if;
 if not exists(select 1 from public.profiles where role='admin' and active and approval_status='approved') then
  raise exception 'Se requiere un administrador activo y aprobado';
 end if;
end $preflight$;

create table public.activity_pairs(
 id uuid primary key default gen_random_uuid(),
 department_id uuid not null references public.departments(id),
 source_key text not null unique check(source_key ~ '^[0-9a-f]{64}$'),
 control_name text not null check(length(btrim(control_name)) between 1 and 250),
 operation_name text not null check(length(btrim(operation_name)) between 1 and 250),
 source_hash text not null check(source_hash ~ '^[0-9a-f]{64}$'),
 active boolean not null default true,
 created_by uuid not null references public.profiles(id),
 created_at timestamptz not null default clock_timestamp()
);
create unique index activity_pairs_unique_names on public.activity_pairs
 (department_id,lower(btrim(control_name)),lower(btrim(operation_name)));
create index activity_pairs_department_active on public.activity_pairs(department_id,active);
alter table public.activity_pairs enable row level security;
revoke all on public.activity_pairs from public,anon,authenticated;
grant select on public.activity_pairs to authenticated;
create policy activity_pairs_scoped_read on public.activity_pairs for select to authenticated using(
 (select tareo360_user_admin.personnel_is_admin()) or
 (activity_pairs.active and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.active
        and p.approval_status='approved' and p.department_id=activity_pairs.department_id)
 )
);

create table public.activity_import_batches(
 id uuid primary key default gen_random_uuid(),
 source_hash text not null check(source_hash ~ '^[0-9a-f]{64}$'),
 actor_id uuid not null references public.profiles(id),
 received_count integer not null check(received_count between 1 and 500),
 created_count integer not null check(created_count>=0),
 existing_count integer not null check(existing_count>=0),
 imported_at timestamptz not null default clock_timestamp(),
 check(created_count+existing_count=received_count)
);
create index activity_import_batches_time on public.activity_import_batches(imported_at desc);
alter table public.activity_import_batches enable row level security;
revoke all on public.activity_import_batches from public,anon,authenticated;
grant select on public.activity_import_batches to authenticated;
create policy activity_import_admin_read on public.activity_import_batches for select to authenticated
 using((select tareo360_user_admin.personnel_is_admin()));

-- One transaction: reject invalid department mapping, changed source key,
-- duplicate normalized pair or partial batch. The caller never supplies IDs.
create function public.admin_import_activity_pairs(p_source_hash text,p_rows jsonb) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid:=(select auth.uid()); item jsonb; v_source_key text; v_department uuid;
 v_control_name text; v_operation_name text; existing public.activity_pairs;
 seen text[]:='{}'; created integer:=0; unchanged integer:=0; batch_id uuid;
begin
 if actor is null or not tareo360_user_admin.personnel_is_admin() then
  raise exception 'Administrador activo requerido' using errcode='42501';end if;
 if p_source_hash is null or p_source_hash !~ '^[0-9a-f]{64}$' or
    jsonb_typeof(p_rows) is distinct from 'array' then
  raise exception 'Indica SHA-256 y entre 1 y 500 pares' using errcode='22023';end if;
 if jsonb_array_length(p_rows) not between 1 and 500 then
  raise exception 'Indica SHA-256 y entre 1 y 500 pares' using errcode='22023';end if;
 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 if not found or not tareo360_user_admin.personnel_is_admin() then
  raise exception 'Acceso administrativo revocado' using errcode='42501';end if;
 for item in select value from jsonb_array_elements(p_rows) loop
  v_source_key:=item->>'source_key';
  v_control_name:=btrim(coalesce(item->>'control_name',''));
  v_operation_name:=btrim(coalesce(item->>'operation_name',''));
  if v_source_key is null or v_source_key !~ '^[0-9a-f]{64}$' or v_source_key=any(seen) or
     length(v_control_name) not between 1 and 250 or length(v_operation_name) not between 1 and 250 or
     item->>'department_id' is null then
   raise exception 'Par inválido o referencia repetida' using errcode='22023';end if;
  seen:=array_append(seen,v_source_key);
  begin v_department:=(item->>'department_id')::uuid;
  exception when invalid_text_representation then raise exception 'UUID de departamento inválido' using errcode='22023';end;
  perform 1 from public.departments d where d.id=v_department and d.active for share;
  if not found then raise exception 'Departamento inactivo o inexistente' using errcode='22023';end if;
  select * into existing from public.activity_pairs p where p.source_key=v_source_key;
  if found then
   if existing.department_id is distinct from v_department or
      existing.control_name is distinct from v_control_name or
      existing.operation_name is distinct from v_operation_name then
    raise exception 'Referencia ya importada con otros datos; revisar conciliación' using errcode='23505';end if;
   unchanged:=unchanged+1;
  else
   insert into public.activity_pairs(department_id,source_key,control_name,operation_name,source_hash,created_by)
   values(v_department,v_source_key,v_control_name,v_operation_name,p_source_hash,actor);
   created:=created+1;
  end if;
 end loop;
 insert into public.activity_import_batches(source_hash,actor_id,received_count,created_count,existing_count)
 values(p_source_hash,actor,jsonb_array_length(p_rows),created,unchanged) returning id into batch_id;
 return jsonb_build_object('batch_id',batch_id,'received',jsonb_array_length(p_rows),
                            'created',created,'existing',unchanged);
end $$;
revoke all on function public.admin_import_activity_pairs(text,jsonb) from public,anon,authenticated;
grant execute on function public.admin_import_activity_pairs(text,jsonb) to authenticated;
commit;
