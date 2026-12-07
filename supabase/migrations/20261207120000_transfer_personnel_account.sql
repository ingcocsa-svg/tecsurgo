-- Transfer an existing official personnel record to a verified replacement Google account.
-- The operation is atomic, audited and fails closed when the old account owns operational history.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

create function tareo360_user_admin.transfer_personnel_account(
 p_new_auth_user_id uuid,
 p_expected_new_profile_revision bigint,
 p_old_auth_user_id uuid,
 p_expected_old_profile_revision bigint,
 p_personnel_id uuid,
 p_expected_personnel_revision bigint,
 p_expected_registration_revision bigint,
 p_dni text,
 p_personnel_code text,
 p_reason text,
 p_identity_verified boolean
) returns jsonb
language plpgsql security definer set search_path='' as $function$
declare
 actor_id uuid:=(select auth.uid());
 new_profile public.profiles;
 old_profile public.profiles;
 person public.personnel_directory;
 registration public.user_registration_requests;
 link_request public.personnel_link_requests;
 prepared jsonb;
 request_id uuid;
 verified_email text;
 official_name text;
 clean_dni text:=nullif(btrim(coalesce(p_dni,'')),'');
 clean_code text:=upper(btrim(coalesce(p_personnel_code,'')));
 has_history boolean:=false;
