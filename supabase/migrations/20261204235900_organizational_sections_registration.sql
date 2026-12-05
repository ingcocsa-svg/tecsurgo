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
    or to_regclass('tareo360_user_admin.user_administration_lock') is null
    or to_regclass('public.team_assignments') is null
    or to_regprocedure('tareo360_team.can_access_record(uuid,uuid,date,boolean)') is null then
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



-- The assistant role is assigned only by an administrator, never through self-registration.
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
 check(role in ('admin','jefe','supervisor','asistente_operativo'));
alter table public.personnel_directory drop constraint if exists personnel_directory_authorized_role_check;
alter table public.personnel_directory add constraint personnel_directory_authorized_role_check
 check(authorized_role in ('jefe','supervisor','asistente_operativo'));

-- Extend the existing administrative RPCs without replacing their concurrency/audit flow.
do $role_support$
declare definition text; patched text;
begin
 definition:=pg_get_functiondef('tareo360_user_admin.manage_user(uuid,text,text,uuid,text,bigint,text,text)'::regprocedure);
 patched:=replace(definition,$old$p_role not in ('supervisor','jefe')$old$,$new$p_role not in ('supervisor','jefe','asistente_operativo')$new$);
 if patched=definition then raise exception 'No se pudo ampliar manage_user';end if;
 execute patched;

 definition:=pg_get_functiondef('tareo360_user_admin.import_personnel(jsonb)'::regprocedure);
 patched:=replace(definition,$old$role_name not in ('jefe','supervisor')$old$,$new$role_name not in ('jefe','supervisor','asistente_operativo')$new$);
 if patched=definition then raise exception 'No se pudo ampliar import_personnel';end if;
 execute patched;

 definition:=pg_get_functiondef('tareo360_user_admin.attach_existing_personnel(uuid,uuid,text,boolean)'::regprocedure);
 patched:=replace(definition,$old$target.role not in ('supervisor','jefe')$old$,$new$target.role not in ('supervisor','jefe','asistente_operativo')$new$);
 if patched=definition then raise exception 'No se pudo ampliar attach_existing_personnel';end if;
 definition:=replace(patched,
  $old$mail:=tareo360_user_admin.verified_google_email(target.id);$old$,
  $new$if person.authorized_role='asistente_operativo' and exists(
    select 1 from public.team_assignments a where (a.supervisor_id=target.id or a.chief_id=target.id)
     and daterange(a.valid_from,a.valid_until,'[)') @> (clock_timestamp() at time zone 'America/Lima')::date
   ) then raise exception 'Cierra la asignación vigente antes de cambiar a Asistente operativo' using errcode='55000';end if;
  mail:=tareo360_user_admin.verified_google_email(target.id);$new$);
 if definition=patched then raise exception 'No se pudo proteger attach_existing_personnel';end if;
 execute definition;

 definition:=pg_get_functiondef('tareo360_user_admin.correct_personnel(uuid,bigint,jsonb,text)'::regprocedure);
 patched:=replace(definition,
  $old$title text; role_name text; dept uuid; mail text; state text; official_name text; old_name text;$old$,
  $new$title text; role_name text; dept uuid; section uuid; old_section uuid; mail text; state text; official_name text; old_name text;$new$);
 if patched=definition then raise exception 'No se pudo ampliar la declaración de correct_personnel';end if;
 definition:=patched;
 patched:=replace(definition,
  $old$exception when invalid_text_representation then raise exception 'Departamento inválido' using errcode='22023';end;$old$,
  $new$exception when invalid_text_representation then raise exception 'Departamento inválido' using errcode='22023';end;
 begin section:=nullif(p_data->>'section_id','')::uuid;
 exception when invalid_text_representation then raise exception 'Sección inválida' using errcode='22023';end;
 if not (p_data ? 'section_id') then section:=person.section_id;end if;
 old_section:=person.section_id;
 if role_name='asistente_operativo' then section:=null;end if;$new$);
 if patched=definition then raise exception 'No se pudo leer section_id en correct_personnel';end if;
 definition:=patched;
 patched:=replace(definition,$old$role_name not in ('jefe','supervisor')$old$,$new$role_name not in ('jefe','supervisor','asistente_operativo')$new$);
 if patched=definition then raise exception 'No se pudo ampliar el rol en correct_personnel';end if;
 definition:=patched;
 patched:=replace(definition,
  $old$if not exists(select 1 from public.departments where id=dept and (state='inactive' or active)) then
  raise exception 'Departamento inexistente o inactivo' using errcode='22023';end if;$old$,
  $new$if not exists(select 1 from public.departments where id=dept and active) then
  raise exception 'Departamento inexistente o inactivo' using errcode='22023';end if;
 if section is not null and not exists(select 1 from public.organizational_sections where id=section and department_id=dept and active) then
  raise exception 'La sección debe estar activa y pertenecer al departamento' using errcode='22023';end if;$new$);
 if patched=definition then raise exception 'No se pudo validar section_id en correct_personnel';end if;
 definition:=patched;
 patched:=replace(definition,
  $old$(person.given_names,person.paternal_surname,person.maternal_surname,person.authorized_role,person.department_id,person.authorized_email,person.employment_status)$old$,
  $new$(person.given_names,person.paternal_surname,person.maternal_surname,person.authorized_role,person.department_id,person.section_id,person.authorized_email,person.employment_status)$new$);
 if patched=definition then raise exception 'No se pudo proteger section_id en solicitudes pendientes';end if;
 definition:=patched;
 patched:=replace(definition,
  $old$old_name:=btrim(person.given_names||' '||person.paternal_surname||' '||coalesce(person.maternal_surname,''));$old$,
  $new$if person.auth_user_id is not null and
   (person.section_id is distinct from section or person.authorized_role is distinct from role_name) and
   exists(select 1 from public.team_assignments a where (a.chief_id=person.auth_user_id or a.supervisor_id=person.auth_user_id)
    and daterange(a.valid_from,a.valid_until,'[)') @> (clock_timestamp() at time zone 'America/Lima')::date) then
  raise exception 'Cierra la asignación vigente antes de cambiar la sección o el rol' using errcode='55000';end if;
 old_name:=btrim(person.given_names||' '||person.paternal_surname||' '||coalesce(person.maternal_surname,''));$new$);
 if patched=definition then raise exception 'No se pudo proteger asignaciones vigentes';end if;
 definition:=patched;
 patched:=replace(definition,
  $old$job_title=title,authorized_role=role_name,department_id=dept,authorized_email=mail,employment_status=state,$old$,
  $new$job_title=title,authorized_role=role_name,department_id=dept,section_id=section,authorized_email=mail,employment_status=state,$new$);
 if patched=definition then raise exception 'No se pudo guardar section_id en correct_personnel';end if;
 definition:=patched;
 patched:=replace(definition,
  $oldreason',p_reason,'previous_name',old_name,'new_name',official_name$old$,
  $newreason',p_reason,'previous_name',old_name,'new_name',official_name,'previous_section_id',old_section,'new_section_id',section$new$);
 if patched=definition then raise exception 'No se pudo auditar section_id en correct_personnel';end if;
 execute patched;
end
$role_support$;


-- Carry the requested section through personnel import, approval and profile linking.
do $section_registration_support$
declare definition text; patched text;
begin
 definition:=pg_get_functiondef('tareo360_user_admin.import_personnel(jsonb)'::regprocedure);
 patched:=replace(definition,
  $old$dept uuid; mail text; state text;$old$,
  $new$dept uuid; section uuid; mail text; state text;$new$);
 if patched=definition then raise exception 'No se pudo ampliar la sección de import_personnel';end if;
 definition:=patched;
 patched:=replace(definition,
  $old$begin dept:=(item->>'department_id')::uuid;
  exception when invalid_text_representation then raise exception 'Departamento inválido para %',code using errcode='22023';end;$old$,
  $new$begin dept:=(item->>'department_id')::uuid;
  exception when invalid_text_representation then raise exception 'Departamento inválido para %',code using errcode='22023';end;
  section:=null;
  begin section:=nullif(item->>'section_id','')::uuid;
  exception when invalid_text_representation then raise exception 'Sección inválida para %',code using errcode='22023';end;$new$);
 if patched=definition then raise exception 'No se pudo leer section_id en import_personnel';end if;
 definition:=patched;
 patched:=replace(definition,
  $old$if dept is null or not exists(select 1 from public.departments d where d.id=dept and (state='inactive' or d.active)) then
   raise exception 'Departamento inexistente o inactivo para %',code using errcode='22023';end if;
  select * into existing from public.personnel_directory where personnel_code=code for update;
  if found then$old$,
  $new$if dept is null or not exists(select 1 from public.departments d where d.id=dept and (state='inactive' or d.active)) then
   raise exception 'Departamento inexistente o inactivo para %',code using errcode='22023';end if;
  select * into existing from public.personnel_directory where personnel_code=code for update;
  if found and not (item ? 'section_id') then section:=existing.section_id;end if;
  if role_name='asistente_operativo' then section:=null;end if;
  if section is not null and not exists(select 1 from public.organizational_sections where id=section and department_id=dept and active) then
   raise exception 'Sección inexistente, inactiva o ajena al departamento para %',code using errcode='22023';end if;
  if found then$new$);
 if patched=definition then raise exception 'No se pudo validar section_id en import_personnel';end if;
 definition:=patched;
 patched:=replace(definition,
  $old$(existing.given_names,existing.paternal_surname,existing.maternal_surname,existing.job_title,existing.authorized_role,existing.department_id,existing.authorized_email,existing.employment_status)$old$,
  $new$(existing.given_names,existing.paternal_surname,existing.maternal_surname,existing.job_title,existing.authorized_role,existing.department_id,existing.section_id,existing.authorized_email,existing.employment_status)$new$);
 if patched=definition then raise exception 'No se pudo proteger section_id en import_personnel';end if;
 definition:=patched;
 patched:=replace(definition,
  $old$job_title=title,authorized_role=role_name,department_id=dept,authorized_email=mail,employment_status=state,$old$,
  $new$job_title=title,authorized_role=role_name,department_id=dept,section_id=section,authorized_email=mail,employment_status=state,$new$);
 if patched=definition then raise exception 'No se pudo guardar section_id al importar';end if;
 definition:=patched;
 patched:=replace(definition,
  $old$insert into public.personnel_directory(personnel_code,given_names,paternal_surname,maternal_surname,job_title,authorized_role,department_id,authorized_email,employment_status)
    values(code,names,paternal,maternal,title,role_name,dept,mail,state);$old$,
  $new$insert into public.personnel_directory(personnel_code,given_names,paternal_surname,maternal_surname,job_title,authorized_role,department_id,section_id,authorized_email,employment_status)
    values(code,names,paternal,maternal,title,role_name,dept,section,mail,state);$new$);
 if patched=definition then raise exception 'No se pudo insertar section_id al importar';end if;
 execute patched;

 definition:=pg_get_functiondef('tareo360_user_admin.correct_personnel(uuid,bigint,jsonb,text)'::regprocedure);
 patched:=replace(definition,
  $old$end if;
 insert into public.personnel_link_audit(personnel_id,auth_user_id,actor_id,action,details)$old$,
  $new$end if;
 if person.auth_user_id is not null then update public.profiles set section_id=section where id=person.auth_user_id;end if;
 insert into public.personnel_link_audit(personnel_id,auth_user_id,actor_id,action,details)$new$);
 if patched=definition then raise exception 'No se pudo sincronizar section_id con profiles en correct_personnel';end if;
 execute patched;

 definition:=pg_get_functiondef('tareo360_user_admin.review_personnel_request(uuid,uuid,text,text,boolean)'::regprocedure);
 patched:=replace(definition,
  $old$mail text; target public.profiles; official_name text; exact_mail boolean;$old$,
  $new$mail text; target public.profiles; official_name text; exact_mail boolean; registration public.user_registration_requests;$new$);
 if patched=definition then raise exception 'No se pudo preparar la sección de la solicitud de vinculación';end if;
 definition:=patched;
 patched:=replace(definition,
  $old$exact_mail:=coalesce(person.authorized_email=mail,false);$old$,
  $new$exact_mail:=coalesce(person.authorized_email=mail,false);
 select * into registration from public.user_registration_requests
  where auth_user_id=req.auth_user_id and status='submitted' and verified_by is not null for update;
 if found and registration.requested_section_id is not null then
  if not exists(select 1 from public.organizational_sections where id=registration.requested_section_id and department_id=person.department_id and active) then
   raise exception 'La sección declarada ya no está activa o no corresponde al departamento' using errcode='22023';end if;
  if person.section_id is null then
   update public.personnel_directory set section_id=registration.requested_section_id,revision=revision+1,updated_at=clock_timestamp()
    where id=person.id returning * into person;
  elsif person.section_id is distinct from registration.requested_section_id and length(btrim(coalesce(p_reason,'')))<10 then
   raise exception 'La sección oficial difiere de la declarada; documenta la verificación' using errcode='22023';end if;
 end if;
 if person.section_id is not null and not exists(select 1 from public.organizational_sections where id=person.section_id and department_id=person.department_id and active) then
  raise exception 'La sección de la ficha no está activa o no corresponde al departamento' using errcode='22023';end if;$new$);
 if patched=definition then raise exception 'No se pudo heredar la sección declarada al aprobar';end if;
 definition:=patched;
 patched:=replace(definition,
  $old$perform tareo360_user_admin.manage_user(target.id,'approve',person.authorized_role,person.department_id,
  coalesce(nullif(btrim(p_reason),''),'Correo Google verificado coincide con el padrón'),target.revision,official_name,target.dni);$old$,
  $new$perform tareo360_user_admin.manage_user(target.id,'approve',person.authorized_role,person.department_id,
  coalesce(nullif(btrim(p_reason),''),'Correo Google verificado coincide con el padrón'),target.revision,official_name,target.dni);
 update public.profiles set section_id=person.section_id where id=target.id;$new$);
 if patched=definition then raise exception 'No se pudo guardar section_id en profiles al aprobar';end if;
 definition:=patched;
 patched:=replace(definition,
  $old$jsonb_build_object('exact_email',exact_mail,'manual_verification',coalesce(p_identity_verified,false),'reason',p_reason)$old$,
  $new$jsonb_build_object('exact_email',exact_mail,'manual_verification',coalesce(p_identity_verified,false),'reason',p_reason,'section_id',person.section_id)$new$);
 if patched=definition then raise exception 'No se pudo auditar section_id al aprobar';end if;
 execute patched;

 definition:=pg_get_functiondef('tareo360_user_admin.attach_existing_personnel(uuid,uuid,text,boolean)'::regprocedure);
 patched:=replace(definition,
  $old$official_name:=btrim(person.given_names||' '||person.paternal_surname||' '||coalesce(person.maternal_surname,''));
 update public.personnel_directory set auth_user_id=target.id,link_status='linked',revision=revision+1,updated_at=clock_timestamp() where id=person.id;$old$,
  $new$official_name:=btrim(person.given_names||' '||person.paternal_surname||' '||coalesce(person.maternal_surname,''));
 if person.authorized_role='asistente_operativo' then person.section_id:=null;
 elsif person.section_id is null and target.section_id is not null and exists(
  select 1 from public.organizational_sections where id=target.section_id and department_id=person.department_id and active
 ) then
  update public.personnel_directory set section_id=target.section_id,revision=revision+1,updated_at=clock_timestamp()
   where id=person.id returning * into person;
 end if;
 if person.section_id is distinct from target.section_id and exists(
  select 1 from public.team_assignments a where (a.supervisor_id=target.id or a.chief_id=target.id)
   and daterange(a.valid_from,a.valid_until,'[)') @> (clock_timestamp() at time zone 'America/Lima')::date
 ) then raise exception 'Cierra la asignación vigente antes de cambiar la sección' using errcode='55000';end if;
 update public.personnel_directory set auth_user_id=target.id,link_status='linked',revision=revision+1,updated_at=clock_timestamp() where id=person.id;$new$);
 if patched=definition then raise exception 'No se pudo preservar la sección al conciliar cuentas existentes';end if;
 definition:=patched;
 patched:=replace(definition,
  $old$perform tareo360_user_admin.manage_user(target.id,'update',person.authorized_role,person.department_id,p_reason,target.revision,official_name,target.dni);$old$,
  $new$perform tareo360_user_admin.manage_user(target.id,'update',person.authorized_role,person.department_id,p_reason,target.revision,official_name,target.dni);
 update public.profiles set section_id=person.section_id where id=target.id;$new$);
 if patched=definition then raise exception 'No se pudo sincronizar la sección de la cuenta existente';end if;
 definition:=patched;
 patched:=replace(definition,
  $old$jsonb_build_object('exact_mail',exact_mail,'reason',p_reason)$old$,
  $new$jsonb_build_object('exact_mail',exact_mail,'reason',p_reason,'section_id',person.section_id)$new$);
 if patched=definition then raise exception 'No se pudo auditar la sección de la cuenta existente';end if;
 execute patched;

 definition:=pg_get_functiondef('tareo360_user_admin.approve_registration_atomic(uuid,bigint,bigint,uuid,bigint,jsonb,text,text,boolean)'::regprocedure);
 patched:=replace(definition,
  $old
 on public.personnel_directory(department_id,section_id) where employment_status='active' and link_status='linked';
create index profiles_department_section_role_idx
 on public.profiles(department_id,section_id,role) where active and approval_status='approved';

-- Team assignments remain the platform's source of supervisor-to-chief distribution.
-- The supervisor inherits the verified chief section; section history is immutable.
alter table public.team_assignments add column section_id uuid;
alter table public.team_assignments add constraint team_assignments_section_department_fk
 foreign key(section_id,department_id) references public.organizational_sections(id,department_id);
create index team_assignments_section_period_idx
 on public.team_assignments(chief_id,section_id,valid_from,valid_until);

create or replace function tareo360_team.sync_assignment_section()
returns trigger language plpgsql security definer set search_path='' as $$
declare chief_section uuid; personnel_id uuid; personnel_section uuid; profile_section uuid;
begin
 if tg_op='UPDATE' then
  if new.section_id is distinct from old.section_id then
   raise exception 'La sección histórica de una asignación no se puede modificar' using errcode='55000';
  end if;
  return new;
 end if;
 select c.section_id into chief_section
 from public.profiles c join public.organizational_sections s
  on s.id=c.section_id and s.department_id=c.department_id and s.active
 where c.id=new.chief_id and c.role='jefe' and c.active and c.approval_status='approved'
  and c.department_id=new.department_id for update of c;
 if chief_section is null then
  raise exception 'El jefe debe tener una sección activa antes de asignar supervisores' using errcode='23514';
 end if;
 select pd.id,pd.section_id,pr.section_id into personnel_id,personnel_section,profile_section
 from public.personnel_directory pd join public.profiles pr on pr.id=pd.auth_user_id
 where pr.id=new.supervisor_id and pd.authorized_role='supervisor' and pd.department_id=new.department_id
  and pr.role='supervisor' and pr.department_id=new.department_id and pd.employment_status='active'
  and pd.link_status='linked' and pr.active and pr.approval_status='approved'
 for update of pd,pr;
 if personnel_id is null then raise exception 'El supervisor debe tener una ficha activa y vinculada' using errcode='23514';end if;
 if (personnel_section is not null and personnel_section<>chief_section)
    or (profile_section is not null and profile_section<>chief_section) then
  raise exception 'El supervisor y el jefe deben pertenecer a la misma sección' using errcode='23514';
 end if;
 if personnel_section is distinct from chief_section then
  update public.personnel_directory set section_id=chief_section,revision=revision+1,updated_at=clock_timestamp()
   where id=personnel_id;
  insert into public.personnel_link_audit(personnel_id,auth_user_id,actor_id,action,details)
   values(personnel_id,new.supervisor_id,auth.uid(),'correct',
    jsonb_build_object('reason','Sección heredada automáticamente al asignar el equipo',
     'previous_section_id',personnel_section,'new_section_id',chief_section,'team_assignment_id',new.id));
 end if;
 if profile_section is distinct from chief_section then
  update public.profiles set section_id=chief_section where id=new.supervisor_id;
 end if;
 new.section_id:=chief_section;
 return new;
end $$;
revoke all on function tareo360_team.sync_assignment_section() from public,anon,authenticated;
create trigger team_assignment_section_sync before insert or update on public.team_assignments
 for each row execute function tareo360_team.sync_assignment_section();

create or replace function tareo360_team.can_access_record(p_owner uuid,p_department uuid,p_work_date date,p_write boolean default false)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare actor public.profiles;
begin
 select * into actor from public.profiles p where p.id=auth.uid() and p.active and p.approval_status='approved';
 if actor.id is null then return false;end if;
 if actor.role='admin' then return true;end if;
 if actor.department_id is distinct from p_department then return false;end if;
 if actor.role='supervisor' then return actor.id=p_owner;end if;
 if actor.role='asistente_operativo' then return true;end if;
 if actor.role<>'jefe' or p_work_date is null then return false;end if;
 return exists(
  select 1 from public.team_assignments a join public.profiles target on target.id=a.supervisor_id
  where a.chief_id=actor.id and a.supervisor_id=p_owner and a.department_id=p_department
   and target.role='supervisor' and target.active and target.approval_status='approved'
   and target.department_id=p_department
   and (actor.section_id is null or (target.section_id=actor.section_id and (a.section_id is null or a.section_id=actor.section_id)))
   and daterange(a.valid_from,a.valid_until,'[)') @> (current_timestamp at time zone 'America/Lima')::date
   and daterange(a.valid_from,a.valid_until,'[)') @> p_work_date
 );
end $$;
revoke all on function tareo360_team.can_access_record(uuid,uuid,date,boolean) from public,anon,authenticated;
grant execute on function tareo360_team.can_access_record(uuid,uuid,date,boolean) to authenticated;

-- Automatically distribute only departments with exactly one active jefe and one active section.
-- Ambiguous departments and conflicting existing sections are reported, never guessed.
create or replace function public.admin_auto_assign_unambiguous_teams()
returns jsonb language plpgsql security definer set search_path='' as $$
declare d record; v_chief_id uuid; v_chief_section uuid; v_section_id uuid; s record;
 v_today date:=(clock_timestamp() at time zone 'America/Lima')::date;
 v_assigned integer:=0; v_sectioned_chiefs integer:=0; v_sectioned_supervisors integer:=0;
 v_skipped_departments jsonb:='[]'::jsonb; v_skipped_supervisors jsonb:='[]'::jsonb;
begin
 if not tareo360_user_admin.personnel_is_admin() then raise exception 'Administrador activo requerido' using errcode='42501';end if;
 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 for d in
  select dep.id,dep.name,
   (select count(*) from public.profiles c join public.personnel_directory cp on cp.auth_user_id=c.id
    where c.department_id=dep.id and c.role='jefe' and c.active and c.approval_status='approved'
     and cp.authorized_role='jefe' and cp.employment_status='active' and cp.link_status='linked') chiefs,
   (select count(*) from public.organizational_sections sec where sec.department_id=dep.id and sec.active) sections
  from public.departments dep
  where exists(select 1 from public.profiles p join public.personnel_directory pd on pd.auth_user_id=p.id
   where p.department_id=dep.id and p.role='supervisor' and p.active and p.approval_status='approved'
    and pd.authorized_role='supervisor' and pd.employment_status='active' and pd.link_status='linked')
  order by dep.name
 loop
  if d.chiefs<>1 or d.sections<>1 then
   v_skipped_departments:=v_skipped_departments||jsonb_build_array(jsonb_build_object('department',d.name,
    'reason',case when d.chiefs<>1 then 'Hay '||d.chiefs||' jefes activos; no existe una relación única'
     else 'Hay '||d.sections||' secciones activas; no existe una sección única' end));
   continue;
  end if;
  select c.id,coalesce(cp.section_id,c.section_id) into v_chief_id,v_chief_section
  from public.profiles c join public.personnel_directory cp on cp.auth_user_id=c.id
  where c.department_id=d.id and c.role='jefe' and c.active and c.approval_status='approved'
   and cp.authorized_role='jefe' and cp.employment_status='active' and cp.link_status='linked'
  order by c.id limit 1;
  select sec.id into v_section_id from public.organizational_sections sec
   where sec.department_id=d.id and sec.active order by sec.name limit 1;
  if ((select section_id from public.profiles where id=v_chief_id) is not null
       and (select section_id from public.profiles where id=v_chief_id) is distinct from v_section_id)
     or ((select section_id from public.personnel_directory where auth_user_id=v_chief_id) is not null
       and (select section_id from public.personnel_directory where auth_user_id=v_chief_id) is distinct from v_section_id) then
   v_skipped_departments:=v_skipped_departments||jsonb_build_array(jsonb_build_object('department',d.name,'reason','El jefe ya tiene una sección diferente'));
   continue;
  end if;
  if (select section_id from public.personnel_directory where auth_user_id=v_chief_id) is null then
   update public.personnel_directory pd set section_id=v_section_id,revision=revision+1,updated_at=clock_timestamp()
    where pd.auth_user_id=v_chief_id and pd.section_id is null;
   insert into public.personnel_link_audit(personnel_id,auth_user_id,actor_id,action,details)
    select pd.id,v_chief_id,auth.uid(),'correct',jsonb_build_object('reason','Sección asignada automáticamente: única sección activa del departamento','new_section_id',v_section_id)
    from public.personnel_directory pd where pd.auth_user_id=v_chief_id;
   v_sectioned_chiefs:=v_sectioned_chiefs+1;
  end if;
  if (select section_id from public.profiles where id=v_chief_id) is null then
   update public.profiles pr set section_id=v_section_id where pr.id=v_chief_id;
  end if;
  for s in
   select p.id,pd.id as personnel_id,p.section_id as profile_section,pd.section_id as personnel_section
   from public.profiles p join public.personnel_directory pd on pd.auth_user_id=p.id
   where p.department_id=d.id and p.role='supervisor' and p.active and p.approval_status='approved'
    and pd.authorized_role='supervisor' and pd.employment_status='active' and pd.link_status='linked'
   order by p.id for update of p,pd
  loop
   if (s.profile_section is not null and s.profile_section is distinct from v_section_id)
      or (s.personnel_section is not null and s.personnel_section is distinct from v_section_id) then
    v_skipped_supervisors:=v_skipped_supervisors||jsonb_build_array(jsonb_build_object('department',d.name,'supervisor_id',s.id,'reason','La ficha ya tiene una sección diferente'));
    continue;
   end if;
   if s.personnel_section is null then
    update public.personnel_directory pd set section_id=v_section_id,revision=revision+1,updated_at=clock_timestamp() where pd.id=s.personnel_id;
    insert into public.personnel_link_audit(personnel_id,auth_user_id,actor_id,action,details)
     values(s.personnel_id,s.id,auth.uid(),'correct',jsonb_build_object('reason','Sección heredada de la única sección activa del departamento','new_section_id',v_section_id));
   end if;
   if s.profile_section is null then update public.profiles pr set section_id=v_section_id where pr.id=s.id;end if;
   if not exists(select 1 from public.team_assignments a where a.supervisor_id=s.id
      and daterange(a.valid_from,a.valid_until,'[)') && daterange(v_today,null,'[)')) then
    execute 'select public.admin_create_team_assignment($1,$2,$3,$4)'
     using s.id,v_chief_id,v_today,'Asignación automática segura: único jefe y única sección activa del departamento';
    v_assigned:=v_assigned+1;
   else
    v_skipped_supervisors:=v_skipped_supervisors||jsonb_build_array(jsonb_build_object('department',d.name,'supervisor_id',s.id,'reason','Ya existe una vigencia de equipo; se conserva el historial'));
   end if;
   if s.profile_section is null or s.personnel_section is null then v_sectioned_supervisors:=v_sectioned_supervisors+1;end if;
  end loop;
 end loop;
 return jsonb_build_object('assigned_count',v_assigned,'sectioned_chiefs',v_sectioned_chiefs,
  'sectioned_supervisors',v_sectioned_supervisors,'skipped_departments',v_skipped_departments,
  'skipped_supervisors',v_skipped_supervisors);
end $$;
revoke all on function public.admin_auto_assign_unambiguous_teams() from public,anon,authenticated;
grant execute on function public.admin_auto_assign_unambiguous_teams() to authenticated;

create or replace function public.organizational_sections_status()
returns integer language sql stable security definer set search_path='' as $$
 select case when tareo360_user_admin.personnel_is_admin() then 1 else 0 end
$$;
revoke all on function public.organizational_sections_status() from public,anon;
grant execute on function public.organizational_sections_status() to authenticated;

-- The assistant sees its department but can only observe/return records with a reason.
do $assistant_policies$
begin
 if exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_department_guard') then
  execute $p$alter policy records_department_guard on public.work_records using (
   (select tareo_private.is_admin()) or exists(select 1 from public.profiles actor
    where actor.id=auth.uid() and actor.active and actor.approval_status='approved'
     and actor.role in ('jefe','supervisor','asistente_operativo') and actor.department_id=work_records.department_id)
  ) with check (
   (select tareo_private.is_admin()) or exists(select 1 from public.profiles actor
    where actor.id=auth.uid() and actor.active and actor.approval_status='approved'
     and actor.role in ('jefe','supervisor','asistente_operativo') and actor.department_id=work_records.department_id)
  )$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_department_read') then
  execute $p$alter policy records_department_read on public.work_records using (
   tareo_private.is_active() and ((select tareo_private.is_admin()) or exists(select 1 from public.profiles actor
    where actor.id=auth.uid() and actor.active and actor.approval_status='approved'
     and actor.role in ('jefe','supervisor','asistente_operativo') and actor.department_id=work_records.department_id))
  )$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_update_role_guard') then
  execute $p$alter policy records_update_role_guard on public.work_records using (
   (select tareo_private.is_admin()) or owner_id=auth.uid() or tareo_private.is_manager_of(department_id)
   or exists(select 1 from public.profiles actor where actor.id=auth.uid() and actor.role='asistente_operativo'
    and actor.active and actor.approval_status='approved' and actor.department_id=work_records.department_id)
  ) with check (
   (select tareo_private.is_admin()) or owner_id=auth.uid() or tareo_private.is_manager_of(department_id)
   or exists(select 1 from public.profiles actor where actor.id=auth.uid() and actor.role='asistente_operativo'
    and actor.active and actor.approval_status='approved' and actor.department_id=work_records.department_id)
  )$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.profiles'::regclass and polname='profiles_read') then
  execute $p$alter policy profiles_read on public.profiles using (
   id=auth.uid() or (select tareo_private.is_admin()) or (active and (
    tareo_private.is_manager_of(department_id) or exists(select 1 from public.profiles actor
     where actor.id=auth.uid() and actor.role='asistente_operativo' and actor.active
      and actor.approval_status='approved' and actor.department_id=profiles.department_id)))
  )$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.profiles'::regclass and polname='profiles_read_scope_guard') then
  execute $p$alter policy profiles_read_scope_guard on public.profiles using (
   id=auth.uid() or (select tareo_private.is_admin()) or (active and (
    tareo_private.is_manager_of(department_id) or exists(select 1 from public.profiles actor
     where actor.id=auth.uid() and actor.role='asistente_operativo' and actor.active
      and actor.approval_status='approved' and actor.department_id=profiles.department_id)))
  )$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_assigned_team_read') then
  execute $p$alter policy records_assigned_team_read on public.work_records using(
   tareo360_team.can_access_record(owner_id,department_id,work_date,false))$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_assigned_team_update') then
  execute $p$alter policy records_assigned_team_update on public.work_records using(
   tareo360_team.can_access_record(owner_id,department_id,work_date,true))
   with check(tareo360_team.can_access_record(owner_id,department_id,work_date,true))$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.profiles'::regclass and polname='profiles_assigned_team_read') then
  execute $p$alter policy profiles_assigned_team_read on public.profiles using(
   id=auth.uid() or (select tareo360_user_admin.personnel_is_admin()) or (active and
   tareo360_team.can_access_record(id,department_id,(current_timestamp at time zone 'America/Lima')::date,true)))$p$;
 end if;
end
$assistant_policies$;

drop policy if exists records_assistant_no_insert on public.work_records;
create policy records_assistant_no_insert on public.work_records as restrictive for insert to authenticated
 with check(not exists(select 1 from public.profiles actor where actor.id=auth.uid()
  and actor.role='asistente_operativo' and actor.active and actor.approval_status='approved'));
drop policy if exists records_assistant_no_delete on public.work_records;
create policy records_assistant_no_delete on public.work_records as restrictive for delete to authenticated
 using(not exists(select 1 from public.profiles actor where actor.id=auth.uid()
  and actor.role='asistente_operativo' and actor.active and actor.approval_status='approved'));

notify pgrst,'reload schema';

commit;
department_id',btrim(coalesce(p_personnel_data->>'department_id','')),
  'authorized_email',$old$,
  $new
 on public.personnel_directory(department_id,section_id) where employment_status='active' and link_status='linked';
create index profiles_department_section_role_idx
 on public.profiles(department_id,section_id,role) where active and approval_status='approved';

-- Team assignments remain the platform's source of supervisor-to-chief distribution.
-- The supervisor inherits the verified chief section; section history is immutable.
alter table public.team_assignments add column section_id uuid;
alter table public.team_assignments add constraint team_assignments_section_department_fk
 foreign key(section_id,department_id) references public.organizational_sections(id,department_id);
create index team_assignments_section_period_idx
 on public.team_assignments(chief_id,section_id,valid_from,valid_until);

create or replace function tareo360_team.sync_assignment_section()
returns trigger language plpgsql security definer set search_path='' as $$
declare chief_section uuid; personnel_id uuid; personnel_section uuid; profile_section uuid;
begin
 if tg_op='UPDATE' then
  if new.section_id is distinct from old.section_id then
   raise exception 'La sección histórica de una asignación no se puede modificar' using errcode='55000';
  end if;
  return new;
 end if;
 select c.section_id into chief_section
 from public.profiles c join public.organizational_sections s
  on s.id=c.section_id and s.department_id=c.department_id and s.active
 where c.id=new.chief_id and c.role='jefe' and c.active and c.approval_status='approved'
  and c.department_id=new.department_id for update of c;
 if chief_section is null then
  raise exception 'El jefe debe tener una sección activa antes de asignar supervisores' using errcode='23514';
 end if;
 select pd.id,pd.section_id,pr.section_id into personnel_id,personnel_section,profile_section
 from public.personnel_directory pd join public.profiles pr on pr.id=pd.auth_user_id
 where pr.id=new.supervisor_id and pd.authorized_role='supervisor' and pd.department_id=new.department_id
  and pr.role='supervisor' and pr.department_id=new.department_id and pd.employment_status='active'
  and pd.link_status='linked' and pr.active and pr.approval_status='approved'
 for update of pd,pr;
 if personnel_id is null then raise exception 'El supervisor debe tener una ficha activa y vinculada' using errcode='23514';end if;
 if (personnel_section is not null and personnel_section<>chief_section)
    or (profile_section is not null and profile_section<>chief_section) then
  raise exception 'El supervisor y el jefe deben pertenecer a la misma sección' using errcode='23514';
 end if;
 if personnel_section is distinct from chief_section then
  update public.personnel_directory set section_id=chief_section,revision=revision+1,updated_at=clock_timestamp()
   where id=personnel_id;
  insert into public.personnel_link_audit(personnel_id,auth_user_id,actor_id,action,details)
   values(personnel_id,new.supervisor_id,auth.uid(),'correct',
    jsonb_build_object('reason','Sección heredada automáticamente al asignar el equipo',
     'previous_section_id',personnel_section,'new_section_id',chief_section,'team_assignment_id',new.id));
 end if;
 if profile_section is distinct from chief_section then
  update public.profiles set section_id=chief_section where id=new.supervisor_id;
 end if;
 new.section_id:=chief_section;
 return new;
end $$;
revoke all on function tareo360_team.sync_assignment_section() from public,anon,authenticated;
create trigger team_assignment_section_sync before insert or update on public.team_assignments
 for each row execute function tareo360_team.sync_assignment_section();

create or replace function tareo360_team.can_access_record(p_owner uuid,p_department uuid,p_work_date date,p_write boolean default false)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare actor public.profiles;
begin
 select * into actor from public.profiles p where p.id=auth.uid() and p.active and p.approval_status='approved';
 if actor.id is null then return false;end if;
 if actor.role='admin' then return true;end if;
 if actor.department_id is distinct from p_department then return false;end if;
 if actor.role='supervisor' then return actor.id=p_owner;end if;
 if actor.role='asistente_operativo' then return true;end if;
 if actor.role<>'jefe' or p_work_date is null then return false;end if;
 return exists(
  select 1 from public.team_assignments a join public.profiles target on target.id=a.supervisor_id
  where a.chief_id=actor.id and a.supervisor_id=p_owner and a.department_id=p_department
   and target.role='supervisor' and target.active and target.approval_status='approved'
   and target.department_id=p_department
   and (actor.section_id is null or (target.section_id=actor.section_id and (a.section_id is null or a.section_id=actor.section_id)))
   and daterange(a.valid_from,a.valid_until,'[)') @> (current_timestamp at time zone 'America/Lima')::date
   and daterange(a.valid_from,a.valid_until,'[)') @> p_work_date
 );
end $$;
revoke all on function tareo360_team.can_access_record(uuid,uuid,date,boolean) from public,anon,authenticated;
grant execute on function tareo360_team.can_access_record(uuid,uuid,date,boolean) to authenticated;

-- Automatically distribute only departments with exactly one active jefe and one active section.
-- Ambiguous departments and conflicting existing sections are reported, never guessed.
create or replace function public.admin_auto_assign_unambiguous_teams()
returns jsonb language plpgsql security definer set search_path='' as $$
declare d record; v_chief_id uuid; v_chief_section uuid; v_section_id uuid; s record;
 v_today date:=(clock_timestamp() at time zone 'America/Lima')::date;
 v_assigned integer:=0; v_sectioned_chiefs integer:=0; v_sectioned_supervisors integer:=0;
 v_skipped_departments jsonb:='[]'::jsonb; v_skipped_supervisors jsonb:='[]'::jsonb;
begin
 if not tareo360_user_admin.personnel_is_admin() then raise exception 'Administrador activo requerido' using errcode='42501';end if;
 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 for d in
  select dep.id,dep.name,
   (select count(*) from public.profiles c join public.personnel_directory cp on cp.auth_user_id=c.id
    where c.department_id=dep.id and c.role='jefe' and c.active and c.approval_status='approved'
     and cp.authorized_role='jefe' and cp.employment_status='active' and cp.link_status='linked') chiefs,
   (select count(*) from public.organizational_sections sec where sec.department_id=dep.id and sec.active) sections
  from public.departments dep
  where exists(select 1 from public.profiles p join public.personnel_directory pd on pd.auth_user_id=p.id
   where p.department_id=dep.id and p.role='supervisor' and p.active and p.approval_status='approved'
    and pd.authorized_role='supervisor' and pd.employment_status='active' and pd.link_status='linked')
  order by dep.name
 loop
  if d.chiefs<>1 or d.sections<>1 then
   v_skipped_departments:=v_skipped_departments||jsonb_build_array(jsonb_build_object('department',d.name,
    'reason',case when d.chiefs<>1 then 'Hay '||d.chiefs||' jefes activos; no existe una relación única'
     else 'Hay '||d.sections||' secciones activas; no existe una sección única' end));
   continue;
  end if;
  select c.id,coalesce(cp.section_id,c.section_id) into v_chief_id,v_chief_section
  from public.profiles c join public.personnel_directory cp on cp.auth_user_id=c.id
  where c.department_id=d.id and c.role='jefe' and c.active and c.approval_status='approved'
   and cp.authorized_role='jefe' and cp.employment_status='active' and cp.link_status='linked'
  order by c.id limit 1;
  select sec.id into v_section_id from public.organizational_sections sec
   where sec.department_id=d.id and sec.active order by sec.name limit 1;
  if ((select section_id from public.profiles where id=v_chief_id) is not null
       and (select section_id from public.profiles where id=v_chief_id) is distinct from v_section_id)
     or ((select section_id from public.personnel_directory where auth_user_id=v_chief_id) is not null
       and (select section_id from public.personnel_directory where auth_user_id=v_chief_id) is distinct from v_section_id) then
   v_skipped_departments:=v_skipped_departments||jsonb_build_array(jsonb_build_object('department',d.name,'reason','El jefe ya tiene una sección diferente'));
   continue;
  end if;
  if (select section_id from public.personnel_directory where auth_user_id=v_chief_id) is null then
   update public.personnel_directory pd set section_id=v_section_id,revision=revision+1,updated_at=clock_timestamp()
    where pd.auth_user_id=v_chief_id and pd.section_id is null;
   insert into public.personnel_link_audit(personnel_id,auth_user_id,actor_id,action,details)
    select pd.id,v_chief_id,auth.uid(),'correct',jsonb_build_object('reason','Sección asignada automáticamente: única sección activa del departamento','new_section_id',v_section_id)
    from public.personnel_directory pd where pd.auth_user_id=v_chief_id;
   v_sectioned_chiefs:=v_sectioned_chiefs+1;
  end if;
  if (select section_id from public.profiles where id=v_chief_id) is null then
   update public.profiles pr set section_id=v_section_id where pr.id=v_chief_id;
  end if;
  for s in
   select p.id,pd.id as personnel_id,p.section_id as profile_section,pd.section_id as personnel_section
   from public.profiles p join public.personnel_directory pd on pd.auth_user_id=p.id
   where p.department_id=d.id and p.role='supervisor' and p.active and p.approval_status='approved'
    and pd.authorized_role='supervisor' and pd.employment_status='active' and pd.link_status='linked'
   order by p.id for update of p,pd
  loop
   if (s.profile_section is not null and s.profile_section is distinct from v_section_id)
      or (s.personnel_section is not null and s.personnel_section is distinct from v_section_id) then
    v_skipped_supervisors:=v_skipped_supervisors||jsonb_build_array(jsonb_build_object('department',d.name,'supervisor_id',s.id,'reason','La ficha ya tiene una sección diferente'));
    continue;
   end if;
   if s.personnel_section is null then
    update public.personnel_directory pd set section_id=v_section_id,revision=revision+1,updated_at=clock_timestamp() where pd.id=s.personnel_id;
    insert into public.personnel_link_audit(personnel_id,auth_user_id,actor_id,action,details)
     values(s.personnel_id,s.id,auth.uid(),'correct',jsonb_build_object('reason','Sección heredada de la única sección activa del departamento','new_section_id',v_section_id));
   end if;
   if s.profile_section is null then update public.profiles pr set section_id=v_section_id where pr.id=s.id;end if;
   if not exists(select 1 from public.team_assignments a where a.supervisor_id=s.id
      and daterange(a.valid_from,a.valid_until,'[)') && daterange(v_today,null,'[)')) then
    execute 'select public.admin_create_team_assignment($1,$2,$3,$4)'
     using s.id,v_chief_id,v_today,'Asignación automática segura: único jefe y única sección activa del departamento';
    v_assigned:=v_assigned+1;
   else
    v_skipped_supervisors:=v_skipped_supervisors||jsonb_build_array(jsonb_build_object('department',d.name,'supervisor_id',s.id,'reason','Ya existe una vigencia de equipo; se conserva el historial'));
   end if;
   if s.profile_section is null or s.personnel_section is null then v_sectioned_supervisors:=v_sectioned_supervisors+1;end if;
  end loop;
 end loop;
 return jsonb_build_object('assigned_count',v_assigned,'sectioned_chiefs',v_sectioned_chiefs,
  'sectioned_supervisors',v_sectioned_supervisors,'skipped_departments',v_skipped_departments,
  'skipped_supervisors',v_skipped_supervisors);
end $$;
revoke all on function public.admin_auto_assign_unambiguous_teams() from public,anon,authenticated;
grant execute on function public.admin_auto_assign_unambiguous_teams() to authenticated;

create or replace function public.organizational_sections_status()
returns integer language sql stable security definer set search_path='' as $$
 select case when tareo360_user_admin.personnel_is_admin() then 1 else 0 end
$$;
revoke all on function public.organizational_sections_status() from public,anon;
grant execute on function public.organizational_sections_status() to authenticated;

-- The assistant sees its department but can only observe/return records with a reason.
do $assistant_policies$
begin
 if exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_department_guard') then
  execute $p$alter policy records_department_guard on public.work_records using (
   (select tareo_private.is_admin()) or exists(select 1 from public.profiles actor
    where actor.id=auth.uid() and actor.active and actor.approval_status='approved'
     and actor.role in ('jefe','supervisor','asistente_operativo') and actor.department_id=work_records.department_id)
  ) with check (
   (select tareo_private.is_admin()) or exists(select 1 from public.profiles actor
    where actor.id=auth.uid() and actor.active and actor.approval_status='approved'
     and actor.role in ('jefe','supervisor','asistente_operativo') and actor.department_id=work_records.department_id)
  )$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_department_read') then
  execute $p$alter policy records_department_read on public.work_records using (
   tareo_private.is_active() and ((select tareo_private.is_admin()) or exists(select 1 from public.profiles actor
    where actor.id=auth.uid() and actor.active and actor.approval_status='approved'
     and actor.role in ('jefe','supervisor','asistente_operativo') and actor.department_id=work_records.department_id))
  )$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_update_role_guard') then
  execute $p$alter policy records_update_role_guard on public.work_records using (
   (select tareo_private.is_admin()) or owner_id=auth.uid() or tareo_private.is_manager_of(department_id)
   or exists(select 1 from public.profiles actor where actor.id=auth.uid() and actor.role='asistente_operativo'
    and actor.active and actor.approval_status='approved' and actor.department_id=work_records.department_id)
  ) with check (
   (select tareo_private.is_admin()) or owner_id=auth.uid() or tareo_private.is_manager_of(department_id)
   or exists(select 1 from public.profiles actor where actor.id=auth.uid() and actor.role='asistente_operativo'
    and actor.active and actor.approval_status='approved' and actor.department_id=work_records.department_id)
  )$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.profiles'::regclass and polname='profiles_read') then
  execute $p$alter policy profiles_read on public.profiles using (
   id=auth.uid() or (select tareo_private.is_admin()) or (active and (
    tareo_private.is_manager_of(department_id) or exists(select 1 from public.profiles actor
     where actor.id=auth.uid() and actor.role='asistente_operativo' and actor.active
      and actor.approval_status='approved' and actor.department_id=profiles.department_id)))
  )$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.profiles'::regclass and polname='profiles_read_scope_guard') then
  execute $p$alter policy profiles_read_scope_guard on public.profiles using (
   id=auth.uid() or (select tareo_private.is_admin()) or (active and (
    tareo_private.is_manager_of(department_id) or exists(select 1 from public.profiles actor
     where actor.id=auth.uid() and actor.role='asistente_operativo' and actor.active
      and actor.approval_status='approved' and actor.department_id=profiles.department_id)))
  )$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_assigned_team_read') then
  execute $p$alter policy records_assigned_team_read on public.work_records using(
   tareo360_team.can_access_record(owner_id,department_id,work_date,false))$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_assigned_team_update') then
  execute $p$alter policy records_assigned_team_update on public.work_records using(
   tareo360_team.can_access_record(owner_id,department_id,work_date,true))
   with check(tareo360_team.can_access_record(owner_id,department_id,work_date,true))$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.profiles'::regclass and polname='profiles_assigned_team_read') then
  execute $p$alter policy profiles_assigned_team_read on public.profiles using(
   id=auth.uid() or (select tareo360_user_admin.personnel_is_admin()) or (active and
   tareo360_team.can_access_record(id,department_id,(current_timestamp at time zone 'America/Lima')::date,true)))$p$;
 end if;
end
$assistant_policies$;

drop policy if exists records_assistant_no_insert on public.work_records;
create policy records_assistant_no_insert on public.work_records as restrictive for insert to authenticated
 with check(not exists(select 1 from public.profiles actor where actor.id=auth.uid()
  and actor.role='asistente_operativo' and actor.active and actor.approval_status='approved'));
drop policy if exists records_assistant_no_delete on public.work_records;
create policy records_assistant_no_delete on public.work_records as restrictive for delete to authenticated
 using(not exists(select 1 from public.profiles actor where actor.id=auth.uid()
  and actor.role='asistente_operativo' and actor.active and actor.approval_status='approved'));

notify pgrst,'reload schema';

commit;
department_id',btrim(coalesce(p_personnel_data->>'department_id','')),
  'section_id',nullif(btrim(coalesce(p_personnel_data->>'section_id','')),''),
  'authorized_email',$new$);
 if patched=definition then raise exception 'No se pudo incorporar section_id a la aprobación atómica';end if;
 definition:=patched;
 patched:=replace(definition,
  $old$  raise exception 'Completa código, nombres, apellidos, cargo y estado laboral activo' using errcode='22023';
 end if;$old$,
  $new$  raise exception 'Completa código, nombres, apellidos, cargo y estado laboral activo' using errcode='22023';
 end if;
 if normalized->>'section_id' is null or not exists(
  select 1 from public.organizational_sections s
  where s.id::text=normalized->>'section_id' and s.department_id::text=normalized->>'department_id' and s.active
 ) then raise exception 'Selecciona una sección activa del departamento' using errcode='22023';end if;$new$);
 if patched=definition then raise exception 'No se pudo exigir una sección válida al aprobar';end if;
 definition:=patched;
 patched:=replace(definition,
  $old$declaration.requested_department_id::text is distinct from normalized->>'department_id' or
    (declaration.claimed_code is not null and declaration.claimed_code is distinct from normalized->>'personnel_code')$old$,
  $new$declaration.requested_department_id::text is distinct from normalized->>'department_id' or
    declaration.requested_section_id::text is distinct from normalized->>'section_id' or
    (declaration.claimed_code is not null and declaration.claimed_code is distinct from normalized->>'personnel_code')$new$);
 if patched=definition then raise exception 'No se pudo auditar diferencias de sección';end if;
 definition:=patched;
 patched:=replace(definition,
  $old
 on public.personnel_directory(department_id,section_id) where employment_status='active' and link_status='linked';
create index profiles_department_section_role_idx
 on public.profiles(department_id,section_id,role) where active and approval_status='approved';

-- Team assignments remain the platform's source of supervisor-to-chief distribution.
-- The supervisor inherits the verified chief section; section history is immutable.
alter table public.team_assignments add column section_id uuid;
alter table public.team_assignments add constraint team_assignments_section_department_fk
 foreign key(section_id,department_id) references public.organizational_sections(id,department_id);
create index team_assignments_section_period_idx
 on public.team_assignments(chief_id,section_id,valid_from,valid_until);

create or replace function tareo360_team.sync_assignment_section()
returns trigger language plpgsql security definer set search_path='' as $$
declare chief_section uuid; personnel_id uuid; personnel_section uuid; profile_section uuid;
begin
 if tg_op='UPDATE' then
  if new.section_id is distinct from old.section_id then
   raise exception 'La sección histórica de una asignación no se puede modificar' using errcode='55000';
  end if;
  return new;
 end if;
 select c.section_id into chief_section
 from public.profiles c join public.organizational_sections s
  on s.id=c.section_id and s.department_id=c.department_id and s.active
 where c.id=new.chief_id and c.role='jefe' and c.active and c.approval_status='approved'
  and c.department_id=new.department_id for update of c;
 if chief_section is null then
  raise exception 'El jefe debe tener una sección activa antes de asignar supervisores' using errcode='23514';
 end if;
 select pd.id,pd.section_id,pr.section_id into personnel_id,personnel_section,profile_section
 from public.personnel_directory pd join public.profiles pr on pr.id=pd.auth_user_id
 where pr.id=new.supervisor_id and pd.authorized_role='supervisor' and pd.department_id=new.department_id
  and pr.role='supervisor' and pr.department_id=new.department_id and pd.employment_status='active'
  and pd.link_status='linked' and pr.active and pr.approval_status='approved'
 for update of pd,pr;
 if personnel_id is null then raise exception 'El supervisor debe tener una ficha activa y vinculada' using errcode='23514';end if;
 if (personnel_section is not null and personnel_section<>chief_section)
    or (profile_section is not null and profile_section<>chief_section) then
  raise exception 'El supervisor y el jefe deben pertenecer a la misma sección' using errcode='23514';
 end if;
 if personnel_section is distinct from chief_section then
  update public.personnel_directory set section_id=chief_section,revision=revision+1,updated_at=clock_timestamp()
   where id=personnel_id;
  insert into public.personnel_link_audit(personnel_id,auth_user_id,actor_id,action,details)
   values(personnel_id,new.supervisor_id,auth.uid(),'correct',
    jsonb_build_object('reason','Sección heredada automáticamente al asignar el equipo',
     'previous_section_id',personnel_section,'new_section_id',chief_section,'team_assignment_id',new.id));
 end if;
 if profile_section is distinct from chief_section then
  update public.profiles set section_id=chief_section where id=new.supervisor_id;
 end if;
 new.section_id:=chief_section;
 return new;
end $$;
revoke all on function tareo360_team.sync_assignment_section() from public,anon,authenticated;
create trigger team_assignment_section_sync before insert or update on public.team_assignments
 for each row execute function tareo360_team.sync_assignment_section();

create or replace function tareo360_team.can_access_record(p_owner uuid,p_department uuid,p_work_date date,p_write boolean default false)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare actor public.profiles;
begin
 select * into actor from public.profiles p where p.id=auth.uid() and p.active and p.approval_status='approved';
 if actor.id is null then return false;end if;
 if actor.role='admin' then return true;end if;
 if actor.department_id is distinct from p_department then return false;end if;
 if actor.role='supervisor' then return actor.id=p_owner;end if;
 if actor.role='asistente_operativo' then return true;end if;
 if actor.role<>'jefe' or p_work_date is null then return false;end if;
 return exists(
  select 1 from public.team_assignments a join public.profiles target on target.id=a.supervisor_id
  where a.chief_id=actor.id and a.supervisor_id=p_owner and a.department_id=p_department
   and target.role='supervisor' and target.active and target.approval_status='approved'
   and target.department_id=p_department
   and (actor.section_id is null or (target.section_id=actor.section_id and (a.section_id is null or a.section_id=actor.section_id)))
   and daterange(a.valid_from,a.valid_until,'[)') @> (current_timestamp at time zone 'America/Lima')::date
   and daterange(a.valid_from,a.valid_until,'[)') @> p_work_date
 );
end $$;
revoke all on function tareo360_team.can_access_record(uuid,uuid,date,boolean) from public,anon,authenticated;
grant execute on function tareo360_team.can_access_record(uuid,uuid,date,boolean) to authenticated;

-- Automatically distribute only departments with exactly one active jefe and one active section.
-- Ambiguous departments and conflicting existing sections are reported, never guessed.
create or replace function public.admin_auto_assign_unambiguous_teams()
returns jsonb language plpgsql security definer set search_path='' as $$
declare d record; v_chief_id uuid; v_chief_section uuid; v_section_id uuid; s record;
 v_today date:=(clock_timestamp() at time zone 'America/Lima')::date;
 v_assigned integer:=0; v_sectioned_chiefs integer:=0; v_sectioned_supervisors integer:=0;
 v_skipped_departments jsonb:='[]'::jsonb; v_skipped_supervisors jsonb:='[]'::jsonb;
begin
 if not tareo360_user_admin.personnel_is_admin() then raise exception 'Administrador activo requerido' using errcode='42501';end if;
 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 for d in
  select dep.id,dep.name,
   (select count(*) from public.profiles c join public.personnel_directory cp on cp.auth_user_id=c.id
    where c.department_id=dep.id and c.role='jefe' and c.active and c.approval_status='approved'
     and cp.authorized_role='jefe' and cp.employment_status='active' and cp.link_status='linked') chiefs,
   (select count(*) from public.organizational_sections sec where sec.department_id=dep.id and sec.active) sections
  from public.departments dep
  where exists(select 1 from public.profiles p join public.personnel_directory pd on pd.auth_user_id=p.id
   where p.department_id=dep.id and p.role='supervisor' and p.active and p.approval_status='approved'
    and pd.authorized_role='supervisor' and pd.employment_status='active' and pd.link_status='linked')
  order by dep.name
 loop
  if d.chiefs<>1 or d.sections<>1 then
   v_skipped_departments:=v_skipped_departments||jsonb_build_array(jsonb_build_object('department',d.name,
    'reason',case when d.chiefs<>1 then 'Hay '||d.chiefs||' jefes activos; no existe una relación única'
     else 'Hay '||d.sections||' secciones activas; no existe una sección única' end));
   continue;
  end if;
  select c.id,coalesce(cp.section_id,c.section_id) into v_chief_id,v_chief_section
  from public.profiles c join public.personnel_directory cp on cp.auth_user_id=c.id
  where c.department_id=d.id and c.role='jefe' and c.active and c.approval_status='approved'
   and cp.authorized_role='jefe' and cp.employment_status='active' and cp.link_status='linked'
  order by c.id limit 1;
  select sec.id into v_section_id from public.organizational_sections sec
   where sec.department_id=d.id and sec.active order by sec.name limit 1;
  if ((select section_id from public.profiles where id=v_chief_id) is not null
       and (select section_id from public.profiles where id=v_chief_id) is distinct from v_section_id)
     or ((select section_id from public.personnel_directory where auth_user_id=v_chief_id) is not null
       and (select section_id from public.personnel_directory where auth_user_id=v_chief_id) is distinct from v_section_id) then
   v_skipped_departments:=v_skipped_departments||jsonb_build_array(jsonb_build_object('department',d.name,'reason','El jefe ya tiene una sección diferente'));
   continue;
  end if;
  if (select section_id from public.personnel_directory where auth_user_id=v_chief_id) is null then
   update public.personnel_directory pd set section_id=v_section_id,revision=revision+1,updated_at=clock_timestamp()
    where pd.auth_user_id=v_chief_id and pd.section_id is null;
   insert into public.personnel_link_audit(personnel_id,auth_user_id,actor_id,action,details)
    select pd.id,v_chief_id,auth.uid(),'correct',jsonb_build_object('reason','Sección asignada automáticamente: única sección activa del departamento','new_section_id',v_section_id)
    from public.personnel_directory pd where pd.auth_user_id=v_chief_id;
   v_sectioned_chiefs:=v_sectioned_chiefs+1;
  end if;
  if (select section_id from public.profiles where id=v_chief_id) is null then
   update public.profiles pr set section_id=v_section_id where pr.id=v_chief_id;
  end if;
  for s in
   select p.id,pd.id as personnel_id,p.section_id as profile_section,pd.section_id as personnel_section
   from public.profiles p join public.personnel_directory pd on pd.auth_user_id=p.id
   where p.department_id=d.id and p.role='supervisor' and p.active and p.approval_status='approved'
    and pd.authorized_role='supervisor' and pd.employment_status='active' and pd.link_status='linked'
   order by p.id for update of p,pd
  loop
   if (s.profile_section is not null and s.profile_section is distinct from v_section_id)
      or (s.personnel_section is not null and s.personnel_section is distinct from v_section_id) then
    v_skipped_supervisors:=v_skipped_supervisors||jsonb_build_array(jsonb_build_object('department',d.name,'supervisor_id',s.id,'reason','La ficha ya tiene una sección diferente'));
    continue;
   end if;
   if s.personnel_section is null then
    update public.personnel_directory pd set section_id=v_section_id,revision=revision+1,updated_at=clock_timestamp() where pd.id=s.personnel_id;
    insert into public.personnel_link_audit(personnel_id,auth_user_id,actor_id,action,details)
     values(s.personnel_id,s.id,auth.uid(),'correct',jsonb_build_object('reason','Sección heredada de la única sección activa del departamento','new_section_id',v_section_id));
   end if;
   if s.profile_section is null then update public.profiles pr set section_id=v_section_id where pr.id=s.id;end if;
   if not exists(select 1 from public.team_assignments a where a.supervisor_id=s.id
      and daterange(a.valid_from,a.valid_until,'[)') && daterange(v_today,null,'[)')) then
    execute 'select public.admin_create_team_assignment($1,$2,$3,$4)'
     using s.id,v_chief_id,v_today,'Asignación automática segura: único jefe y única sección activa del departamento';
    v_assigned:=v_assigned+1;
   else
    v_skipped_supervisors:=v_skipped_supervisors||jsonb_build_array(jsonb_build_object('department',d.name,'supervisor_id',s.id,'reason','Ya existe una vigencia de equipo; se conserva el historial'));
   end if;
   if s.profile_section is null or s.personnel_section is null then v_sectioned_supervisors:=v_sectioned_supervisors+1;end if;
  end loop;
 end loop;
 return jsonb_build_object('assigned_count',v_assigned,'sectioned_chiefs',v_sectioned_chiefs,
  'sectioned_supervisors',v_sectioned_supervisors,'skipped_departments',v_skipped_departments,
  'skipped_supervisors',v_skipped_supervisors);
end $$;
revoke all on function public.admin_auto_assign_unambiguous_teams() from public,anon,authenticated;
grant execute on function public.admin_auto_assign_unambiguous_teams() to authenticated;

create or replace function public.organizational_sections_status()
returns integer language sql stable security definer set search_path='' as $$
 select case when tareo360_user_admin.personnel_is_admin() then 1 else 0 end
$$;
revoke all on function public.organizational_sections_status() from public,anon;
grant execute on function public.organizational_sections_status() to authenticated;

-- The assistant sees its department but can only observe/return records with a reason.
do $assistant_policies$
begin
 if exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_department_guard') then
  execute $p$alter policy records_department_guard on public.work_records using (
   (select tareo_private.is_admin()) or exists(select 1 from public.profiles actor
    where actor.id=auth.uid() and actor.active and actor.approval_status='approved'
     and actor.role in ('jefe','supervisor','asistente_operativo') and actor.department_id=work_records.department_id)
  ) with check (
   (select tareo_private.is_admin()) or exists(select 1 from public.profiles actor
    where actor.id=auth.uid() and actor.active and actor.approval_status='approved'
     and actor.role in ('jefe','supervisor','asistente_operativo') and actor.department_id=work_records.department_id)
  )$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_department_read') then
  execute $p$alter policy records_department_read on public.work_records using (
   tareo_private.is_active() and ((select tareo_private.is_admin()) or exists(select 1 from public.profiles actor
    where actor.id=auth.uid() and actor.active and actor.approval_status='approved'
     and actor.role in ('jefe','supervisor','asistente_operativo') and actor.department_id=work_records.department_id))
  )$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_update_role_guard') then
  execute $p$alter policy records_update_role_guard on public.work_records using (
   (select tareo_private.is_admin()) or owner_id=auth.uid() or tareo_private.is_manager_of(department_id)
   or exists(select 1 from public.profiles actor where actor.id=auth.uid() and actor.role='asistente_operativo'
    and actor.active and actor.approval_status='approved' and actor.department_id=work_records.department_id)
  ) with check (
   (select tareo_private.is_admin()) or owner_id=auth.uid() or tareo_private.is_manager_of(department_id)
   or exists(select 1 from public.profiles actor where actor.id=auth.uid() and actor.role='asistente_operativo'
    and actor.active and actor.approval_status='approved' and actor.department_id=work_records.department_id)
  )$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.profiles'::regclass and polname='profiles_read') then
  execute $p$alter policy profiles_read on public.profiles using (
   id=auth.uid() or (select tareo_private.is_admin()) or (active and (
    tareo_private.is_manager_of(department_id) or exists(select 1 from public.profiles actor
     where actor.id=auth.uid() and actor.role='asistente_operativo' and actor.active
      and actor.approval_status='approved' and actor.department_id=profiles.department_id)))
  )$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.profiles'::regclass and polname='profiles_read_scope_guard') then
  execute $p$alter policy profiles_read_scope_guard on public.profiles using (
   id=auth.uid() or (select tareo_private.is_admin()) or (active and (
    tareo_private.is_manager_of(department_id) or exists(select 1 from public.profiles actor
     where actor.id=auth.uid() and actor.role='asistente_operativo' and actor.active
      and actor.approval_status='approved' and actor.department_id=profiles.department_id)))
  )$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_assigned_team_read') then
  execute $p$alter policy records_assigned_team_read on public.work_records using(
   tareo360_team.can_access_record(owner_id,department_id,work_date,false))$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_assigned_team_update') then
  execute $p$alter policy records_assigned_team_update on public.work_records using(
   tareo360_team.can_access_record(owner_id,department_id,work_date,true))
   with check(tareo360_team.can_access_record(owner_id,department_id,work_date,true))$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.profiles'::regclass and polname='profiles_assigned_team_read') then
  execute $p$alter policy profiles_assigned_team_read on public.profiles using(
   id=auth.uid() or (select tareo360_user_admin.personnel_is_admin()) or (active and
   tareo360_team.can_access_record(id,department_id,(current_timestamp at time zone 'America/Lima')::date,true)))$p$;
 end if;
end
$assistant_policies$;

drop policy if exists records_assistant_no_insert on public.work_records;
create policy records_assistant_no_insert on public.work_records as restrictive for insert to authenticated
 with check(not exists(select 1 from public.profiles actor where actor.id=auth.uid()
  and actor.role='asistente_operativo' and actor.active and actor.approval_status='approved'));
drop policy if exists records_assistant_no_delete on public.work_records;
create policy records_assistant_no_delete on public.work_records as restrictive for delete to authenticated
 using(not exists(select 1 from public.profiles actor where actor.id=auth.uid()
  and actor.role='asistente_operativo' and actor.active and actor.approval_status='approved'));

notify pgrst,'reload schema';

commit;
department_id',person.department_id::text,'authorized_email',person.authorized_email,$old$,
  $new
 on public.personnel_directory(department_id,section_id) where employment_status='active' and link_status='linked';
create index profiles_department_section_role_idx
 on public.profiles(department_id,section_id,role) where active and approval_status='approved';

-- Team assignments remain the platform's source of supervisor-to-chief distribution.
-- The supervisor inherits the verified chief section; section history is immutable.
alter table public.team_assignments add column section_id uuid;
alter table public.team_assignments add constraint team_assignments_section_department_fk
 foreign key(section_id,department_id) references public.organizational_sections(id,department_id);
create index team_assignments_section_period_idx
 on public.team_assignments(chief_id,section_id,valid_from,valid_until);

create or replace function tareo360_team.sync_assignment_section()
returns trigger language plpgsql security definer set search_path='' as $$
declare chief_section uuid; personnel_id uuid; personnel_section uuid; profile_section uuid;
begin
 if tg_op='UPDATE' then
  if new.section_id is distinct from old.section_id then
   raise exception 'La sección histórica de una asignación no se puede modificar' using errcode='55000';
  end if;
  return new;
 end if;
 select c.section_id into chief_section
 from public.profiles c join public.organizational_sections s
  on s.id=c.section_id and s.department_id=c.department_id and s.active
 where c.id=new.chief_id and c.role='jefe' and c.active and c.approval_status='approved'
  and c.department_id=new.department_id for update of c;
 if chief_section is null then
  raise exception 'El jefe debe tener una sección activa antes de asignar supervisores' using errcode='23514';
 end if;
 select pd.id,pd.section_id,pr.section_id into personnel_id,personnel_section,profile_section
 from public.personnel_directory pd join public.profiles pr on pr.id=pd.auth_user_id
 where pr.id=new.supervisor_id and pd.authorized_role='supervisor' and pd.department_id=new.department_id
  and pr.role='supervisor' and pr.department_id=new.department_id and pd.employment_status='active'
  and pd.link_status='linked' and pr.active and pr.approval_status='approved'
 for update of pd,pr;
 if personnel_id is null then raise exception 'El supervisor debe tener una ficha activa y vinculada' using errcode='23514';end if;
 if (personnel_section is not null and personnel_section<>chief_section)
    or (profile_section is not null and profile_section<>chief_section) then
  raise exception 'El supervisor y el jefe deben pertenecer a la misma sección' using errcode='23514';
 end if;
 if personnel_section is distinct from chief_section then
  update public.personnel_directory set section_id=chief_section,revision=revision+1,updated_at=clock_timestamp()
   where id=personnel_id;
  insert into public.personnel_link_audit(personnel_id,auth_user_id,actor_id,action,details)
   values(personnel_id,new.supervisor_id,auth.uid(),'correct',
    jsonb_build_object('reason','Sección heredada automáticamente al asignar el equipo',
     'previous_section_id',personnel_section,'new_section_id',chief_section,'team_assignment_id',new.id));
 end if;
 if profile_section is distinct from chief_section then
  update public.profiles set section_id=chief_section where id=new.supervisor_id;
 end if;
 new.section_id:=chief_section;
 return new;
end $$;
revoke all on function tareo360_team.sync_assignment_section() from public,anon,authenticated;
create trigger team_assignment_section_sync before insert or update on public.team_assignments
 for each row execute function tareo360_team.sync_assignment_section();

create or replace function tareo360_team.can_access_record(p_owner uuid,p_department uuid,p_work_date date,p_write boolean default false)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare actor public.profiles;
begin
 select * into actor from public.profiles p where p.id=auth.uid() and p.active and p.approval_status='approved';
 if actor.id is null then return false;end if;
 if actor.role='admin' then return true;end if;
 if actor.department_id is distinct from p_department then return false;end if;
 if actor.role='supervisor' then return actor.id=p_owner;end if;
 if actor.role='asistente_operativo' then return true;end if;
 if actor.role<>'jefe' or p_work_date is null then return false;end if;
 return exists(
  select 1 from public.team_assignments a join public.profiles target on target.id=a.supervisor_id
  where a.chief_id=actor.id and a.supervisor_id=p_owner and a.department_id=p_department
   and target.role='supervisor' and target.active and target.approval_status='approved'
   and target.department_id=p_department
   and (actor.section_id is null or (target.section_id=actor.section_id and (a.section_id is null or a.section_id=actor.section_id)))
   and daterange(a.valid_from,a.valid_until,'[)') @> (current_timestamp at time zone 'America/Lima')::date
   and daterange(a.valid_from,a.valid_until,'[)') @> p_work_date
 );
end $$;
revoke all on function tareo360_team.can_access_record(uuid,uuid,date,boolean) from public,anon,authenticated;
grant execute on function tareo360_team.can_access_record(uuid,uuid,date,boolean) to authenticated;

-- Automatically distribute only departments with exactly one active jefe and one active section.
-- Ambiguous departments and conflicting existing sections are reported, never guessed.
create or replace function public.admin_auto_assign_unambiguous_teams()
returns jsonb language plpgsql security definer set search_path='' as $$
declare d record; v_chief_id uuid; v_chief_section uuid; v_section_id uuid; s record;
 v_today date:=(clock_timestamp() at time zone 'America/Lima')::date;
 v_assigned integer:=0; v_sectioned_chiefs integer:=0; v_sectioned_supervisors integer:=0;
 v_skipped_departments jsonb:='[]'::jsonb; v_skipped_supervisors jsonb:='[]'::jsonb;
begin
 if not tareo360_user_admin.personnel_is_admin() then raise exception 'Administrador activo requerido' using errcode='42501';end if;
 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 for d in
  select dep.id,dep.name,
   (select count(*) from public.profiles c join public.personnel_directory cp on cp.auth_user_id=c.id
    where c.department_id=dep.id and c.role='jefe' and c.active and c.approval_status='approved'
     and cp.authorized_role='jefe' and cp.employment_status='active' and cp.link_status='linked') chiefs,
   (select count(*) from public.organizational_sections sec where sec.department_id=dep.id and sec.active) sections
  from public.departments dep
  where exists(select 1 from public.profiles p join public.personnel_directory pd on pd.auth_user_id=p.id
   where p.department_id=dep.id and p.role='supervisor' and p.active and p.approval_status='approved'
    and pd.authorized_role='supervisor' and pd.employment_status='active' and pd.link_status='linked')
  order by dep.name
 loop
  if d.chiefs<>1 or d.sections<>1 then
   v_skipped_departments:=v_skipped_departments||jsonb_build_array(jsonb_build_object('department',d.name,
    'reason',case when d.chiefs<>1 then 'Hay '||d.chiefs||' jefes activos; no existe una relación única'
     else 'Hay '||d.sections||' secciones activas; no existe una sección única' end));
   continue;
  end if;
  select c.id,coalesce(cp.section_id,c.section_id) into v_chief_id,v_chief_section
  from public.profiles c join public.personnel_directory cp on cp.auth_user_id=c.id
  where c.department_id=d.id and c.role='jefe' and c.active and c.approval_status='approved'
   and cp.authorized_role='jefe' and cp.employment_status='active' and cp.link_status='linked'
  order by c.id limit 1;
  select sec.id into v_section_id from public.organizational_sections sec
   where sec.department_id=d.id and sec.active order by sec.name limit 1;
  if ((select section_id from public.profiles where id=v_chief_id) is not null
       and (select section_id from public.profiles where id=v_chief_id) is distinct from v_section_id)
     or ((select section_id from public.personnel_directory where auth_user_id=v_chief_id) is not null
       and (select section_id from public.personnel_directory where auth_user_id=v_chief_id) is distinct from v_section_id) then
   v_skipped_departments:=v_skipped_departments||jsonb_build_array(jsonb_build_object('department',d.name,'reason','El jefe ya tiene una sección diferente'));
   continue;
  end if;
  if (select section_id from public.personnel_directory where auth_user_id=v_chief_id) is null then
   update public.personnel_directory pd set section_id=v_section_id,revision=revision+1,updated_at=clock_timestamp()
    where pd.auth_user_id=v_chief_id and pd.section_id is null;
   insert into public.personnel_link_audit(personnel_id,auth_user_id,actor_id,action,details)
    select pd.id,v_chief_id,auth.uid(),'correct',jsonb_build_object('reason','Sección asignada automáticamente: única sección activa del departamento','new_section_id',v_section_id)
    from public.personnel_directory pd where pd.auth_user_id=v_chief_id;
   v_sectioned_chiefs:=v_sectioned_chiefs+1;
  end if;
  if (select section_id from public.profiles where id=v_chief_id) is null then
   update public.profiles pr set section_id=v_section_id where pr.id=v_chief_id;
  end if;
  for s in
   select p.id,pd.id as personnel_id,p.section_id as profile_section,pd.section_id as personnel_section
   from public.profiles p join public.personnel_directory pd on pd.auth_user_id=p.id
   where p.department_id=d.id and p.role='supervisor' and p.active and p.approval_status='approved'
    and pd.authorized_role='supervisor' and pd.employment_status='active' and pd.link_status='linked'
   order by p.id for update of p,pd
  loop
   if (s.profile_section is not null and s.profile_section is distinct from v_section_id)
      or (s.personnel_section is not null and s.personnel_section is distinct from v_section_id) then
    v_skipped_supervisors:=v_skipped_supervisors||jsonb_build_array(jsonb_build_object('department',d.name,'supervisor_id',s.id,'reason','La ficha ya tiene una sección diferente'));
    continue;
   end if;
   if s.personnel_section is null then
    update public.personnel_directory pd set section_id=v_section_id,revision=revision+1,updated_at=clock_timestamp() where pd.id=s.personnel_id;
    insert into public.personnel_link_audit(personnel_id,auth_user_id,actor_id,action,details)
     values(s.personnel_id,s.id,auth.uid(),'correct',jsonb_build_object('reason','Sección heredada de la única sección activa del departamento','new_section_id',v_section_id));
   end if;
   if s.profile_section is null then update public.profiles pr set section_id=v_section_id where pr.id=s.id;end if;
   if not exists(select 1 from public.team_assignments a where a.supervisor_id=s.id
      and daterange(a.valid_from,a.valid_until,'[)') && daterange(v_today,null,'[)')) then
    execute 'select public.admin_create_team_assignment($1,$2,$3,$4)'
     using s.id,v_chief_id,v_today,'Asignación automática segura: único jefe y única sección activa del departamento';
    v_assigned:=v_assigned+1;
   else
    v_skipped_supervisors:=v_skipped_supervisors||jsonb_build_array(jsonb_build_object('department',d.name,'supervisor_id',s.id,'reason','Ya existe una vigencia de equipo; se conserva el historial'));
   end if;
   if s.profile_section is null or s.personnel_section is null then v_sectioned_supervisors:=v_sectioned_supervisors+1;end if;
  end loop;
 end loop;
 return jsonb_build_object('assigned_count',v_assigned,'sectioned_chiefs',v_sectioned_chiefs,
  'sectioned_supervisors',v_sectioned_supervisors,'skipped_departments',v_skipped_departments,
  'skipped_supervisors',v_skipped_supervisors);
end $$;
revoke all on function public.admin_auto_assign_unambiguous_teams() from public,anon,authenticated;
grant execute on function public.admin_auto_assign_unambiguous_teams() to authenticated;

create or replace function public.organizational_sections_status()
returns integer language sql stable security definer set search_path='' as $$
 select case when tareo360_user_admin.personnel_is_admin() then 1 else 0 end
$$;
revoke all on function public.organizational_sections_status() from public,anon;
grant execute on function public.organizational_sections_status() to authenticated;

-- The assistant sees its department but can only observe/return records with a reason.
do $assistant_policies$
begin
 if exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_department_guard') then
  execute $p$alter policy records_department_guard on public.work_records using (
   (select tareo_private.is_admin()) or exists(select 1 from public.profiles actor
    where actor.id=auth.uid() and actor.active and actor.approval_status='approved'
     and actor.role in ('jefe','supervisor','asistente_operativo') and actor.department_id=work_records.department_id)
  ) with check (
   (select tareo_private.is_admin()) or exists(select 1 from public.profiles actor
    where actor.id=auth.uid() and actor.active and actor.approval_status='approved'
     and actor.role in ('jefe','supervisor','asistente_operativo') and actor.department_id=work_records.department_id)
  )$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_department_read') then
  execute $p$alter policy records_department_read on public.work_records using (
   tareo_private.is_active() and ((select tareo_private.is_admin()) or exists(select 1 from public.profiles actor
    where actor.id=auth.uid() and actor.active and actor.approval_status='approved'
     and actor.role in ('jefe','supervisor','asistente_operativo') and actor.department_id=work_records.department_id))
  )$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_update_role_guard') then
  execute $p$alter policy records_update_role_guard on public.work_records using (
   (select tareo_private.is_admin()) or owner_id=auth.uid() or tareo_private.is_manager_of(department_id)
   or exists(select 1 from public.profiles actor where actor.id=auth.uid() and actor.role='asistente_operativo'
    and actor.active and actor.approval_status='approved' and actor.department_id=work_records.department_id)
  ) with check (
   (select tareo_private.is_admin()) or owner_id=auth.uid() or tareo_private.is_manager_of(department_id)
   or exists(select 1 from public.profiles actor where actor.id=auth.uid() and actor.role='asistente_operativo'
    and actor.active and actor.approval_status='approved' and actor.department_id=work_records.department_id)
  )$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.profiles'::regclass and polname='profiles_read') then
  execute $p$alter policy profiles_read on public.profiles using (
   id=auth.uid() or (select tareo_private.is_admin()) or (active and (
    tareo_private.is_manager_of(department_id) or exists(select 1 from public.profiles actor
     where actor.id=auth.uid() and actor.role='asistente_operativo' and actor.active
      and actor.approval_status='approved' and actor.department_id=profiles.department_id)))
  )$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.profiles'::regclass and polname='profiles_read_scope_guard') then
  execute $p$alter policy profiles_read_scope_guard on public.profiles using (
   id=auth.uid() or (select tareo_private.is_admin()) or (active and (
    tareo_private.is_manager_of(department_id) or exists(select 1 from public.profiles actor
     where actor.id=auth.uid() and actor.role='asistente_operativo' and actor.active
      and actor.approval_status='approved' and actor.department_id=profiles.department_id)))
  )$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_assigned_team_read') then
  execute $p$alter policy records_assigned_team_read on public.work_records using(
   tareo360_team.can_access_record(owner_id,department_id,work_date,false))$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_assigned_team_update') then
  execute $p$alter policy records_assigned_team_update on public.work_records using(
   tareo360_team.can_access_record(owner_id,department_id,work_date,true))
   with check(tareo360_team.can_access_record(owner_id,department_id,work_date,true))$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.profiles'::regclass and polname='profiles_assigned_team_read') then
  execute $p$alter policy profiles_assigned_team_read on public.profiles using(
   id=auth.uid() or (select tareo360_user_admin.personnel_is_admin()) or (active and
   tareo360_team.can_access_record(id,department_id,(current_timestamp at time zone 'America/Lima')::date,true)))$p$;
 end if;
end
$assistant_policies$;

drop policy if exists records_assistant_no_insert on public.work_records;
create policy records_assistant_no_insert on public.work_records as restrictive for insert to authenticated
 with check(not exists(select 1 from public.profiles actor where actor.id=auth.uid()
  and actor.role='asistente_operativo' and actor.active and actor.approval_status='approved'));
drop policy if exists records_assistant_no_delete on public.work_records;
create policy records_assistant_no_delete on public.work_records as restrictive for delete to authenticated
 using(not exists(select 1 from public.profiles actor where actor.id=auth.uid()
  and actor.role='asistente_operativo' and actor.active and actor.approval_status='approved'));

notify pgrst,'reload schema';

commit;
department_id',person.department_id::text,'section_id',person.section_id::text,'authorized_email',person.authorized_email,$new$);
 if patched=definition then raise exception 'No se pudo comparar section_id en la ficha existente';end if;
 execute patched;
end
$section_registration_support$;

create index personnel_directory_department_section_idx
 on public.personnel_directory(department_id,section_id) where employment_status='active' and link_status='linked';
create index profiles_department_section_role_idx
 on public.profiles(department_id,section_id,role) where active and approval_status='approved';

-- Team assignments remain the platform's source of supervisor-to-chief distribution.
-- The supervisor inherits the verified chief section; section history is immutable.
alter table public.team_assignments add column section_id uuid;
alter table public.team_assignments add constraint team_assignments_section_department_fk
 foreign key(section_id,department_id) references public.organizational_sections(id,department_id);
create index team_assignments_section_period_idx
 on public.team_assignments(chief_id,section_id,valid_from,valid_until);

create or replace function tareo360_team.sync_assignment_section()
returns trigger language plpgsql security definer set search_path='' as $$
declare chief_section uuid; personnel_id uuid; personnel_section uuid; profile_section uuid;
begin
 if tg_op='UPDATE' then
  if new.section_id is distinct from old.section_id then
   raise exception 'La sección histórica de una asignación no se puede modificar' using errcode='55000';
  end if;
  return new;
 end if;
 select c.section_id into chief_section
 from public.profiles c join public.organizational_sections s
  on s.id=c.section_id and s.department_id=c.department_id and s.active
 where c.id=new.chief_id and c.role='jefe' and c.active and c.approval_status='approved'
  and c.department_id=new.department_id for update of c;
 if chief_section is null then
  raise exception 'El jefe debe tener una sección activa antes de asignar supervisores' using errcode='23514';
 end if;
 select pd.id,pd.section_id,pr.section_id into personnel_id,personnel_section,profile_section
 from public.personnel_directory pd join public.profiles pr on pr.id=pd.auth_user_id
 where pr.id=new.supervisor_id and pd.authorized_role='supervisor' and pd.department_id=new.department_id
  and pr.role='supervisor' and pr.department_id=new.department_id and pd.employment_status='active'
  and pd.link_status='linked' and pr.active and pr.approval_status='approved'
 for update of pd,pr;
 if personnel_id is null then raise exception 'El supervisor debe tener una ficha activa y vinculada' using errcode='23514';end if;
 if (personnel_section is not null and personnel_section<>chief_section)
    or (profile_section is not null and profile_section<>chief_section) then
  raise exception 'El supervisor y el jefe deben pertenecer a la misma sección' using errcode='23514';
 end if;
 if personnel_section is distinct from chief_section then
  update public.personnel_directory set section_id=chief_section,revision=revision+1,updated_at=clock_timestamp()
   where id=personnel_id;
  insert into public.personnel_link_audit(personnel_id,auth_user_id,actor_id,action,details)
   values(personnel_id,new.supervisor_id,auth.uid(),'correct',
    jsonb_build_object('reason','Sección heredada automáticamente al asignar el equipo',
     'previous_section_id',personnel_section,'new_section_id',chief_section,'team_assignment_id',new.id));
 end if;
 if profile_section is distinct from chief_section then
  update public.profiles set section_id=chief_section where id=new.supervisor_id;
 end if;
 new.section_id:=chief_section;
 return new;
end $$;
revoke all on function tareo360_team.sync_assignment_section() from public,anon,authenticated;
create trigger team_assignment_section_sync before insert or update on public.team_assignments
 for each row execute function tareo360_team.sync_assignment_section();

create or replace function tareo360_team.can_access_record(p_owner uuid,p_department uuid,p_work_date date,p_write boolean default false)
returns boolean language plpgsql stable security definer set search_path='' as $$
declare actor public.profiles;
begin
 select * into actor from public.profiles p where p.id=auth.uid() and p.active and p.approval_status='approved';
 if actor.id is null then return false;end if;
 if actor.role='admin' then return true;end if;
 if actor.department_id is distinct from p_department then return false;end if;
 if actor.role='supervisor' then return actor.id=p_owner;end if;
 if actor.role='asistente_operativo' then return true;end if;
 if actor.role<>'jefe' or p_work_date is null then return false;end if;
 return exists(
  select 1 from public.team_assignments a join public.profiles target on target.id=a.supervisor_id
  where a.chief_id=actor.id and a.supervisor_id=p_owner and a.department_id=p_department
   and target.role='supervisor' and target.active and target.approval_status='approved'
   and target.department_id=p_department
   and (actor.section_id is null or (target.section_id=actor.section_id and (a.section_id is null or a.section_id=actor.section_id)))
   and daterange(a.valid_from,a.valid_until,'[)') @> (current_timestamp at time zone 'America/Lima')::date
   and daterange(a.valid_from,a.valid_until,'[)') @> p_work_date
 );
end $$;
revoke all on function tareo360_team.can_access_record(uuid,uuid,date,boolean) from public,anon,authenticated;
grant execute on function tareo360_team.can_access_record(uuid,uuid,date,boolean) to authenticated;

-- Automatically distribute only departments with exactly one active jefe and one active section.
-- Ambiguous departments and conflicting existing sections are reported, never guessed.
create or replace function public.admin_auto_assign_unambiguous_teams()
returns jsonb language plpgsql security definer set search_path='' as $$
declare d record; v_chief_id uuid; v_chief_section uuid; v_section_id uuid; s record;
 v_today date:=(clock_timestamp() at time zone 'America/Lima')::date;
 v_assigned integer:=0; v_sectioned_chiefs integer:=0; v_sectioned_supervisors integer:=0;
 v_skipped_departments jsonb:='[]'::jsonb; v_skipped_supervisors jsonb:='[]'::jsonb;
begin
 if not tareo360_user_admin.personnel_is_admin() then raise exception 'Administrador activo requerido' using errcode='42501';end if;
 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 for d in
  select dep.id,dep.name,
   (select count(*) from public.profiles c join public.personnel_directory cp on cp.auth_user_id=c.id
    where c.department_id=dep.id and c.role='jefe' and c.active and c.approval_status='approved'
     and cp.authorized_role='jefe' and cp.employment_status='active' and cp.link_status='linked') chiefs,
   (select count(*) from public.organizational_sections sec where sec.department_id=dep.id and sec.active) sections
  from public.departments dep
  where exists(select 1 from public.profiles p join public.personnel_directory pd on pd.auth_user_id=p.id
   where p.department_id=dep.id and p.role='supervisor' and p.active and p.approval_status='approved'
    and pd.authorized_role='supervisor' and pd.employment_status='active' and pd.link_status='linked')
  order by dep.name
 loop
  if d.chiefs<>1 or d.sections<>1 then
   v_skipped_departments:=v_skipped_departments||jsonb_build_array(jsonb_build_object('department',d.name,
    'reason',case when d.chiefs<>1 then 'Hay '||d.chiefs||' jefes activos; no existe una relación única'
     else 'Hay '||d.sections||' secciones activas; no existe una sección única' end));
   continue;
  end if;
  select c.id,coalesce(cp.section_id,c.section_id) into v_chief_id,v_chief_section
  from public.profiles c join public.personnel_directory cp on cp.auth_user_id=c.id
  where c.department_id=d.id and c.role='jefe' and c.active and c.approval_status='approved'
   and cp.authorized_role='jefe' and cp.employment_status='active' and cp.link_status='linked'
  order by c.id limit 1;
  select sec.id into v_section_id from public.organizational_sections sec
   where sec.department_id=d.id and sec.active order by sec.name limit 1;
  if ((select section_id from public.profiles where id=v_chief_id) is not null
       and (select section_id from public.profiles where id=v_chief_id) is distinct from v_section_id)
     or ((select section_id from public.personnel_directory where auth_user_id=v_chief_id) is not null
       and (select section_id from public.personnel_directory where auth_user_id=v_chief_id) is distinct from v_section_id) then
   v_skipped_departments:=v_skipped_departments||jsonb_build_array(jsonb_build_object('department',d.name,'reason','El jefe ya tiene una sección diferente'));
   continue;
  end if;
  if (select section_id from public.personnel_directory where auth_user_id=v_chief_id) is null then
   update public.personnel_directory pd set section_id=v_section_id,revision=revision+1,updated_at=clock_timestamp()
    where pd.auth_user_id=v_chief_id and pd.section_id is null;
   insert into public.personnel_link_audit(personnel_id,auth_user_id,actor_id,action,details)
    select pd.id,v_chief_id,auth.uid(),'correct',jsonb_build_object('reason','Sección asignada automáticamente: única sección activa del departamento','new_section_id',v_section_id)
    from public.personnel_directory pd where pd.auth_user_id=v_chief_id;
   v_sectioned_chiefs:=v_sectioned_chiefs+1;
  end if;
  if (select section_id from public.profiles where id=v_chief_id) is null then
   update public.profiles pr set section_id=v_section_id where pr.id=v_chief_id;
  end if;
  for s in
   select p.id,pd.id as personnel_id,p.section_id as profile_section,pd.section_id as personnel_section
   from public.profiles p join public.personnel_directory pd on pd.auth_user_id=p.id
   where p.department_id=d.id and p.role='supervisor' and p.active and p.approval_status='approved'
    and pd.authorized_role='supervisor' and pd.employment_status='active' and pd.link_status='linked'
   order by p.id for update of p,pd
  loop
   if (s.profile_section is not null and s.profile_section is distinct from v_section_id)
      or (s.personnel_section is not null and s.personnel_section is distinct from v_section_id) then
    v_skipped_supervisors:=v_skipped_supervisors||jsonb_build_array(jsonb_build_object('department',d.name,'supervisor_id',s.id,'reason','La ficha ya tiene una sección diferente'));
    continue;
   end if;
   if s.personnel_section is null then
    update public.personnel_directory pd set section_id=v_section_id,revision=revision+1,updated_at=clock_timestamp() where pd.id=s.personnel_id;
    insert into public.personnel_link_audit(personnel_id,auth_user_id,actor_id,action,details)
     values(s.personnel_id,s.id,auth.uid(),'correct',jsonb_build_object('reason','Sección heredada de la única sección activa del departamento','new_section_id',v_section_id));
   end if;
   if s.profile_section is null then update public.profiles pr set section_id=v_section_id where pr.id=s.id;end if;
   if not exists(select 1 from public.team_assignments a where a.supervisor_id=s.id
      and daterange(a.valid_from,a.valid_until,'[)') && daterange(v_today,null,'[)')) then
    execute 'select public.admin_create_team_assignment($1,$2,$3,$4)'
     using s.id,v_chief_id,v_today,'Asignación automática segura: único jefe y única sección activa del departamento';
    v_assigned:=v_assigned+1;
   else
    v_skipped_supervisors:=v_skipped_supervisors||jsonb_build_array(jsonb_build_object('department',d.name,'supervisor_id',s.id,'reason','Ya existe una vigencia de equipo; se conserva el historial'));
   end if;
   if s.profile_section is null or s.personnel_section is null then v_sectioned_supervisors:=v_sectioned_supervisors+1;end if;
  end loop;
 end loop;
 return jsonb_build_object('assigned_count',v_assigned,'sectioned_chiefs',v_sectioned_chiefs,
  'sectioned_supervisors',v_sectioned_supervisors,'skipped_departments',v_skipped_departments,
  'skipped_supervisors',v_skipped_supervisors);
end $$;
revoke all on function public.admin_auto_assign_unambiguous_teams() from public,anon,authenticated;
grant execute on function public.admin_auto_assign_unambiguous_teams() to authenticated;

create or replace function public.organizational_sections_status()
returns integer language sql stable security definer set search_path='' as $$
 select case when tareo360_user_admin.personnel_is_admin() then 1 else 0 end
$$;
revoke all on function public.organizational_sections_status() from public,anon;
grant execute on function public.organizational_sections_status() to authenticated;

-- The assistant sees its department but can only observe/return records with a reason.
do $assistant_policies$
begin
 if exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_department_guard') then
  execute $p$alter policy records_department_guard on public.work_records using (
   (select tareo_private.is_admin()) or exists(select 1 from public.profiles actor
    where actor.id=auth.uid() and actor.active and actor.approval_status='approved'
     and actor.role in ('jefe','supervisor','asistente_operativo') and actor.department_id=work_records.department_id)
  ) with check (
   (select tareo_private.is_admin()) or exists(select 1 from public.profiles actor
    where actor.id=auth.uid() and actor.active and actor.approval_status='approved'
     and actor.role in ('jefe','supervisor','asistente_operativo') and actor.department_id=work_records.department_id)
  )$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_department_read') then
  execute $p$alter policy records_department_read on public.work_records using (
   tareo_private.is_active() and ((select tareo_private.is_admin()) or exists(select 1 from public.profiles actor
    where actor.id=auth.uid() and actor.active and actor.approval_status='approved'
     and actor.role in ('jefe','supervisor','asistente_operativo') and actor.department_id=work_records.department_id))
  )$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_update_role_guard') then
  execute $p$alter policy records_update_role_guard on public.work_records using (
   (select tareo_private.is_admin()) or owner_id=auth.uid() or tareo_private.is_manager_of(department_id)
   or exists(select 1 from public.profiles actor where actor.id=auth.uid() and actor.role='asistente_operativo'
    and actor.active and actor.approval_status='approved' and actor.department_id=work_records.department_id)
  ) with check (
   (select tareo_private.is_admin()) or owner_id=auth.uid() or tareo_private.is_manager_of(department_id)
   or exists(select 1 from public.profiles actor where actor.id=auth.uid() and actor.role='asistente_operativo'
    and actor.active and actor.approval_status='approved' and actor.department_id=work_records.department_id)
  )$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.profiles'::regclass and polname='profiles_read') then
  execute $p$alter policy profiles_read on public.profiles using (
   id=auth.uid() or (select tareo_private.is_admin()) or (active and (
    tareo_private.is_manager_of(department_id) or exists(select 1 from public.profiles actor
     where actor.id=auth.uid() and actor.role='asistente_operativo' and actor.active
      and actor.approval_status='approved' and actor.department_id=profiles.department_id)))
  )$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.profiles'::regclass and polname='profiles_read_scope_guard') then
  execute $p$alter policy profiles_read_scope_guard on public.profiles using (
   id=auth.uid() or (select tareo_private.is_admin()) or (active and (
    tareo_private.is_manager_of(department_id) or exists(select 1 from public.profiles actor
     where actor.id=auth.uid() and actor.role='asistente_operativo' and actor.active
      and actor.approval_status='approved' and actor.department_id=profiles.department_id)))
  )$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_assigned_team_read') then
  execute $p$alter policy records_assigned_team_read on public.work_records using(
   tareo360_team.can_access_record(owner_id,department_id,work_date,false))$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.work_records'::regclass and polname='records_assigned_team_update') then
  execute $p$alter policy records_assigned_team_update on public.work_records using(
   tareo360_team.can_access_record(owner_id,department_id,work_date,true))
   with check(tareo360_team.can_access_record(owner_id,department_id,work_date,true))$p$;
 end if;
 if exists(select 1 from pg_policy where polrelid='public.profiles'::regclass and polname='profiles_assigned_team_read') then
  execute $p$alter policy profiles_assigned_team_read on public.profiles using(
   id=auth.uid() or (select tareo360_user_admin.personnel_is_admin()) or (active and
   tareo360_team.can_access_record(id,department_id,(current_timestamp at time zone 'America/Lima')::date,true)))$p$;
 end if;
end
$assistant_policies$;

drop policy if exists records_assistant_no_insert on public.work_records;
create policy records_assistant_no_insert on public.work_records as restrictive for insert to authenticated
 with check(not exists(select 1 from public.profiles actor where actor.id=auth.uid()
  and actor.role='asistente_operativo' and actor.active and actor.approval_status='approved'));
drop policy if exists records_assistant_no_delete on public.work_records;
create policy records_assistant_no_delete on public.work_records as restrictive for delete to authenticated
 using(not exists(select 1 from public.profiles actor where actor.id=auth.uid()
  and actor.role='asistente_operativo' and actor.active and actor.approval_status='approved'));

notify pgrst,'reload schema';

commit;
