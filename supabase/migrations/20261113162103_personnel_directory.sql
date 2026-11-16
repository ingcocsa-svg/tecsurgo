-- LOCAL PREPARATION ONLY. Apply after the reviewed user-administration migration.
-- Never run this file on the hosted project without backup, preflight and approval.
begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

do $preflight$
begin
 if to_regclass('public.personnel_directory') is not null or to_regclass('public.personnel_link_requests') is not null or
    to_regprocedure('public.admin_import_personnel(jsonb)') is not null then
  raise exception 'El padrón ya existe; no reaplicar la migración' using errcode='55000';
 end if;
 if to_regclass('public.user_approval_audit') is null or
    to_regprocedure('tareo360_user_admin.manage_user(uuid,text,text,uuid,text,bigint,text,text)') is null or
    not exists(select 1 from public.profiles where role='admin' and active and approval_status='approved') then
  raise exception 'Primero se requiere la administración revisada y un administrador activo' using errcode='55000';
 end if;
 if not exists(select 1 from pg_attribute where attrelid='auth.identities'::regclass and attname='identity_data' and not attisdropped) then
  raise exception 'Revisar auth.identities.identity_data antes de instalar el padrón' using errcode='55000';
 end if;
end;
$preflight$;

create table public.personnel_directory (
 id uuid primary key default gen_random_uuid(),
 personnel_code text not null unique check(personnel_code ~ '^[A-Z0-9][A-Z0-9_-]{1,31}$'),
 given_names text not null check(length(btrim(given_names)) between 1 and 120),
 paternal_surname text not null check(length(btrim(paternal_surname)) between 1 and 80),
 maternal_surname text check(maternal_surname is null or length(btrim(maternal_surname)) between 1 and 80),
 job_title text not null check(length(btrim(job_title)) between 1 and 150),
 authorized_role text not null check(authorized_role in ('jefe','supervisor')),
 department_id uuid not null references public.departments(id),
 authorized_email text check(authorized_email is null or (length(authorized_email)<=254 and authorized_email=lower(btrim(authorized_email)) and authorized_email ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$')),
 employment_status text not null check(employment_status in ('active','inactive')),
 link_status text not null default 'unlinked' check(link_status in ('unlinked','pending','linked')),
 auth_user_id uuid unique references auth.users(id),
 revision bigint not null default 0,
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 constraint personnel_link_consistency check((link_status='linked')=(auth_user_id is not null))
);
create unique index personnel_authorized_email_unique on public.personnel_directory(lower(authorized_email)) where authorized_email is not null;
create index personnel_department_idx on public.personnel_directory(department_id,employment_status);
alter table public.personnel_directory enable row level security;
revoke all on public.personnel_directory from public,anon,authenticated;
grant select on public.personnel_directory to authenticated;
create policy personnel_admin_read on public.personnel_directory for select to authenticated
 using((select tareo_private.is_admin()) and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin' and p.active and p.approval_status='approved'));

create table public.personnel_link_requests (
 id uuid primary key default gen_random_uuid(),
 auth_user_id uuid not null references auth.users(id),
 candidate_personnel_id uuid references public.personnel_directory(id),
 claimed_code text,
 google_email text not null,
 match_method text not null check(match_method in ('email','code','manual')),
 status text not null default 'pending' check(status in ('pending','approved','rejected')),
 created_at timestamptz not null default clock_timestamp(),
 reviewed_at timestamptz,
 reviewed_by uuid references auth.users(id),
 review_reason text
);
create unique index personnel_one_open_request_per_user on public.personnel_link_requests(auth_user_id) where status='pending';
create unique index personnel_one_open_request_per_person on public.personnel_link_requests(candidate_personnel_id) where status='pending' and candidate_personnel_id is not null;
create index personnel_requests_status_idx on public.personnel_link_requests(status,created_at desc);
alter table public.personnel_link_requests enable row level security;
revoke all on public.personnel_link_requests from public,anon,authenticated;
grant select on public.personnel_link_requests to authenticated;
create policy personnel_requests_admin_read on public.personnel_link_requests for select to authenticated
 using((select tareo_private.is_admin()) and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin' and p.active and p.approval_status='approved'));

create table public.personnel_link_audit (
 id bigint generated always as identity primary key,
 personnel_id uuid,
 request_id uuid,
 auth_user_id uuid,
 actor_id uuid,
 action text not null check(action in ('import','correct','request','approve','reject','reopen','attach')),
 details jsonb not null default '{}'::jsonb,
 occurred_at timestamptz not null default clock_timestamp()
);
alter table public.personnel_link_audit enable row level security;
revoke all on public.personnel_link_audit from public,anon,authenticated;
grant select on public.personnel_link_audit to authenticated;
create policy personnel_audit_admin_read on public.personnel_link_audit for select to authenticated
 using((select tareo_private.is_admin()) and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin' and p.active and p.approval_status='approved'));
do $sequence$ begin
 execute format('revoke all on sequence %s from public,anon,authenticated',pg_get_serial_sequence('public.personnel_link_audit','id')::regclass);
end $sequence$;

create function tareo360_user_admin.personnel_is_admin() returns boolean
 language sql stable security definer set search_path='' as $$
 select (select tareo_private.is_admin()) and exists(
  select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin' and p.active and p.approval_status='approved');
$$;
revoke all on function tareo360_user_admin.personnel_is_admin() from public,anon,authenticated;
grant execute on function tareo360_user_admin.personnel_is_admin() to authenticated;

create function tareo360_user_admin.verified_google_email(p_user uuid) returns text
 language sql stable security definer set search_path='' as $$
 select lower(btrim(u.email)) from auth.users u
 where u.id=p_user and u.email_confirmed_at is not null and u.email is not null
  and exists(select 1 from auth.identities i where i.user_id=u.id and i.provider='google'
   and lower(btrim(i.identity_data->>'email'))=lower(btrim(u.email))
   and i.identity_data->>'email_verified'='true');
$$;
revoke all on function tareo360_user_admin.verified_google_email(uuid) from public,anon,authenticated;

-- Newly approved non-admin accounts must have an active, linked roster entry.
-- Existing active non-admin accounts are grandfathered without changing records;
-- their role, department and official name cannot change until reconciled.
create function tareo360_user_admin.enforce_personnel_profile() returns trigger
 language plpgsql security definer set search_path='' as $$
declare person public.personnel_directory;
begin
 if not new.active or new.role='admin' then return new;end if;
 select * into person from public.personnel_directory where auth_user_id=new.id;
 if not found then
  if old.active and old.role<>'admin' and
     (new.role,new.department_id,new.full_name) is not distinct from (old.role,old.department_id,old.full_name) then return new;end if;
  raise exception 'Primero vincula una ficha autorizada del padrón' using errcode='42501';
 end if;
 if person.link_status<>'linked' or person.employment_status<>'active' or person.authorized_role<>new.role or
    person.department_id is distinct from new.department_id or
    btrim(person.given_names||' '||person.paternal_surname||' '||coalesce(person.maternal_surname,''))<>new.full_name then
  raise exception 'Rol, departamento o nombre no coinciden con el padrón autorizado' using errcode='42501';
 end if;
 return new;
end;
$$;
revoke all on function tareo360_user_admin.enforce_personnel_profile() from public,anon,authenticated;
create trigger profiles_personnel_guard before update on public.profiles
 for each row execute function tareo360_user_admin.enforce_personnel_profile();

create function tareo360_user_admin.import_personnel(p_rows jsonb) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare item jsonb; code text; names text; paternal text; maternal text; title text; role_name text; dept uuid; mail text; state text;
 existing public.personnel_directory; created_count integer:=0; updated_count integer:=0; seen_codes text[]:=array[]::text[]; seen_emails text[]:=array[]::text[];
begin
 if not tareo360_user_admin.personnel_is_admin() then raise exception 'Solo el administrador puede importar el padrón' using errcode='42501';end if;
 if p_rows is null or jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows) not between 1 and 500 then
  raise exception 'Importa entre 1 y 500 filas por archivo' using errcode='22023';end if;
 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 for item in select value from jsonb_array_elements(p_rows) loop
  code:=upper(btrim(coalesce(item->>'personnel_code','')));
  names:=btrim(coalesce(item->>'given_names',''));
  paternal:=btrim(coalesce(item->>'paternal_surname',''));
  maternal:=nullif(btrim(coalesce(item->>'maternal_surname','')),'');
  title:=btrim(coalesce(item->>'job_title',''));
  role_name:=btrim(coalesce(item->>'authorized_role',''));
  mail:=nullif(lower(btrim(coalesce(item->>'authorized_email',''))),'');
  state:=btrim(coalesce(item->>'employment_status',''));
  if code !~ '^[A-Z0-9][A-Z0-9_-]{1,31}$' or length(names) not between 1 and 120 or
     length(paternal) not between 1 and 80 or length(title) not between 1 and 150 or
     (maternal is not null and length(maternal)>80) or role_name not in ('jefe','supervisor') or
     state not in ('active','inactive') or
     (mail is not null and (length(mail)>254 or mail !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$')) then
   raise exception 'Fila inválida del padrón: código %, nombres, rol, estado o correo',code using errcode='22023';end if;
  if code=any(seen_codes) or (mail is not null and mail=any(seen_emails)) then
   raise exception 'Código o correo duplicado en el archivo: %',code using errcode='23505';end if;
  seen_codes:=array_append(seen_codes,code);
  if mail is not null then seen_emails:=array_append(seen_emails,mail);end if;
  begin dept:=(item->>'department_id')::uuid;
  exception when invalid_text_representation then raise exception 'Departamento inválido para %',code using errcode='22023';end;
  if dept is null or not exists(select 1 from public.departments d where d.id=dept and (state='inactive' or d.active)) then
   raise exception 'Departamento inexistente o inactivo para %',code using errcode='22023';end if;
  select * into existing from public.personnel_directory where personnel_code=code for update;
  if found then
   if existing.link_status<>'unlinked' and
      (existing.given_names,existing.paternal_surname,existing.maternal_surname,existing.job_title,existing.authorized_role,existing.department_id,existing.authorized_email,existing.employment_status)
      is distinct from (names,paternal,maternal,title,role_name,dept,mail,state) then
    raise exception 'La ficha vinculada o solicitada % requiere corrección individual',code using errcode='23514';end if;
   update public.personnel_directory set given_names=names,paternal_surname=paternal,maternal_surname=maternal,
    job_title=title,authorized_role=role_name,department_id=dept,authorized_email=mail,employment_status=state,
    revision=revision+1,updated_at=clock_timestamp() where id=existing.id;
   updated_count:=updated_count+1;
  else
   insert into public.personnel_directory(personnel_code,given_names,paternal_surname,maternal_surname,job_title,authorized_role,department_id,authorized_email,employment_status)
    values(code,names,paternal,maternal,title,role_name,dept,mail,state);
   created_count:=created_count+1;
  end if;
 end loop;
 insert into public.personnel_link_audit(actor_id,action,details) values((select auth.uid()),'import',jsonb_build_object('created',created_count,'updated',updated_count));
 return jsonb_build_object('created',created_count,'updated',updated_count);
end;
$$;
revoke all on function tareo360_user_admin.import_personnel(jsonb) from public,anon,authenticated;
grant execute on function tareo360_user_admin.import_personnel(jsonb) to authenticated;
create function public.admin_import_personnel(p_rows jsonb) returns jsonb
 language sql security invoker set search_path='' as $$select tareo360_user_admin.import_personnel(p_rows);$$;
revoke all on function public.admin_import_personnel(jsonb) from public,anon,authenticated;
grant execute on function public.admin_import_personnel(jsonb) to authenticated;

-- The caller only learns a name when the verified Google address matches one
-- unique active roster row. Codes and names never provide lookup results.
create function tareo360_user_admin.personnel_preview() returns jsonb
 language plpgsql security definer set search_path='' as $$
declare mail text; person public.personnel_directory; current_status text;
begin
 select approval_status into current_status from public.profiles where id=(select auth.uid());
 if current_status<>'pending' then return jsonb_build_object('matched',false);end if;
 mail:=tareo360_user_admin.verified_google_email((select auth.uid()));
 if mail is null then return jsonb_build_object('matched',false);end if;
 select * into person from public.personnel_directory where authorized_email=mail and employment_status='active'
  and link_status='unlinked' and auth_user_id is null;
 if not found then return jsonb_build_object('matched',false);end if;
 return jsonb_build_object('matched',true,'official_name',btrim(person.given_names||' '||person.paternal_surname||' '||coalesce(person.maternal_surname,'')));
end;
$$;
revoke all on function tareo360_user_admin.personnel_preview() from public,anon,authenticated;
grant execute on function tareo360_user_admin.personnel_preview() to authenticated;
create function public.personnel_match_preview() returns jsonb
 language sql security invoker set search_path='' as $$select tareo360_user_admin.personnel_preview();$$;
revoke all on function public.personnel_match_preview() from public,anon,authenticated;
grant execute on function public.personnel_match_preview() to authenticated;

create function tareo360_user_admin.submit_personnel_request(p_code text) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor uuid:=(select auth.uid()); mail text; normalized_code text; person public.personnel_directory; request_id uuid;
begin
 if actor is null or not exists(select 1 from public.profiles where id=actor and not active and approval_status='pending') then
  raise exception 'Solo una cuenta pendiente puede solicitar vinculación' using errcode='42501';end if;
 mail:=tareo360_user_admin.verified_google_email(actor);
 if mail is null then raise exception 'Verifica primero la cuenta Google y su correo' using errcode='42501';end if;
 normalized_code:=nullif(upper(btrim(coalesce(p_code,''))),'');
 if normalized_code is not null and normalized_code !~ '^[A-Z0-9][A-Z0-9_-]{1,31}$' then
  raise exception 'El código de personal tiene un formato inválido' using errcode='22023';end if;
 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 if exists(select 1 from public.personnel_link_requests where auth_user_id=actor and status='pending') then
  return jsonb_build_object('status','pending');end if;
 select * into person from public.personnel_directory where authorized_email=mail and employment_status='active'
  and link_status='unlinked' and auth_user_id is null for update;
 -- A claimed code is stored for the administrator only. It never reserves or
 -- reveals a roster row; only a verified email match can reserve one.
 if found then
  update public.personnel_directory set link_status='pending',revision=revision+1,updated_at=clock_timestamp() where id=person.id;
 end if;
 insert into public.personnel_link_requests(auth_user_id,candidate_personnel_id,claimed_code,google_email,match_method)
 values(actor,case when found then person.id else null end,normalized_code,mail,
  case when found and person.authorized_email=mail then 'email' when normalized_code is not null then 'code' else 'manual' end)
 returning id into request_id;
 insert into public.personnel_link_audit(personnel_id,request_id,auth_user_id,actor_id,action)
 values(case when found then person.id else null end,request_id,actor,actor,'request');
 return jsonb_build_object('status','pending');
end;
$$;
revoke all on function tareo360_user_admin.submit_personnel_request(text) from public,anon,authenticated;
grant execute on function tareo360_user_admin.submit_personnel_request(text) to authenticated;
create function public.personnel_request_link(p_code text default null) returns jsonb
 language sql security invoker set search_path='' as $$select tareo360_user_admin.submit_personnel_request(p_code);$$;
revoke all on function public.personnel_request_link(text) from public,anon,authenticated;
grant execute on function public.personnel_request_link(text) to authenticated;

create function tareo360_user_admin.personnel_my_request_status() returns text
 language sql security definer set search_path='' as $$
 select case when exists(select 1 from public.personnel_link_requests r where r.auth_user_id=(select auth.uid()) and r.status='pending') then 'pending'
  when exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.approval_status='pending') then 'none'
  else coalesce((select r.status from public.personnel_link_requests r where r.auth_user_id=(select auth.uid()) order by r.created_at desc limit 1),'none') end;
$$;
revoke all on function tareo360_user_admin.personnel_my_request_status() from public,anon,authenticated;
grant execute on function tareo360_user_admin.personnel_my_request_status() to authenticated;
create function public.personnel_my_request_status() returns text
 language sql security invoker set search_path='' as $$select tareo360_user_admin.personnel_my_request_status();$$;
revoke all on function public.personnel_my_request_status() from public,anon,authenticated;
grant execute on function public.personnel_my_request_status() to authenticated;

create function tareo360_user_admin.review_personnel_request(
 p_request_id uuid,p_personnel_id uuid,p_action text,p_reason text,p_identity_verified boolean
) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=(select auth.uid()); req public.personnel_link_requests; person public.personnel_directory;
 mail text; target public.profiles; official_name text; exact_mail boolean;
begin
 if not tareo360_user_admin.personnel_is_admin() then raise exception 'Solo el administrador puede revisar solicitudes' using errcode='42501';end if;
 if p_action is null or p_action not in ('approve','reject') or length(coalesce(p_reason,''))>1000 then
  raise exception 'Decisión o motivo inválido' using errcode='22023';end if;
 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 select * into req from public.personnel_link_requests where id=p_request_id for update;
 if not found or req.status<>'pending' then raise exception 'Solicitud ya revisada; actualiza la lista' using errcode='40001';end if;
 select * into target from public.profiles where id=req.auth_user_id for update;
 if not found or target.active or target.approval_status<>'pending' then
  raise exception 'La cuenta ya no está pendiente' using errcode='40001';end if;
 if p_action='reject' then
  if nullif(btrim(p_reason),'') is null then raise exception 'Indica el motivo del rechazo' using errcode='22023';end if;
  if req.candidate_personnel_id is not null then
   update public.personnel_directory set link_status='unlinked',revision=revision+1,updated_at=clock_timestamp()
    where id=req.candidate_personnel_id and link_status='pending';
  end if;
  perform tareo360_user_admin.manage_user(target.id,'reject',target.role,target.department_id,p_reason,target.revision,target.full_name,target.dni);
  update public.personnel_link_requests set status='rejected',reviewed_at=clock_timestamp(),reviewed_by=actor,review_reason=btrim(p_reason) where id=req.id;
  insert into public.personnel_link_audit(personnel_id,request_id,auth_user_id,actor_id,action,details)
   values(req.candidate_personnel_id,req.id,req.auth_user_id,actor,'reject',jsonb_build_object('reason',btrim(p_reason)));
  return jsonb_build_object('status','rejected');
 end if;
 if p_personnel_id is null or (req.candidate_personnel_id is not null and req.candidate_personnel_id<>p_personnel_id) then
  raise exception 'Selecciona la ficha asociada o rechaza la solicitud' using errcode='22023';end if;
 select * into person from public.personnel_directory where id=p_personnel_id for update;
 if not found or person.link_status='linked' or person.auth_user_id is not null or person.employment_status<>'active' then
  raise exception 'Ficha inexistente, inactiva o ya vinculada' using errcode='23505';end if;
 if person.link_status='pending' and req.candidate_personnel_id is distinct from person.id then
  raise exception 'Otra solicitud está usando esta ficha' using errcode='23505';end if;
 if not exists(select 1 from public.departments where id=person.department_id and active) then
  raise exception 'El departamento autorizado está inactivo' using errcode='22023';end if;
 mail:=tareo360_user_admin.verified_google_email(req.auth_user_id);
 if mail is null or mail<>req.google_email then raise exception 'La identidad Google cambió o no está verificada' using errcode='42501';end if;
 exact_mail:=coalesce(person.authorized_email=mail,false);
 if not exact_mail and (coalesce(p_identity_verified,false)=false or length(btrim(coalesce(p_reason,'')))<10) then
  raise exception 'Una coincidencia manual exige verificación externa y motivo de al menos 10 caracteres' using errcode='22023';end if;
 official_name:=btrim(person.given_names||' '||person.paternal_surname||' '||coalesce(person.maternal_surname,''));
 update public.personnel_directory set auth_user_id=req.auth_user_id,link_status='linked',revision=revision+1,updated_at=clock_timestamp() where id=person.id;
 perform tareo360_user_admin.manage_user(target.id,'approve',person.authorized_role,person.department_id,
  coalesce(nullif(btrim(p_reason),''),'Correo Google verificado coincide con el padrón'),target.revision,official_name,target.dni);
 update public.personnel_link_requests set status='approved',reviewed_at=clock_timestamp(),reviewed_by=actor,review_reason=nullif(btrim(p_reason),'') where id=req.id;
 insert into public.personnel_link_audit(personnel_id,request_id,auth_user_id,actor_id,action,details)
  values(person.id,req.id,req.auth_user_id,actor,'approve',jsonb_build_object('exact_email',exact_mail,'manual_verification',coalesce(p_identity_verified,false),'reason',p_reason));
 return jsonb_build_object('status','approved');
end;
$$;
revoke all on function tareo360_user_admin.review_personnel_request(uuid,uuid,text,text,boolean) from public,anon,authenticated;
grant execute on function tareo360_user_admin.review_personnel_request(uuid,uuid,text,text,boolean) to authenticated;
create function public.admin_review_personnel_request(p_request_id uuid,p_personnel_id uuid,p_action text,p_reason text,p_identity_verified boolean)
 returns jsonb language sql security invoker set search_path='' as $$
 select tareo360_user_admin.review_personnel_request(p_request_id,p_personnel_id,p_action,p_reason,p_identity_verified);
$$;
revoke all on function public.admin_review_personnel_request(uuid,uuid,text,text,boolean) from public,anon,authenticated;
grant execute on function public.admin_review_personnel_request(uuid,uuid,text,text,boolean) to authenticated;

create function tareo360_user_admin.reopen_personnel_request(p_request_id uuid,p_reason text) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare req public.personnel_link_requests; target public.profiles;
begin
 if not tareo360_user_admin.personnel_is_admin() then raise exception 'Solo el administrador puede reabrir solicitudes' using errcode='42501';end if;
 if length(btrim(coalesce(p_reason,'')))<10 then raise exception 'Documenta el motivo de reapertura' using errcode='22023';end if;
 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 select * into req from public.personnel_link_requests where id=p_request_id for update;
 if not found or req.status<>'rejected' then raise exception 'La solicitud no está rechazada' using errcode='22023';end if;
 select * into target from public.profiles where id=req.auth_user_id for update;
 if not found or target.active or target.approval_status<>'rejected' or target.role='admin' then
  raise exception 'El perfil no es elegible para reapertura' using errcode='22023';end if;
 if exists(select 1 from public.personnel_link_requests where auth_user_id=target.id and status='pending') then
  raise exception 'Ya existe una solicitud pendiente' using errcode='23505';end if;
 perform set_config('tareo360.approval_reason',btrim(p_reason),true);
 update public.profiles set approval_status='pending' where id=target.id;
 insert into public.personnel_link_audit(request_id,auth_user_id,actor_id,action,details)
  values(req.id,target.id,(select auth.uid()),'reopen',jsonb_build_object('reason',btrim(p_reason)));
 return jsonb_build_object('status','pending');
end;
$$;
revoke all on function tareo360_user_admin.reopen_personnel_request(uuid,text) from public,anon,authenticated;
grant execute on function tareo360_user_admin.reopen_personnel_request(uuid,text) to authenticated;
create function public.admin_reopen_personnel_request(p_request_id uuid,p_reason text) returns jsonb
 language sql security invoker set search_path='' as $$select tareo360_user_admin.reopen_personnel_request(p_request_id,p_reason);$$;
revoke all on function public.admin_reopen_personnel_request(uuid,text) from public,anon,authenticated;
grant execute on function public.admin_reopen_personnel_request(uuid,text) to authenticated;

-- Individual corrections are serialized with approvals. Imported files cannot
-- silently rewrite linked identities or change their operational permissions.
create function tareo360_user_admin.correct_personnel(p_id uuid,p_expected_revision bigint,p_data jsonb,p_reason text)
 returns public.personnel_directory language plpgsql security definer set search_path='' as $$
declare person public.personnel_directory; target public.profiles; code text; names text; paternal text; maternal text;
 title text; role_name text; dept uuid; mail text; state text; official_name text; old_name text;
begin
 if not tareo360_user_admin.personnel_is_admin() then raise exception 'Solo el administrador puede corregir fichas' using errcode='42501';end if;
 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 select * into person from public.personnel_directory where id=p_id for update;
 if not found or p_expected_revision is null or person.revision<>p_expected_revision then raise exception 'La ficha cambió; actualiza la lista' using errcode='40001';end if;
 code:=upper(btrim(coalesce(p_data->>'personnel_code','')));
 names:=btrim(coalesce(p_data->>'given_names',''));
 paternal:=btrim(coalesce(p_data->>'paternal_surname',''));
 maternal:=nullif(btrim(coalesce(p_data->>'maternal_surname','')),'');
 title:=btrim(coalesce(p_data->>'job_title',''));
 role_name:=btrim(coalesce(p_data->>'authorized_role',''));
 mail:=nullif(lower(btrim(coalesce(p_data->>'authorized_email',''))),'');
 state:=btrim(coalesce(p_data->>'employment_status',''));
 begin dept:=(p_data->>'department_id')::uuid;
 exception when invalid_text_representation then raise exception 'Departamento inválido' using errcode='22023';end;
 if code !~ '^[A-Z0-9][A-Z0-9_-]{1,31}$' or length(names) not between 1 and 120 or
    length(paternal) not between 1 and 80 or length(title) not between 1 and 150 or
    (maternal is not null and length(maternal)>80) or role_name not in ('jefe','supervisor') or
    state not in ('active','inactive') or dept is null or
    (mail is not null and (length(mail)>254 or mail !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$')) then
  raise exception 'Datos inválidos de la ficha' using errcode='22023';end if;
 if not exists(select 1 from public.departments where id=dept and (state='inactive' or active)) then
  raise exception 'Departamento inexistente o inactivo' using errcode='22023';end if;
 if person.link_status<>'unlinked' and code<>person.personnel_code then
  raise exception 'No cambies el código de una ficha vinculada o solicitada' using errcode='22023';end if;
 if person.link_status='pending' and
    (person.given_names,person.paternal_surname,person.maternal_surname,person.authorized_role,person.department_id,person.authorized_email,person.employment_status)
    is distinct from (names,paternal,maternal,role_name,dept,mail,state) then
  raise exception 'Resuelve la solicitud pendiente antes de cambiar la identidad' using errcode='22023';end if;
 if person.link_status='linked' and length(btrim(coalesce(p_reason,'')))<10 then
  raise exception 'Documenta la corrección vinculada con al menos 10 caracteres' using errcode='22023';end if;
 old_name:=btrim(person.given_names||' '||person.paternal_surname||' '||coalesce(person.maternal_surname,''));
 official_name:=btrim(names||' '||paternal||' '||coalesce(maternal,''));
 update public.personnel_directory set personnel_code=code,given_names=names,paternal_surname=paternal,maternal_surname=maternal,
  job_title=title,authorized_role=role_name,department_id=dept,authorized_email=mail,employment_status=state,
  revision=revision+1,updated_at=clock_timestamp() where id=p_id returning * into person;
 if person.auth_user_id is not null then
  select * into target from public.profiles where id=person.auth_user_id for update;
  if not found or target.role='admin' then raise exception 'La ficha vinculada no corresponde a un usuario operativo' using errcode='42501';end if;
  if target.active and state='inactive' then
   perform tareo360_user_admin.manage_user(target.id,'disable',target.role,target.department_id,p_reason,target.revision,target.full_name,target.dni);
  elsif target.active and (target.full_name,target.role,target.department_id) is distinct from (official_name,role_name,dept) then
   perform tareo360_user_admin.manage_user(target.id,'update',role_name,dept,p_reason,target.revision,official_name,target.dni);
  end if;
 end if;
 insert into public.personnel_link_audit(personnel_id,auth_user_id,actor_id,action,details)
  values(person.id,person.auth_user_id,(select auth.uid()),'correct',jsonb_build_object('reason',p_reason,'previous_name',old_name,'new_name',official_name));
 return person;
end;
$$;
revoke all on function tareo360_user_admin.correct_personnel(uuid,bigint,jsonb,text) from public,anon,authenticated;
grant execute on function tareo360_user_admin.correct_personnel(uuid,bigint,jsonb,text) to authenticated;
create function public.admin_correct_personnel(p_id uuid,p_expected_revision bigint,p_data jsonb,p_reason text)
 returns public.personnel_directory language sql security invoker set search_path='' as $$
 select tareo360_user_admin.correct_personnel(p_id,p_expected_revision,p_data,p_reason);$$;
revoke all on function public.admin_correct_personnel(uuid,bigint,jsonb,text) from public,anon,authenticated;
grant execute on function public.admin_correct_personnel(uuid,bigint,jsonb,text) to authenticated;

-- Reconcile an already-active legacy supervisor/jefe without changing records.
create function tareo360_user_admin.attach_existing_personnel(p_personnel_id uuid,p_auth_user_id uuid,p_reason text,p_identity_verified boolean)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare person public.personnel_directory; target public.profiles; mail text; official_name text; exact_mail boolean;
begin
 if not tareo360_user_admin.personnel_is_admin() then raise exception 'Solo el administrador puede conciliar cuentas existentes' using errcode='42501';end if;
 if length(btrim(coalesce(p_reason,'')))<10 or not coalesce(p_identity_verified,false) then
  raise exception 'Documenta la verificación externa de la identidad' using errcode='22023';end if;
 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 select * into person from public.personnel_directory where id=p_personnel_id for update;
 select * into target from public.profiles where id=p_auth_user_id for update;
 if person.id is null or person.link_status<>'unlinked' or person.employment_status<>'active' or
    target.id is null or not target.active or target.role not in ('supervisor','jefe') then
  raise exception 'Ficha o cuenta existente no elegible' using errcode='22023';end if;
 if not exists(select 1 from public.departments where id=person.department_id and active) then
  raise exception 'Departamento autorizado inactivo' using errcode='22023';end if;
 mail:=tareo360_user_admin.verified_google_email(target.id);
 if mail is null then raise exception 'Cuenta Google no verificada' using errcode='42501';end if;
 exact_mail:=coalesce(person.authorized_email=mail,false);
 official_name:=btrim(person.given_names||' '||person.paternal_surname||' '||coalesce(person.maternal_surname,''));
 update public.personnel_directory set auth_user_id=target.id,link_status='linked',revision=revision+1,updated_at=clock_timestamp() where id=person.id;
 perform tareo360_user_admin.manage_user(target.id,'update',person.authorized_role,person.department_id,p_reason,target.revision,official_name,target.dni);
 insert into public.personnel_link_audit(personnel_id,auth_user_id,actor_id,action,details)
  values(person.id,target.id,(select auth.uid()),'attach',jsonb_build_object('exact_email',exact_mail,'reason',p_reason));
 return jsonb_build_object('status','linked');
end;
$$;
revoke all on function tareo360_user_admin.attach_existing_personnel(uuid,uuid,text,boolean) from public,anon,authenticated;
grant execute on function tareo360_user_admin.attach_existing_personnel(uuid,uuid,text,boolean) to authenticated;
create function public.admin_attach_existing_personnel(p_personnel_id uuid,p_auth_user_id uuid,p_reason text,p_identity_verified boolean)
 returns jsonb language sql security invoker set search_path='' as $$
 select tareo360_user_admin.attach_existing_personnel(p_personnel_id,p_auth_user_id,p_reason,p_identity_verified);$$;
revoke all on function public.admin_attach_existing_personnel(uuid,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.admin_attach_existing_personnel(uuid,uuid,text,boolean) to authenticated;

create trigger personnel_link_audit_immutable before update or delete on public.personnel_link_audit
 for each row execute function tareo360_user_admin.prevent_audit_edit();
create function public.personnel_feature_status() returns boolean
 language sql security invoker set search_path='' as $$select true;$$;
revoke all on function public.personnel_feature_status() from public,anon,authenticated;
grant execute on function public.personnel_feature_status() to authenticated;
commit;
