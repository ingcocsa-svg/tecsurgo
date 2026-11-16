-- Atomic registration and direct administrator review for pending Google users.
-- Admin-initiated request for a pending Google user. The existing review RPC
-- remains the only path that links a roster row and activates the profile.
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

do $preflight$ begin
 if to_regprocedure('tareo360_user_admin.personnel_is_admin()') is null or
    to_regprocedure('tareo360_user_admin.verified_google_email(uuid)') is null or
    to_regprocedure('tareo360_user_admin.import_personnel(jsonb)') is null or
    to_regprocedure('public.admin_review_personnel_request(uuid,uuid,text,text,boolean)') is null or
    to_regclass('public.personnel_link_requests') is null or
    to_regclass('public.personnel_link_audit') is null then
  raise exception 'Requiere el padrón y su revisión administrativa existentes';
 end if;
end $preflight$;

create function tareo360_user_admin.prepare_personnel_review(p_target_id uuid,p_expected_revision bigint)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=(select auth.uid()); target public.profiles;
 existing public.personnel_link_requests; verified_email text; request_id uuid;
begin
 if actor_id is null or not tareo360_user_admin.personnel_is_admin() then
  raise exception 'Solo el administrador activo puede preparar la revisión' using errcode='42501';
 end if;
 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 if not tareo360_user_admin.personnel_is_admin() then
  raise exception 'Acceso administrativo revocado' using errcode='42501';
 end if;
 select * into target from public.profiles where id=p_target_id for update;
 if not found or target.id=actor_id or target.active or target.approval_status<>'pending'
    or target.role not in ('supervisor','jefe') or target.revision is distinct from p_expected_revision then
  raise exception 'Cuenta pendiente no elegible o modificada; actualiza la lista' using errcode='40001';
 end if;
 verified_email:=tareo360_user_admin.verified_google_email(target.id);
 if verified_email is null or verified_email is distinct from lower(btrim(target.email)) then
  raise exception 'La identidad Google del solicitante no está verificada o cambió' using errcode='42501';
 end if;
 select * into existing from public.personnel_link_requests
  where auth_user_id=target.id and status='pending' for update;
 if found then
  if existing.google_email is distinct from verified_email then
   raise exception 'La identidad Google cambió desde la solicitud; revisa antes de continuar' using errcode='42501';
  end if;
  return jsonb_build_object('id',existing.id,'google_email',verified_email,'status','pending');
 end if;
 insert into public.personnel_link_requests(auth_user_id,google_email,match_method,status)
  values(target.id,verified_email,'manual','pending') returning id into request_id;
 insert into public.personnel_link_audit(request_id,auth_user_id,actor_id,action,details)
  values(request_id,target.id,actor_id,'request',jsonb_build_object('source','admin_user_review'));
 return jsonb_build_object('id',request_id,'google_email',verified_email,'status','pending');
end $$;
revoke all on function tareo360_user_admin.prepare_personnel_review(uuid,bigint) from public,anon,authenticated;
grant execute on function tareo360_user_admin.prepare_personnel_review(uuid,bigint) to authenticated;

create function public.admin_prepare_personnel_review(p_target_id uuid,p_expected_revision bigint)
 returns jsonb language sql security invoker set search_path='' as $$
 select tareo360_user_admin.prepare_personnel_review(p_target_id,p_expected_revision);
$$;
revoke all on function public.admin_prepare_personnel_review(uuid,bigint) from public,anon,authenticated;
grant execute on function public.admin_prepare_personnel_review(uuid,bigint) to authenticated;

-- DNI belongs to the pending profile, not to the roster. Its existing profile
-- trigger records the administrator, reason, previous value and new value.
create function tareo360_user_admin.update_pending_dni(p_target_id uuid,p_expected_revision bigint,p_dni text,p_reason text)
 returns public.profiles language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=(select auth.uid()); target public.profiles; verified_email text; clean_dni text;