begin
 if actor_id is null or not tareo360_user_admin.personnel_is_admin() then
  raise exception 'Solo un administrador activo puede transferir una ficha' using errcode='42501';
 end if;
 if p_new_auth_user_id is null or p_old_auth_user_id is null or p_new_auth_user_id=p_old_auth_user_id
    or p_new_auth_user_id=actor_id or p_old_auth_user_id=actor_id then
  raise exception 'Selecciona dos cuentas distintas del administrador' using errcode='22023';
 end if;
 if clean_dni is null or clean_dni !~ '^[0-9]{8}$'
    or clean_code !~ '^[A-Z0-9][A-Z0-9_-]{1,31}$'
    or length(btrim(coalesce(p_reason,'')))<10 or length(p_reason)>500
    or not coalesce(p_identity_verified,false) then
  raise exception 'DNI, código, motivo y verificación independiente son obligatorios' using errcode='22023';
 end if;

 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 if not tareo360_user_admin.personnel_is_admin() then
  raise exception 'Acceso administrativo revocado' using errcode='42501';
 end if;

 select * into new_profile from public.profiles where id=p_new_auth_user_id for update;
 select * into old_profile from public.profiles where id=p_old_auth_user_id for update;
 select * into person from public.personnel_directory where id=p_personnel_id for update;
 select * into registration from public.user_registration_requests where auth_user_id=p_new_auth_user_id for update;

 if new_profile.id is null or new_profile.role not in ('supervisor','jefe')
    or new_profile.active or new_profile.approval_status<>'pending'
    or new_profile.revision is distinct from p_expected_new_profile_revision
    or new_profile.dni is not null then
  raise exception 'La cuenta nueva ya no está pendiente o fue modificada' using errcode='40001';
 end if;
 if old_profile.id is null or old_profile.role not in ('supervisor','jefe')
    or not old_profile.active or old_profile.approval_status<>'approved'
    or old_profile.revision is distinct from p_expected_old_profile_revision
    or old_profile.dni is distinct from clean_dni then
  raise exception 'La cuenta anterior no coincide con el DNI o cambió durante la revisión' using errcode='40001';
 end if;
 if person.id is null or person.auth_user_id is distinct from old_profile.id
    or person.link_status<>'linked' or person.employment_status<>'active'
    or person.revision is distinct from p_expected_personnel_revision then
  raise exception 'La ficha ya no está vinculada a la cuenta anterior o fue modificada' using errcode='40001';
 end if;
 if registration.auth_user_id is null or registration.status<>'submitted'
    or registration.revision is distinct from p_expected_registration_revision
    or registration.dni is distinct from clean_dni
    or registration.requested_role is distinct from person.authorized_role
    or registration.requested_department_id is distinct from person.department_id
    or registration.requested_section_id is distinct from person.section_id then
  raise exception 'La solicitud, DNI, departamento, sección o rol no coinciden con la ficha oficial' using errcode='22023';
 end if;
 if old_profile.role is distinct from person.authorized_role
    or old_profile.department_id is distinct from person.department_id
    or old_profile.section_id is distinct from person.section_id
    or old_profile.full_name is distinct from btrim(person.given_names||' '||person.paternal_surname||' '||coalesce(person.maternal_surname,'')) then
  raise exception 'La cuenta anterior no coincide con su ficha oficial; corrige el padrón antes de transferir' using errcode='22023';
 end if;
 if exists(select 1 from public.profiles where dni=clean_dni and id not in (old_profile.id,new_profile.id)) then
  raise exception 'El DNI también está asignado a otra cuenta; requiere revisión manual' using errcode='23505';
 end if;
 if exists(select 1 from public.personnel_directory where personnel_code=clean_code and id<>person.id) then
  raise exception 'El código de personal ya pertenece a otra ficha' using errcode='23505';
 end if;
 if exists(select 1 from public.personnel_directory where lower(authorized_email)=lower(new_profile.email) and id<>person.id) then
  raise exception 'El correo nuevo ya está asignado a otra ficha del padrón' using errcode='23505';
 end if;
 if not exists(select 1 from public.departments where id=person.department_id and active)
    or not exists(select 1 from public.organizational_sections where id=person.section_id and department_id=person.department_id and active) then
  raise exception 'El departamento o la sección de la ficha no están activos' using errcode='22023';
 end if;

 verified_email:=tareo360_user_admin.verified_google_email(new_profile.id);
 if verified_email is null or verified_email is distinct from lower(btrim(new_profile.email)) then
  raise exception 'La cuenta nueva no tiene una identidad Google verificada' using errcode='42501';
 end if;

 if exists(select 1 from public.work_records where owner_id=old_profile.id) then
  raise exception 'La cuenta anterior tiene registros operativos. Se requiere una transferencia histórica especializada; no se modificó nada.' using errcode='55000';
 end if;
 if to_regclass('public.team_assignments') is not null then
  execute 'select exists(select 1 from public.team_assignments where supervisor_id=$1 or chief_id=$1 or verified_by=$1)'
   into has_history using old_profile.id;
  if has_history then raise exception 'La cuenta anterior tiene asignaciones de equipo. Ciérralas o realiza una transferencia especializada; no se modificó nada.' using errcode='55000';end if;
 end if;
 if to_regclass('tareo360_execution.reservations') is not null then
  execute 'select exists(select 1 from tareo360_execution.reservations where owner_id=$1)'
   into has_history using old_profile.id;
  if has_history then raise exception 'La cuenta anterior tiene reservas operativas. Se requiere una transferencia especializada; no se modificó nada.' using errcode='55000';end if;
 end if;
 if to_regclass('tareo360_execution.closing_exceptions') is not null then
  execute 'select exists(select 1 from tareo360_execution.closing_exceptions where owner_id=$1 or approved_by=$1)'
   into has_history using old_profile.id;
  if has_history then raise exception 'La cuenta anterior tiene excepciones de cierre. Se requiere una transferencia especializada; no se modificó nada.' using errcode='55000';end if;
 end if;

 -- Verify the submitted declaration and prepare the auditable link request.
 registration:=tareo360_user_admin.review_registration(
  new_profile.id,'verify',btrim(p_reason),registration.revision
 );
 prepared:=tareo360_user_admin.prepare_personnel_review(new_profile.id,new_profile.revision);
 request_id:=(prepared->>'id')::uuid;
 select * into link_request from public.personnel_link_requests where id=request_id for update;
 if link_request.status<>'pending' or link_request.google_email is distinct from verified_email
    or (link_request.candidate_personnel_id is not null and link_request.candidate_personnel_id<>person.id) then
  raise exception 'La solicitud de vinculación cambió; actualiza la revisión' using errcode='40001';
 end if;
 if exists(select 1 from public.personnel_link_requests where candidate_personnel_id=person.id and status='pending' and id<>request_id) then
  raise exception 'Otra solicitud tiene reservada esta ficha' using errcode='23505';
 end if;

 official_name:=btrim(person.given_names||' '||person.paternal_surname||' '||coalesce(person.maternal_surname,''));
 perform set_config('tareo360.approval_reason',btrim(p_reason),true);

 -- Free the unique DNI before assigning it to the replacement profile.
 update public.profiles
  set dni=null,active=false,approval_status='disabled'
  where id=old_profile.id and revision=p_expected_old_profile_revision
    and dni=clean_dni and active and approval_status='approved';
 if not found then raise exception 'No se pudo deshabilitar la cuenta anterior' using errcode='40001';end if;

 update public.personnel_directory
  set auth_user_id=new_profile.id,link_status='linked',personnel_code=clean_code,
      authorized_email=verified_email,revision=revision+1,updated_at=clock_timestamp()
  where id=person.id and auth_user_id=old_profile.id and link_status='linked'
    and revision=p_expected_personnel_revision
  returning * into person;
 if not found then raise exception 'No se pudo transferir la ficha laboral' using errcode='40001';end if;

 -- The personnel trigger synchronizes section_id. The profile guard now sees
 -- the new linked fiche before the replacement account is activated.
 update public.profiles
  set full_name=official_name,dni=clean_dni,role=person.authorized_role,
      department_id=person.department_id,section_id=person.section_id,
      active=true,approval_status='approved',
      approved_at=clock_timestamp(),approved_by=actor_id
  where id=new_profile.id and revision>=p_expected_new_profile_revision
    and active=false and approval_status='pending';
 if not found then raise exception 'No se pudo aprobar la cuenta nueva' using errcode='40001';end if;

 update public.personnel_link_requests
  set candidate_personnel_id=person.id,status='approved',reviewed_at=clock_timestamp(),
      reviewed_by=actor_id,review_reason=btrim(p_reason)
  where id=request_id and auth_user_id=new_profile.id and status='pending';
 if not found then raise exception 'No se pudo cerrar la solicitud de vinculación' using errcode='40001';end if;

 insert into public.personnel_link_audit(personnel_id,request_id,auth_user_id,actor_id,action,details)
 values(person.id,request_id,new_profile.id,actor_id,'attach',jsonb_build_object(
  'operation','account_transfer','from_auth_user_id',old_profile.id,'from_email',old_profile.email,
  'to_auth_user_id',new_profile.id,'to_email',verified_email,'dni',clean_dni,
  'personnel_code_before',person.personnel_code,'personnel_code_after',clean_code,'reason',btrim(p_reason)
 ));

 select * into new_profile from public.profiles where id=new_profile.id;
 select * into old_profile from public.profiles where id=old_profile.id;
 return jsonb_build_object('status','transferred','profile',to_jsonb(new_profile),
  'previous_profile',to_jsonb(old_profile),'personnel',to_jsonb(person));
