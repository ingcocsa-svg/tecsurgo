-- Allow the existing user-review editor to grant the global Administrator role.
-- The operational role stays in personnel_directory.authorized_role.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

do $preflight$
begin
 if to_regprocedure('tareo360_user_admin.manage_user(uuid,text,text,uuid,text,bigint,text,text)') is null
    or to_regprocedure('tareo360_user_admin.save_user_personnel_atomic(uuid,bigint,uuid,bigint,jsonb,text,text,boolean,text)') is null then
  raise exception 'Faltan las funciones de administración y revisión de usuarios';
 end if;
 if not exists(
  select 1 from pg_constraint c
  where c.conrelid='public.profiles'::regclass and c.contype='c'
    and pg_get_constraintdef(c.oid) ilike '%role%' and pg_get_constraintdef(c.oid) ilike '%admin%'
 ) then
  raise exception 'El esquema de perfiles no admite el rol Administrador';
 end if;
end
$preflight$;

do $allow_admin_role$
declare
 definition text;
 patched text;
begin
 definition:=replace(pg_get_functiondef(
  'tareo360_user_admin.manage_user(uuid,text,text,uuid,text,bigint,text,text)'::regprocedure
 ),chr(13),'');

 if position($old$ p_role not in ('supervisor','jefe','asistente_operativo')$old$ in definition)>0 then
  patched:=replace(definition,
   $old$p_role not in ('supervisor','jefe','asistente_operativo')$old$,
   $new$p_role not in ('supervisor','jefe','asistente_operativo','admin')$new$);
 elsif position($old$p_role not in ('supervisor','jefe')$old$ in definition)>0 then
  patched:=replace(definition,
   $old$p_role not in ('supervisor','jefe')$old$,
   $new$p_role not in ('supervisor','jefe','admin')$new$);
 else
  raise exception 'No se reconoció la validación actual de roles en manage_user';
 end if;

 if patched=definition then raise exception 'No se pudo habilitar Administrador en manage_user';end if;
 patched:=replace(patched,
  $old$Solo se puede asignar Supervisor o Jefe de Área; un administrador existente conserva su rol$old$,
  $new$Solo se puede asignar Administrador, Supervisor, Jefe de Área o Asistente Operativo; un administrador existente conserva su rol$new$);
 execute patched;
end
$allow_admin_role$;

do $allow_admin_role_from_review$
declare
 definition text;
 patched text;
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
 if patched=definition then raise exception 'No se pudo preparar el rol de acceso en la revisión de usuarios';end if;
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
  raise exception 'Selecciona un rol válido' using errcode='22023';
 end if;
 if length(btrim(coalesce(p_reason,'')))<10 then$new$);
 if patched=definition then raise exception 'No se pudo validar el rol seleccionado';end if;
 definition:=patched;

 patched:=replace(definition,
  $old$person.authorized_role,person.department_id,p_reason$old$,
  $new$account_role,person.department_id,p_reason$new$);
 if patched=definition then raise exception 'No se encontró la asignación de rol en la revisión de usuarios';end if;
 definition:=patched;

 patched:=replace(definition,
  $old$perform tareo360_user_admin.manage_user(target.id,'approve',person.authorized_role,person.department_id,
    p_reason,target.revision,official_name,nullif(btrim(p_dni),''));$old$,
  $new$perform tareo360_user_admin.manage_user(target.id,'approve',account_role,person.department_id,
    p_reason,target.revision,official_name,nullif(btrim(p_dni),''));$new$);
 if patched=definition then raise exception 'No se encontró la asignación de rol durante la recuperación de usuarios';end if;
 definition:=patched;

 patched:=replace(definition,
  $old$official_name:=btrim(person.given_names||' '||person.paternal_surname||' '||coalesce(person.maternal_surname,''));
 if person.auth_user_id is null then$old$,
  $new$official_name:=btrim(person.given_names||' '||person.paternal_surname||' '||coalesce(person.maternal_surname,''));
 if person.auth_user_id=target.id and p_action='save' then
  select * into target from public.profiles where id=target.id for update;
  if target.role is distinct from account_role then
   perform tareo360_user_admin.manage_user(target.id,'update',account_role,person.department_id,
    p_reason,target.revision,official_name,nullif(btrim(p_dni),''));
  end if;
 end if;
 if person.auth_user_id is null then$new$);
 if patched=definition then raise exception 'No se pudo conectar el rol de acceso con el guardado de la cuenta vinculada';end if;
 execute patched;
end
$allow_admin_role_from_review$;

notify pgrst,'reload schema';
commit;