begin
 if actor_id is null or not tareo360_user_admin.personnel_is_admin() then
  raise exception 'Solo el administrador activo puede corregir el DNI' using errcode='42501';
 end if;
 clean_dni:=nullif(btrim(coalesce(p_dni,'')),'');
 if (clean_dni is not null and clean_dni !~ '^[0-9]{8}$') or
    length(btrim(coalesce(p_reason,'')))<10 or length(p_reason)>1000 then
  raise exception 'DNI de 8 dígitos y motivo de al menos 10 caracteres requeridos para corregir' using errcode='22023';
 end if;
 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 if not tareo360_user_admin.personnel_is_admin() then raise exception 'Acceso administrativo revocado' using errcode='42501';end if;
 select * into target from public.profiles where id=p_target_id for update;
 if not found or target.id=actor_id or target.active or target.approval_status<>'pending' or
    target.role not in ('supervisor','jefe') or target.revision is distinct from p_expected_revision then
  raise exception 'Cuenta pendiente no elegible o modificada; actualiza la lista' using errcode='40001';
 end if;
 verified_email:=tareo360_user_admin.verified_google_email(target.id);
 if verified_email is null or verified_email is distinct from lower(btrim(target.email)) then
  raise exception 'La identidad Google del solicitante no está verificada' using errcode='42501';
 end if;
 if target.dni is not distinct from clean_dni then return target;end if;
 perform set_config('tareo360.approval_reason',btrim(p_reason),true);
 update public.profiles set dni=clean_dni where id=target.id returning * into target;
 return target;
end $$;
revoke all on function tareo360_user_admin.update_pending_dni(uuid,bigint,text,text) from public,anon,authenticated;
grant execute on function tareo360_user_admin.update_pending_dni(uuid,bigint,text,text) to authenticated;
create function public.admin_update_pending_dni(p_target_id uuid,p_expected_revision bigint,p_dni text,p_reason text)
 returns public.profiles language sql security invoker set search_path='' as $$
 select tareo360_user_admin.update_pending_dni(p_target_id,p_expected_revision,p_dni,p_reason);
$$;
revoke all on function public.admin_update_pending_dni(uuid,bigint,text,text) from public,anon,authenticated;
grant execute on function public.admin_update_pending_dni(uuid,bigint,text,text) to authenticated;

-- Insert-only individual fiche. Reuse the existing importer validation while
-- preventing its upsert behavior from changing a row created concurrently.
create function tareo360_user_admin.create_personnel_for_review(p_data jsonb)
 returns public.personnel_directory language plpgsql security definer set search_path='' as $$
declare code text; mail text; result jsonb; person public.personnel_directory;
begin
 if not tareo360_user_admin.personnel_is_admin() then
  raise exception 'Solo el administrador activo puede registrar fichas' using errcode='42501';
 end if;
 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 if not tareo360_user_admin.personnel_is_admin() then raise exception 'Acceso administrativo revocado' using errcode='42501';end if;
 code:=upper(btrim(coalesce(p_data->>'personnel_code','')));
 mail:=nullif(lower(btrim(coalesce(p_data->>'authorized_email',''))),'');
 if exists(select 1 from public.personnel_directory where personnel_code=code or (mail is not null and authorized_email=mail)) then
  raise exception 'Código o correo ya registrado; corrige la ficha existente' using errcode='23505';
 end if;
 result:=tareo360_user_admin.import_personnel(jsonb_build_array(p_data));
 if (result->>'created')::integer<>1 then raise exception 'La ficha ya existe' using errcode='23505';end if;
 select * into person from public.personnel_directory where personnel_code=code;
 insert into public.personnel_link_audit(personnel_id,actor_id,action,details)
  values(person.id,(select auth.uid()),'import',jsonb_build_object('source','admin_user_review','personnel_code',code));
 return person;
