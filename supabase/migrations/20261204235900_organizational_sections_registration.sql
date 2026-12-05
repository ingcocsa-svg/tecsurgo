-- Department sections and section selection during new-user registration.
-- Additive only: existing users, records and assignments are not auto-reclassified.
begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

do $preflight$ begin
 if to_regclass('public.departments') is null
    or to_regclass('public.personnel_directory') is null
    or to_regclass('public.user_registration_requests') is null
    or to_regprocedure('tareo360_user_admin.personnel_is_admin()') is null
    or to_regprocedure('tareo360_user_admin.verified_google_email(uuid)') is null
    or to_regclass('tareo360_user_admin.user_administration_lock') is null then
  raise exception 'Requiere departamentos, padrón y registro de usuarios activos';
 end if;
 if to_regclass('public.organizational_sections') is not null
    or exists(select 1 from information_schema.columns where table_schema='public' and table_name='personnel_directory' and column_name='section_id')
    or exists(select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='section_id')
    or exists(select 1 from information_schema.columns where table_schema='public' and table_name='user_registration_requests' and column_name='requested_section_id') then
  raise exception 'La estructura de secciones ya existe; no reaplicar esta migración';
 end if;
end $preflight$;

create table public.organizational_sections(
 id uuid primary key default gen_random_uuid(),
 department_id uuid not null references public.departments(id),
 name text not null check(length(btrim(name)) between 1 and 120),
 active boolean not null default true,
 created_at timestamptz not null default clock_timestamp(),
 unique(department_id,name),
 unique(id,department_id)
);
alter table public.organizational_sections enable row level security;
revoke all on public.organizational_sections from public,anon,authenticated;
grant select on public.organizational_sections to authenticated;
create policy organizational_sections_admin_read on public.organizational_sections
 for select to authenticated using((select tareo360_user_admin.personnel_is_admin()));

-- Seed only the ten sections confirmed by the organization. No people are assigned.
insert into public.organizational_sections(department_id,name)
select d.id,s.name
from (values
 ('EMERGENCIA Y ALUMBRADO PÚBLICO','ALUMBRADO PUBLICO'),
 ('EMERGENCIA Y ALUMBRADO PÚBLICO','REDES'),
 ('MANTENIMIENTO MT','MANTENIMIENTO MT'),
 ('MANTENIMIENTO BT','MANTENIMIENTO REDES'),
 ('MANTENIMIENTO BT','MANTENIMIENTO CONEXIONES'),
 ('OBRAS MT','OBRAS MT'),
 ('OBRAS BT','CALIDAD'),
 ('OBRAS BT','CONEXIONES'),
 ('OBRAS BT','REFORMAS'),
 ('OPERACIONES CAÑETE','OPERACIONES CAÑETE')
) as s(department_name,name)
join public.departments d on upper(btrim(d.name))=s.department_name
on conflict(department_id,name) do nothing;

alter table public.personnel_directory add column section_id uuid;
alter table public.profiles add column section_id uuid;
alter table public.user_registration_requests add column requested_section_id uuid;
alter table public.personnel_directory add constraint personnel_section_department_fk
 foreign key(section_id,department_id) references public.organizational_sections(id,department_id);
alter table public.profiles add constraint profiles_section_department_fk
 foreign key(section_id,department_id) references public.organizational_sections(id,department_id);
alter table public.user_registration_requests add constraint registration_section_department_fk
 foreign key(requested_section_id,requested_department_id) references public.organizational_sections(id,department_id);

create function tareo360_user_admin.registration_active_sections(p_department_id uuid)
 returns table(id uuid,name text)
 language plpgsql stable security definer set search_path='' as $$
