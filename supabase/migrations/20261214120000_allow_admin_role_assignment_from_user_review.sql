-- Allow an existing, verified personnel account to be promoted to Administrator
-- from the "Revisar usuario" personnel editor.
-- The operational roster role remains unchanged; only profiles.role becomes admin.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

do $preflight$
begin
 if to_regprocedure('tareo360_user_admin.save_user_personnel_atomic(uuid,bigint,uuid,bigint,jsonb,text,text,boolean,text)') is null
    or to_regclass('public.team_assignments') is null
    or to_regclass('public.user_approval_audit') is null then
  raise exception 'Requiere administración de usuarios, Padrón, equipos e historial de aprobaciones';
 end if;
 if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='section_id') then
  raise exception 'La migración de secciones debe estar instalada antes de asignar Administradores';
 end if;
 if not exists(
  select 1 from pg_constraint c
  where c.conrelid='public.profiles'::regclass and c.contype='c'
    and pg_get_constraintdef(c.oid) ilike '%role%'
    and pg_get_constraintdef(c.oid) ilike '%admin%'
 ) then
  raise exception 'El esquema de perfiles todavía no admite el rol admin';
 end if;
end
$preflight$;

do $migration$
declare
 definition text;
 patched text;
 section_definition text;
 section_patched text;
begin
 definition:=replace(pg_get_functiondef(
  'tareo360_user_admin.save_user_personnel_atomic(uuid,bigint,uuid,bigint,jsonb,text,text,boolean,text)'::regprocedure
 ),chr(13),'');

 patched:=replace(definition,
  $old$ must_verify boolean;
begin$old$,
  $new$ must_verify boolean;
 account_role text;
begin$new$);
 if patched=definition then raise exception 'No se pudo preparar la variable de rol de cuenta';end if;
 definition:=patched;

 patched:=replace(definition,
  $old$ if p_personnel_data is null or jsonb_typeof(p_personnel_data)<>'object' then
  raise exception 'Completa los datos de la ficha oficial' using errcode='22023';
 end if;
 if length(btrim(coalesce(p_reason,'')))<10 then$old$,
  $new$ if p_personnel_data is null or jsonb_typeof(p_personnel_data)<>'object' then
  raise exception 'Completa los datos de la ficha oficial' using errcode='22023';
 end if;
 account_role:=coalesce(
  nullif(btrim(p_personnel_data->>'account_role'),''),
  nullif(btrim(p_personnel_data->>'authorized_role'),'')
 );
 if account_role is null or account_role not in ('admin','jefe','supervisor','asistente_operativo') then
  raise exception 'Selecciona un rol de cuenta válido' using errcode='22023';
 end if;
 if account_role<>'admin' and account_role is distinct from nullif(btrim(p_personnel_data->>'authorized_role'),'') then
  raise exception 'El rol de cuenta debe coincidir con el rol operativo de la ficha' using errcode='22023';
 end if;
 if account_role='admin' and coalesce(p_personnel_data->>'employment_status','')<>'active' then
  raise exception 'La ficha laboral debe estar activa para asignar el rol Administrador' using errcode='22023';
 end if;
 if length(btrim(coalesce(p_reason,'')))<10 then$new$);
 if patched=definition then raise exception 'No se pudo insertar la validación del rol de cuenta';end if;
 definition:=patched;

 patched:=replace(definition,
  $old$ select * into target from public.profiles where id=p_auth_user_id;
 select * into person from public.personnel_directory where id=person.id;
 return jsonb_build_object($old$,
  $new$ if account_role='admin' then
  select * into target from public.profiles where id=p_auth_user_id for update;
  if not found or not target.active or target.approval_status<>'approved' then
   raise exception 'Solo se puede asignar Administrador a una cuenta activa y aprobada' using errcode='22023';
  end if;
  if exists(
   select 1 from public.team_assignments a
   where (a.supervisor_id=target.id or a.chief_id=target.id)
    and daterange(a.valid_from,a.valid_until,'[)') &&
        daterange((clock_timestamp() at time zone 'America/Lima')::date,null,'[)')
  ) then
   raise exception 'Cierra las asignaciones vigentes o programadas antes de asignar el rol Administrador' using errcode='55000';
  end if;
  perform set_config('tareo360.approval_reason',btrim(p_reason),true);
  update public.profiles set role='admin',department_id=null,section_id=null
   where id=target.id returning * into target;
 end if;

 select * into target from public.profiles where id=p_auth_user_id;
 select * into person from public.personnel_directory where id=person.id;
 return jsonb_build_object($new$);
 if patched=definition then raise exception 'No se pudo insertar la promoción administrativa auditada';end if;
 execute patched;

 -- The deferred section-sync trigger must not restore an operational section
 -- onto a profile after it has been promoted to the global Administrator role.
 if to_regprocedure('tareo360_user_admin.sync_profile_section_from_personnel()') is not null then
  section_definition:=replace(pg_get_functiondef(
   'tareo360_user_admin.sync_profile_section_from_personnel()'::regprocedure
  ),chr(13),'');
  section_patched:=replace(section_definition,
   $old$ if new.auth_user_id is not null and (old.auth_user_id is distinct from new.auth_user_id or old.section_id is distinct from new.section_id) then$old$,
   $new$ if new.auth_user_id is not null
    and exists(select 1 from public.profiles p where p.id=new.auth_user_id and p.role<>'admin')
    and (old.auth_user_id is distinct from new.auth_user_id or old.section_id is distinct from new.section_id) then$new$);
  if section_patched=section_definition then
   raise exception 'No se pudo proteger la sección del perfil Administrador';
  end if;
  execute section_patched;
 end if;
end
$migration$;

commit;