end $$;
revoke all on function tareo360_user_admin.create_personnel_for_review(jsonb) from public,anon,authenticated;
grant execute on function tareo360_user_admin.create_personnel_for_review(jsonb) to authenticated;
create function public.admin_create_personnel_for_review(p_data jsonb)
 returns public.personnel_directory language sql security invoker set search_path='' as $$
 select tareo360_user_admin.create_personnel_for_review(p_data);
$$;
revoke all on function public.admin_create_personnel_for_review(jsonb) from public,anon,authenticated;
grant execute on function public.admin_create_personnel_for_review(jsonb) to authenticated;

-- Release only this pending request's reserved candidate. The administrator can
-- then correct it with the existing audited RPC or choose another roster row.
create function tareo360_user_admin.release_personnel_candidate(p_request_id uuid,p_reason text)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=(select auth.uid()); req public.personnel_link_requests;
 target public.profiles; person public.personnel_directory; verified_email text;
begin
 if actor_id is null or not tareo360_user_admin.personnel_is_admin() then
  raise exception 'Solo el administrador activo puede liberar la ficha' using errcode='42501';
 end if;
 if length(btrim(coalesce(p_reason,'')))<10 or length(p_reason)>1000 then
  raise exception 'Documenta el cambio de ficha con al menos 10 caracteres' using errcode='22023';
 end if;
 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 if not tareo360_user_admin.personnel_is_admin() then raise exception 'Acceso administrativo revocado' using errcode='42501';end if;
 select * into req from public.personnel_link_requests where id=p_request_id for update;
 if not found or req.status<>'pending' or req.candidate_personnel_id is null then
  raise exception 'La reserva cambió; actualiza la ventana' using errcode='40001';
 end if;
 select * into target from public.profiles where id=req.auth_user_id for update;
 verified_email:=tareo360_user_admin.verified_google_email(req.auth_user_id);
 if not found or target.active or target.approval_status<>'pending' or target.role not in ('supervisor','jefe') or
    verified_email is null or verified_email is distinct from req.google_email then
  raise exception 'La solicitud o identidad Google ya no es elegible' using errcode='42501';
 end if;
 select * into person from public.personnel_directory where id=req.candidate_personnel_id for update;
 if not found or person.link_status<>'pending' or person.auth_user_id is not null then
  raise exception 'La ficha ya no está reservada para corrección' using errcode='40001';
 end if;
 update public.personnel_directory set link_status='unlinked',revision=revision+1,updated_at=clock_timestamp() where id=person.id;
 update public.personnel_link_requests set candidate_personnel_id=null,match_method='manual' where id=req.id;
 insert into public.personnel_link_audit(personnel_id,request_id,auth_user_id,actor_id,action,details)
  values(person.id,req.id,req.auth_user_id,actor_id,'correct',jsonb_build_object('source','admin_user_review','release_candidate',true,'reason',btrim(p_reason)));
 return jsonb_build_object('status','pending','released_personnel_id',person.id);
end $$;
revoke all on function tareo360_user_admin.release_personnel_candidate(uuid,text) from public,anon,authenticated;
grant execute on function tareo360_user_admin.release_personnel_candidate(uuid,text) to authenticated;
create function public.admin_release_personnel_candidate(p_request_id uuid,p_reason text)
 returns jsonb language sql security invoker set search_path='' as $$
 select tareo360_user_admin.release_personnel_candidate(p_request_id,p_reason);
$$;
revoke all on function public.admin_release_personnel_candidate(uuid,text) from public,anon,authenticated;
grant execute on function public.admin_release_personnel_candidate(uuid,text) to authenticated;

-- REGISTRATION_PART_BEGIN
-- Self-declared registration is kept apart from verified roster data.

set local lock_timeout='5s';
set local statement_timeout='60s';
do $preflight$ begin
 if to_regclass('public.user_registration_requests') is not null or
    to_regprocedure('tareo360_user_admin.verified_google_email(uuid)') is null or
    to_regprocedure('tareo360_user_admin.personnel_is_admin()') is null or
    to_regclass('tareo360_user_admin.user_administration_lock') is null or
    to_regclass('public.personnel_directory') is null then
  raise exception 'El registro requiere la administración y el padrón vigentes, sin objetos duplicados' using errcode='55000';
 end if;