declare actor uuid:=(select auth.uid());
begin
 if actor is null or not (
  exists(select 1 from public.profiles p where p.id=actor and p.approval_status='pending' and not p.active and p.role in ('supervisor','jefe'))
  or (select tareo360_user_admin.personnel_is_admin())
 ) then raise exception 'No autorizado para consultar secciones' using errcode='42501';end if;
 if p_department_id is null or not exists(select 1 from public.departments d where d.id=p_department_id and d.active) then
  return;
 end if;
 return query select s.id,s.name from public.organizational_sections s
  where s.department_id=p_department_id and s.active order by s.name;
end $$;
revoke all on function tareo360_user_admin.registration_active_sections(uuid) from public,anon,authenticated;
grant execute on function tareo360_user_admin.registration_active_sections(uuid) to authenticated;
create function public.registration_active_sections(p_department_id uuid)
 returns table(id uuid,name text)
 language sql security invoker set search_path='' as $$
 select * from tareo360_user_admin.registration_active_sections(p_department_id);
$$;
revoke all on function public.registration_active_sections(uuid) from public,anon,authenticated;
grant execute on function public.registration_active_sections(uuid) to authenticated;

create or replace function tareo360_user_admin.save_my_registration(p_data jsonb,p_submit boolean,p_expected_revision bigint)
 returns public.user_registration_requests language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=(select auth.uid()); target public.profiles; old_row public.user_registration_requests;
 saved public.user_registration_requests; google_email text; names text; paternal text; maternal text; dni_value text;
 title text; code text; role_name text; comments_value text; dept uuid; section uuid;
begin
 if actor_id is null then raise exception 'Inicia sesión con Google' using errcode='42501';end if;
 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 select * into target from public.profiles where id=actor_id for update;
 google_email:=tareo360_user_admin.verified_google_email(actor_id);
 if not found or target.role not in ('supervisor','jefe') or target.active or target.approval_status<>'pending'
    or google_email is null or google_email is distinct from lower(btrim(target.email)) then
  raise exception 'Solo la identidad Google pendiente y verificada puede guardar su solicitud' using errcode='42501';end if;
 if p_data is null or jsonb_typeof(p_data)<>'object' then raise exception 'Solicitud inválida' using errcode='22023';end if;
 names:=upper(btrim(coalesce(p_data->>'given_names','')));
 paternal:=upper(btrim(coalesce(p_data->>'paternal_surname','')));
 maternal:=nullif(upper(btrim(coalesce(p_data->>'maternal_surname',''))),'');
 dni_value:=nullif(btrim(coalesce(p_data->>'dni','')),'');
 title:=btrim(coalesce(p_data->>'job_title',''));
 code:=nullif(upper(btrim(coalesce(p_data->>'claimed_code',''))),'');
 role_name:=nullif(btrim(coalesce(p_data->>'requested_role','')),'');
 comments_value:=nullif(btrim(coalesce(p_data->>'comments','')),'');
 begin dept:=nullif(p_data->>'requested_department_id','')::uuid;
 exception when invalid_text_representation then raise exception 'Departamento inválido' using errcode='22023';end;
 begin section:=nullif(p_data->>'requested_section_id','')::uuid;
 exception when invalid_text_representation then raise exception 'Sección inválida' using errcode='22023';end;
 if length(names)>120 or length(paternal)>80 or length(coalesce(maternal,''))>80 or length(title)>150 or
    length(coalesce(comments_value,''))>500 or (dni_value is not null and dni_value !~ '^[0-9]{8}$') or
    (code is not null and code !~ '^[A-Z0-9][A-Z0-9_-]{1,31}$') or
    (role_name is not null and role_name not in ('supervisor','jefe')) then
  raise exception 'Revisa nombres, DNI, cargo, código, rol y comentarios' using errcode='22023';end if;
 if dept is not null and not exists(select 1 from public.departments d where d.id=dept and d.active) then
  raise exception 'Selecciona un departamento activo' using errcode='22023';end if;
 if section is not null and not exists(select 1 from public.organizational_sections s where s.id=section and s.department_id=dept and s.active) then
  raise exception 'Selecciona una sección activa del departamento elegido' using errcode='22023';end if;
 if coalesce(p_submit,false) and (names='' or paternal='' or dni_value is null or title='' or dept is null or section is null or role_name is null) then
  raise exception 'Completa nombres, apellido, DNI, cargo, departamento, sección y rol antes de enviar' using errcode='22023';end if;
 select * into old_row from public.user_registration_requests where auth_user_id=actor_id for update;
 if found then
  if p_expected_revision is null or old_row.revision<>p_expected_revision then
   raise exception 'La solicitud cambió; vuelve a cargarla' using errcode='40001';end if;
  update public.user_registration_requests set given_names=nullif(names,''),paternal_surname=nullif(paternal,''),maternal_surname=maternal,
   dni=dni_value,requested_department_id=dept,requested_section_id=section,job_title=nullif(title,''),claimed_code=code,requested_role=role_name,comments=comments_value,
   status=case when p_submit then 'submitted' else 'draft' end,revision=revision+1,updated_at=clock_timestamp(),
   submitted_at=case when p_submit then clock_timestamp() else submitted_at end,verified_by=null,verified_at=null,verification_reason=null
   where auth_user_id=actor_id returning * into saved;
 else
  if p_expected_revision is not null then raise exception 'La solicitud cambió; vuelve a cargarla' using errcode='40001';end if;
  insert into public.user_registration_requests(auth_user_id,given_names,paternal_surname,maternal_surname,dni,requested_department_id,requested_section_id,job_title,claimed_code,requested_role,comments,status,submitted_at)
   values(actor_id,nullif(names,''),nullif(paternal,''),maternal,dni_value,dept,section,nullif(title,''),code,role_name,comments_value,
    case when p_submit then 'submitted' else 'draft' end,case when p_submit then clock_timestamp() else null end) returning * into saved;
 end if;
 insert into public.user_registration_audit(auth_user_id,actor_id,action,previous_data,new_data)
  values(actor_id,actor_id,case when p_submit then 'submit' else 'save' end,to_jsonb(old_row),to_jsonb(saved));
 return saved;