end;
$function$;

revoke all on function tareo360_user_admin.transfer_personnel_account(uuid,bigint,uuid,bigint,uuid,bigint,bigint,text,text,text,boolean) from public,anon,authenticated;
grant execute on function tareo360_user_admin.transfer_personnel_account(uuid,bigint,uuid,bigint,uuid,bigint,bigint,text,text,text,boolean) to authenticated;

create function public.admin_transfer_personnel_account(
 p_new_auth_user_id uuid,p_expected_new_profile_revision bigint,
 p_old_auth_user_id uuid,p_expected_old_profile_revision bigint,
 p_personnel_id uuid,p_expected_personnel_revision bigint,
 p_expected_registration_revision bigint,p_dni text,p_personnel_code text,
 p_reason text,p_identity_verified boolean
) returns jsonb language sql security invoker set search_path='' as $function$
 select tareo360_user_admin.transfer_personnel_account(
  p_new_auth_user_id,p_expected_new_profile_revision,p_old_auth_user_id,p_expected_old_profile_revision,
  p_personnel_id,p_expected_personnel_revision,p_expected_registration_revision,p_dni,p_personnel_code,p_reason,p_identity_verified
 );
$function$;
revoke all on function public.admin_transfer_personnel_account(uuid,bigint,uuid,bigint,uuid,bigint,bigint,text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.admin_transfer_personnel_account(uuid,bigint,uuid,bigint,uuid,bigint,bigint,text,text,text,boolean) to authenticated;

notify pgrst,'reload schema';
commit;