end $preflight$;

create table public.user_registration_requests(
 auth_user_id uuid primary key references auth.users(id),
 given_names text,
 paternal_surname text,
 maternal_surname text,
 dni text check(dni is null or dni ~ '^[0-9]{8}$'),
 requested_department_id uuid references public.departments(id),
 job_title text,
 claimed_code text check(claimed_code is null or claimed_code ~ '^[A-Z0-9][A-Z0-9_-]{1,31}$'),
 requested_role text check(requested_role is null or requested_role in ('supervisor','jefe')),
 comments text check(comments is null or length(comments)<=500),
 status text not null default 'draft' check(status in ('draft','submitted','observed')),
 observation text,
 observed_by uuid references auth.users(id),
 observed_at timestamptz,
 verified_by uuid references auth.users(id),
 verified_at timestamptz,
 verification_reason text,
 revision bigint not null default 0,
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 submitted_at timestamptz
);
create index user_registration_status_idx on public.user_registration_requests(status,submitted_at desc);
alter table public.user_registration_requests enable row level security;
revoke all on public.user_registration_requests from public,anon,authenticated;
grant select on public.user_registration_requests to authenticated;
create policy registration_self_read on public.user_registration_requests for select to authenticated
 using(auth_user_id=(select auth.uid()));
create policy registration_admin_read on public.user_registration_requests for select to authenticated
 using((select tareo360_user_admin.personnel_is_admin()));

create table public.user_registration_audit(
 id bigint generated always as identity primary key,
 auth_user_id uuid not null references auth.users(id),
 actor_id uuid not null references auth.users(id),
 action text not null check(action in ('save','submit','observe','verify')),
 reason text,
 previous_data jsonb,
 new_data jsonb not null,
 occurred_at timestamptz not null default clock_timestamp()
);
create index user_registration_audit_user_idx on public.user_registration_audit(auth_user_id,occurred_at desc);
alter table public.user_registration_audit enable row level security;
revoke all on public.user_registration_audit from public,anon,authenticated;
grant select on public.user_registration_audit to authenticated;
create policy registration_audit_admin_read on public.user_registration_audit for select to authenticated
 using((select tareo360_user_admin.personnel_is_admin()));
do $sequence$ begin
 execute format('revoke all on sequence %s from public,anon,authenticated',pg_get_serial_sequence('public.user_registration_audit','id')::regclass);
end $sequence$;

create function tareo360_user_admin.registration_active_departments() returns table(id uuid,name text)
 language plpgsql security definer set search_path='' as $$
begin
 if (select auth.uid()) is null or not exists(
  select 1 from public.profiles p where p.id=(select auth.uid()) and p.approval_status='pending' and not p.active and p.role in ('supervisor','jefe')
 ) then raise exception 'Solo el solicitante pendiente puede consultar áreas activas' using errcode='42501';end if;
 return query select d.id,d.name from public.departments d where d.active order by d.name;
end $$;
revoke all on function tareo360_user_admin.registration_active_departments() from public,anon,authenticated;
grant execute on function tareo360_user_admin.registration_active_departments() to authenticated;
create function public.registration_active_departments() returns table(id uuid,name text)
 language sql security invoker set search_path='' as $$
 select * from tareo360_user_admin.registration_active_departments();
$$;
revoke all on function public.registration_active_departments() from public,anon,authenticated;
grant execute on function public.registration_active_departments() to authenticated;

create function tareo360_user_admin.save_my_registration(p_data jsonb,p_submit boolean,p_expected_revision bigint)
 returns public.user_registration_requests language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=(select auth.uid()); target public.profiles; old_row public.user_registration_requests;
 saved public.user_registration_requests; google_email text; names text; paternal text; maternal text; dni_value text;
 title text; code text; role_name text; comments_value text; dept uuid;