end $$;

-- When an approved registration is linked to its official roster row, bind the
-- declared section atomically. Existing legacy links without a registration stay untouched.
create function tareo360_user_admin.bind_registration_section_to_personnel() returns trigger
 language plpgsql security definer set search_path='' as $$
declare requested uuid;
begin
 if old.auth_user_id is null and new.auth_user_id is not null then
  select r.requested_section_id into requested from public.user_registration_requests r
   where r.auth_user_id=new.auth_user_id and r.status='submitted' and r.verified_by is not null;
  if found then
   if requested is null then raise exception 'La solicitud verificada no tiene sección' using errcode='22023';end if;
   if new.section_id is not null and new.section_id is distinct from requested then
    raise exception 'La sección de la ficha no coincide con la solicitud verificada' using errcode='22023';end if;
   new.section_id:=requested;
  end if;
 end if;
 return new;
end $$;
revoke all on function tareo360_user_admin.bind_registration_section_to_personnel() from public,anon,authenticated;
create trigger personnel_bind_registration_section before update of auth_user_id on public.personnel_directory
 for each row execute function tareo360_user_admin.bind_registration_section_to_personnel();

create function tareo360_user_admin.sync_profile_section_from_personnel() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 if new.auth_user_id is not null and (old.auth_user_id is distinct from new.auth_user_id or old.section_id is distinct from new.section_id) then
  update public.profiles set section_id=new.section_id where id=new.auth_user_id;
 end if;
 return new;
end $$;
revoke all on function tareo360_user_admin.sync_profile_section_from_personnel() from public,anon,authenticated;
create constraint trigger personnel_sync_profile_section after update of auth_user_id,section_id on public.personnel_directory
 deferrable initially deferred for each row execute function tareo360_user_admin.sync_profile_section_from_personnel();

commit;
