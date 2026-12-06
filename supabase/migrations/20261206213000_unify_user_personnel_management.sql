-- Keep all user and official personnel changes in one administrator transaction.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

create or replace function tareo360_user_admin.save_user_personnel_atomic(
 p_auth_user_id uuid,
 p_expected_profile_revision bigint,
 p_personnel_id uuid,
 p_expected_personnel_revision bigint,
 p_personnel_data jsonb,
 p_dni text,
 p_reason text,
 p_identity_verified boolean,
 p_action text
) returns jsonb
language plpgsql security definer set search_path='' as $function$
declare
 target public.profiles;
 person public.personnel_directory;
 mail text;
 official_name text;
 code text;
 exact_mail boolean:=false;
 created_personnel boolean:=false;
 must_verify boolean;
begin
 if not tareo360_user_admin.personnel_is_admin() then
  raise exception 'Solo un administrador activo puede gestionar usuarios y fichas' using errcode='42501';
 end if;
 if p_auth_user_id is null or p_auth_user_id=(select auth.uid()) then
  raise exception 'No puedes modificar tu propio acceso desde este módulo' using errcode='42501';
 end if;
 if p_action not in ('save','approve') then
  raise exception 'Acción no permitida' using errcode='22023';
 end if;
 if p_personnel_data is null or jsonb_typeof(p_personnel_data)<>'object' then
  raise exception 'Completa los datos de la ficha oficial' using errcode='22023';
 end if;
 if length(btrim(coalesce(p_reason,'')))<10 then
  raise exception 'Documenta la verificación o corrección con al menos 10 caracteres' using errcode='22023';
 end if;
 if nullif(btrim(coalesce(p_dni,'')),'') is not null and btrim(p_dni) !~ '^[0-9]{8}$' then
  raise exception 'El DNI debe contener exactamente 8 dígitos' using errcode='22023';
 end if;

 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 if not tareo360_user_admin.personnel_is_admin() then
  raise exception 'Acceso administrativo revocado' using errcode='42501';
 end if;
 select * into target from public.profiles where id=p_auth_user_id for update;
 if not found then raise exception 'Perfil no encontrado' using errcode='P0002';end if;
 if p_expected_profile_revision is null or target.revision<>p_expected_profile_revision then
  raise exception 'El usuario cambió durante la revisión; actualiza la lista' using errcode='40001';
 end if;
 if target.role='admin' then raise exception 'Los administradores no se gestionan como personal operativo' using errcode='42501';end if;
 if p_action='save' and (not target.active or target.approval_status<>'approved') then
  raise exception 'Solo puedes guardar cambios de una cuenta activa' using errcode='22023';
 end if;
 if p_action='approve' and (target.active or target.approval_status not in ('rejected','disabled')) then
  raise exception 'La cuenta ya no está disponible para recuperación' using errcode='40001';
 end if;

 select * into person from public.personnel_directory where auth_user_id=target.id for update;
 if found then
  if p_personnel_id is not null and p_personnel_id<>person.id then
   raise exception 'La cuenta ya está vinculada a otra ficha. Corrige esa ficha, no la reemplaces.' using errcode='23505';
  end if;
  if p_expected_personnel_revision is null or person.revision<>p_expected_personnel_revision then
   raise exception 'La ficha cambió durante la revisión; actualiza la lista' using errcode='40001';
  end if;
 else
  if p_personnel_id is null then
   if p_expected_personnel_revision is not null then
    raise exception 'Actualiza la lista antes de crear una ficha' using errcode='40001';
   end if;
   code:=upper(btrim(coalesce(p_personnel_data->>'personnel_code','')));
   if exists(select 1 from public.personnel_directory where personnel_code=code) then
    raise exception 'El código ya existe. Selecciona la ficha oficial existente.' using errcode='23505';
   end if;
   perform tareo360_user_admin.import_personnel(jsonb_build_array(p_personnel_data));
   created_personnel:=true;
   select * into person from public.personnel_directory where personnel_code=code for update;
  else
   select * into person from public.personnel_directory where id=p_personnel_id for update;
   if not found then raise exception 'La ficha oficial seleccionada ya no existe' using errcode='P0002';end if;
   if p_expected_personnel_revision is null or person.revision<>p_expected_personnel_revision then
    raise exception 'La ficha cambió durante la revisión; actualiza la lista' using errcode='40001';
   end if;
  end if;
  if person.link_status<>'unlinked' or person.auth_user_id is not null then
   raise exception 'La ficha seleccionada ya está vinculada o reservada' using errcode='23505';
  end if;
 end if;

 must_verify:=p_action='approve' or person.auth_user_id is null;
 if must_verify then
  if not coalesce(p_identity_verified,false) then
   raise exception 'Confirma la verificación independiente de identidad' using errcode='22023';
  end if;
  mail:=tareo360_user_admin.verified_google_email(target.id);
  if mail is null then raise exception 'La identidad Google no está verificada' using errcode='42501';end if;
 end if;

 if person.auth_user_id is null and coalesce(p_personnel_data->>'employment_status','')<>'active' then
  raise exception 'Solo se puede vincular una ficha laboral activa' using errcode='22023';
 end if;
 if p_action='approve' and coalesce(p_personnel_data->>'employment_status','')<>'active' then
  raise exception 'La ficha laboral debe estar activa para recuperar el acceso' using errcode='22023';
 end if;

 if person.auth_user_id=target.id and p_action='save'
    and target.dni is distinct from nullif(btrim(p_dni),'') then
  perform tareo360_user_admin.manage_user(target.id,'update',target.role,target.department_id,
   p_reason,target.revision,target.full_name,nullif(btrim(p_dni),''));
  select * into target from public.profiles where id=target.id for update;
 end if;

 if not created_personnel then
  perform tareo360_user_admin.correct_personnel(person.id,person.revision,p_personnel_data,p_reason);
  select * into person from public.personnel_directory where id=person.id for update;
 end if;

 official_name:=btrim(person.given_names||' '||person.paternal_surname||' '||coalesce(person.maternal_surname,''));
 if person.auth_user_id is null then
  exact_mail:=coalesce(person.authorized_email=mail,false);
  update public.personnel_directory
   set auth_user_id=target.id,link_status='linked',revision=revision+1,updated_at=clock_timestamp()
   where id=person.id returning * into person;
  perform tareo360_user_admin.manage_user(
   target.id,
   case when p_action='approve' then 'approve' else 'update' end,
   person.authorized_role,person.department_id,p_reason,target.revision,official_name,nullif(btrim(p_dni),'')
  );
  update public.profiles set section_id=person.section_id where id=target.id;
  insert into public.personnel_link_audit(personnel_id,auth_user_id,actor_id,action,details)
   values(person.id,target.id,(select auth.uid()),'attach',
    jsonb_build_object('exact_email',exact_mail,'recovered_account',p_action='approve','reason',btrim(p_reason),'created_personnel',created_personnel));
 else
  if p_action='approve' then
   select * into target from public.profiles where id=target.id for update;
   perform tareo360_user_admin.manage_user(target.id,'approve',person.authorized_role,person.department_id,
    p_reason,target.revision,official_name,nullif(btrim(p_dni),''));
  end if;
 end if;

 select * into target from public.profiles where id=p_auth_user_id;
 select * into person from public.personnel_directory where id=person.id;
 return jsonb_build_object(
  'profile',to_jsonb(target),
  'personnel',to_jsonb(person),
  'recovered',p_action='approve',
  'created_personnel',created_personnel
 );