begin
 if actor_id is null then raise exception 'Inicia sesión con Google' using errcode='42501';end if;
 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 select * into target from public.profiles where id=actor_id for update;
 google_email:=tareo360_user_admin.verified_google_email(actor_id);
 if not found or target.role not in ('supervisor','jefe') or target.active or target.approval_status<>'pending' or
    google_email is null or google_email is distinct from lower(btrim(target.email)) then
  raise exception 'Solo la identidad Google pendiente y verificada puede guardar su solicitud' using errcode='42501';
 end if;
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
 if length(names)>120 or length(paternal)>80 or length(coalesce(maternal,''))>80 or length(title)>150 or
    length(coalesce(comments_value,''))>500 or (dni_value is not null and dni_value !~ '^[0-9]{8}$') or
    (code is not null and code !~ '^[A-Z0-9][A-Z0-9_-]{1,31}$') or
    (role_name is not null and role_name not in ('supervisor','jefe')) then
  raise exception 'Revisa nombres, DNI, cargo, código, rol y comentarios' using errcode='22023';
 end if;
 if dept is not null and not exists(select 1 from public.departments d where d.id=dept and d.active) then
  raise exception 'Selecciona un departamento activo' using errcode='22023';end if;
 if coalesce(p_submit,false) and (names='' or paternal='' or dni_value is null or title='' or dept is null or role_name is null) then
  raise exception 'Completa nombres, apellido, DNI, cargo, departamento y rol antes de enviar' using errcode='22023';end if;
 select * into old_row from public.user_registration_requests where auth_user_id=actor_id for update;
 if found then
  if p_expected_revision is null or old_row.revision<>p_expected_revision then
   raise exception 'La solicitud cambió; vuelve a cargarla' using errcode='40001';end if;
  update public.user_registration_requests set given_names=nullif(names,''),paternal_surname=nullif(paternal,''),maternal_surname=maternal,
   dni=dni_value,requested_department_id=dept,job_title=nullif(title,''),claimed_code=code,requested_role=role_name,comments=comments_value,
   status=case when p_submit then 'submitted' else 'draft' end,revision=revision+1,updated_at=clock_timestamp(),
   submitted_at=case when p_submit then clock_timestamp() else submitted_at end,verified_by=null,verified_at=null,verification_reason=null
   where auth_user_id=actor_id returning * into saved;
 else
  if p_expected_revision is not null then raise exception 'La solicitud cambió; vuelve a cargarla' using errcode='40001';end if;
  insert into public.user_registration_requests(auth_user_id,given_names,paternal_surname,maternal_surname,dni,requested_department_id,job_title,claimed_code,requested_role,comments,status,submitted_at)
   values(actor_id,nullif(names,''),nullif(paternal,''),maternal,dni_value,dept,nullif(title,''),code,role_name,comments_value,
    case when p_submit then 'submitted' else 'draft' end,case when p_submit then clock_timestamp() else null end) returning * into saved;
 end if;
 insert into public.user_registration_audit(auth_user_id,actor_id,action,previous_data,new_data)
  values(actor_id,actor_id,case when p_submit then 'submit' else 'save' end,to_jsonb(old_row),to_jsonb(saved));
 return saved;
end $$;
revoke all on function tareo360_user_admin.save_my_registration(jsonb,boolean,bigint) from public,anon,authenticated;
grant execute on function tareo360_user_admin.save_my_registration(jsonb,boolean,bigint) to authenticated;
create function public.save_my_registration(p_data jsonb,p_submit boolean,p_expected_revision bigint)
 returns public.user_registration_requests language sql security invoker set search_path='' as $$
 select tareo360_user_admin.save_my_registration(p_data,p_submit,p_expected_revision);
$$;
revoke all on function public.save_my_registration(jsonb,boolean,bigint) from public,anon,authenticated;
grant execute on function public.save_my_registration(jsonb,boolean,bigint) to authenticated;

create function tareo360_user_admin.review_registration(p_user uuid,p_action text,p_reason text,p_expected_revision bigint)
 returns public.user_registration_requests language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=(select auth.uid()); target public.profiles; existing public.user_registration_requests;
 saved public.user_registration_requests; google_email text;
begin
 if actor_id is null or not tareo360_user_admin.personnel_is_admin() then raise exception 'Solo el administrador activo puede revisar' using errcode='42501';end if;
 if p_action is null or p_action not in ('observe','verify') or length(btrim(coalesce(p_reason,'')))<10 or length(p_reason)>500 then
  raise exception 'Indica una observación o verificación de 10 a 500 caracteres' using errcode='22023';end if;
 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 if not tareo360_user_admin.personnel_is_admin() then raise exception 'Acceso administrativo revocado' using errcode='42501';end if;
 select * into target from public.profiles where id=p_user for update;
 google_email:=tareo360_user_admin.verified_google_email(p_user);
 if not found or target.role not in ('supervisor','jefe') or target.active or target.approval_status<>'pending' or
    google_email is null or google_email is distinct from lower(btrim(target.email)) then
  raise exception 'Solicitud o identidad Google no elegible' using errcode='42501';end if;
 select * into existing from public.user_registration_requests where auth_user_id=p_user for update;
 if not found or existing.status<>'submitted' or existing.revision is distinct from p_expected_revision then
  raise exception 'Solicitud no enviada o modificada; actualiza la ventana' using errcode='40001';end if;
 if p_action='observe' then
  update public.user_registration_requests set status='observed',observation=btrim(p_reason),observed_by=actor_id,
   observed_at=clock_timestamp(),verified_by=null,verified_at=null,verification_reason=null,revision=revision+1,updated_at=clock_timestamp()
   where auth_user_id=p_user returning * into saved;
 else
  update public.user_registration_requests set verified_by=actor_id,verified_at=clock_timestamp(),verification_reason=btrim(p_reason),
   revision=revision+1,updated_at=clock_timestamp() where auth_user_id=p_user returning * into saved;
 end if;
 insert into public.user_registration_audit(auth_user_id,actor_id,action,reason,previous_data,new_data)
  values(p_user,actor_id,p_action,btrim(p_reason),to_jsonb(existing),to_jsonb(saved));
 return saved;
end $$;
revoke all on function tareo360_user_admin.review_registration(uuid,text,text,bigint) from public,anon,authenticated;
grant execute on function tareo360_user_admin.review_registration(uuid,text,text,bigint) to authenticated;
create function public.admin_review_registration(p_user uuid,p_action text,p_reason text,p_expected_revision bigint)
 returns public.user_registration_requests language sql security invoker set search_path='' as $$
 select tareo360_user_admin.review_registration(p_user,p_action,p_reason,p_expected_revision);
$$;
revoke all on function public.admin_review_registration(uuid,text,text,bigint) from public,anon,authenticated;
grant execute on function public.admin_review_registration(uuid,text,text,bigint) to authenticated;

-- Existing atomic personnel approval remains unchanged. This guard requires
-- a submitted, independently verified declaration for newly approved users.
create function tareo360_user_admin.require_registration_for_approval() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 if old.role<>'admin' and old.approval_status='pending' and new.approval_status='approved' and not exists(
  select 1 from public.user_registration_requests r where r.auth_user_id=new.id and r.status='submitted' and r.verified_by is not null
 ) then raise exception 'Primero verifica la solicitud declarada antes de aprobar' using errcode='42501';end if;
 return new;
end $$;
revoke all on function tareo360_user_admin.require_registration_for_approval() from public,anon,authenticated;
create trigger profiles_registration_guard before update on public.profiles
 for each row execute function tareo360_user_admin.require_registration_for_approval();
commit;