end;
$function$;

revoke all on function tareo360_user_admin.save_user_personnel_atomic(uuid,bigint,uuid,bigint,jsonb,text,text,boolean,text) from public,anon,authenticated;
grant execute on function tareo360_user_admin.save_user_personnel_atomic(uuid,bigint,uuid,bigint,jsonb,text,text,boolean,text) to authenticated;

create or replace function public.admin_save_user_personnel_atomic(
 p_auth_user_id uuid,
 p_expected_profile_revision bigint,
 p_personnel_id uuid,
 p_expected_personnel_revision bigint,
 p_personnel_data jsonb,
 p_dni text,
 p_reason text,
 p_identity_verified boolean,
 p_action text
) returns jsonb
language sql set search_path='' as $function$
 select tareo360_user_admin.save_user_personnel_atomic(
  p_auth_user_id,p_expected_profile_revision,p_personnel_id,p_expected_personnel_revision,p_personnel_data,p_dni,p_reason,p_identity_verified,p_action
 );
$function$;
revoke all on function public.admin_save_user_personnel_atomic(uuid,bigint,uuid,bigint,jsonb,text,text,boolean,text) from public,anon,authenticated;
grant execute on function public.admin_save_user_personnel_atomic(uuid,bigint,uuid,bigint,jsonb,text,text,boolean,text) to authenticated;

notify pgrst,'reload schema';
commit;
