-- TAREO360: simplificación administrativa. NO APLICAR SIN RESPALDO Y AUTORIZACIÓN.
-- Una sola RPC (transacción PostgREST) reúne las verificaciones y las RPC ya auditadas.
-- Conserva triggers, políticas RLS y reglas de aprobación existentes.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $preflight$
begin
 if to_regprocedure('tareo360_user_admin.prepare_personnel_review(uuid,bigint)') is null or
    to_regprocedure('tareo360_user_admin.update_pending_dni(uuid,bigint,text,text)') is null or
    to_regprocedure('tareo360_user_admin.create_personnel_for_review(jsonb)') is null or
    to_regprocedure('tareo360_user_admin.correct_personnel(uuid,bigint,jsonb,text)') is null or
    to_regprocedure('tareo360_user_admin.release_personnel_candidate(uuid,text)') is null or
    to_regprocedure('tareo360_user_admin.review_registration(uuid,text,text,bigint)') is null or
    to_regprocedure('tareo360_user_admin.review_personnel_request(uuid,uuid,text,text,boolean)') is null then
  raise exception 'Faltan funciones de revisión de usuarios existentes; no se instala el flujo simplificado' using errcode='55000';
 end if;
 if to_regprocedure('public.admin_approve_registration_atomic(uuid,bigint,bigint,uuid,bigint,jsonb,text,text,boolean)') is not null then
  raise exception 'El flujo atómico ya existe. No reaplicar la migración' using errcode='55000';
 end if;
end $preflight$;

create function tareo360_user_admin.approve_registration_atomic(
 p_user uuid,
 p_expected_profile_revision bigint,
 p_expected_registration_revision bigint,
 p_personnel_id uuid,
 p_expected_personnel_revision bigint,
 p_personnel_data jsonb,
 p_dni text,
 p_reason text,
 p_identity_confirmed boolean
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare
 actor_id uuid := (select auth.uid());
 target public.profiles;
 declaration public.user_registration_requests;
 person public.personnel_directory;
 request_row public.personnel_link_requests;
 verified_mail text;
 clean_dni text;
 given_reason text := btrim(coalesce(p_reason,''));
 audit_reason text;
 normalized jsonb;
 current_data jsonb;
 requires_evidence boolean := false;
 prepared jsonb;
 result jsonb;
 created_person boolean := false;
begin
 if actor_id is null or not tareo360_user_admin.personnel_is_admin() then
  raise exception 'Solo un administrador activo puede aprobar usuarios' using errcode='42501';
 end if;
 if p_identity_confirmed is distinct from true then
  raise exception 'Confirma que verificaste la identidad laboral del trabajador' using errcode='22023';
 end if;
 if jsonb_typeof(p_personnel_data) is distinct from 'object' or length(given_reason)>1000 then
  raise exception 'La ficha o el motivo no tienen un formato válido' using errcode='22023';
 end if;
 clean_dni := nullif(btrim(coalesce(p_dni,'')),'');
 if clean_dni is not null and clean_dni !~ '^[0-9]{8}$' then
  raise exception 'El DNI debe tener ocho dígitos' using errcode='22023';
 end if;

 -- Misma exclusión administrativa usada por todas las RPC preexistentes.
 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 if not tareo360_user_admin.personnel_is_admin() then
  raise exception 'Tu sesión ya no tiene autorización administrativa' using errcode='42501';
 end if;
 select * into target from public.profiles where id=p_user for update;
 if not found or target.id=actor_id or target.role not in ('jefe','supervisor') or
    target.approval_status <> 'pending' or target.active or
    target.revision is distinct from p_expected_profile_revision then
  raise exception 'La cuenta dejó de estar pendiente o fue modificada; actualiza la lista' using errcode='40001';
 end if;
 verified_mail := tareo360_user_admin.verified_google_email(p_user);
 if verified_mail is null or verified_mail is distinct from lower(btrim(target.email)) then
  raise exception 'Google no confirmó la identidad de esta cuenta; solicita al usuario que vuelva a iniciar sesión' using errcode='42501';
 end if;
 select * into declaration from public.user_registration_requests where auth_user_id=p_user for update;
 if not found or declaration.status <> 'submitted' or declaration.revision is distinct from p_expected_registration_revision then
  raise exception 'La solicitud fue modificada o no está enviada; actualiza la ventana' using errcode='40001';
 end if;

 normalized := jsonb_build_object(
  'personnel_code',upper(btrim(coalesce(p_personnel_data->>'personnel_code',''))),
  'given_names',upper(btrim(coalesce(p_personnel_data->>'given_names',''))),
  'paternal_surname',upper(btrim(coalesce(p_personnel_data->>'paternal_surname',''))),
  'maternal_surname',nullif(upper(btrim(coalesce(p_personnel_data->>'maternal_surname',''))),''),
  'job_title',btrim(coalesce(p_personnel_data->>'job_title','')),
  'authorized_role',btrim(coalesce(p_personnel_data->>'authorized_role','')),
  'department_id',btrim(coalesce(p_personnel_data->>'department_id','')),
  'authorized_email',nullif(lower(btrim(coalesce(p_personnel_data->>'authorized_email',''))),''),
  'employment_status',btrim(coalesce(p_personnel_data->>'employment_status',''))
 );
 if normalized->>'employment_status' <> 'active' or
    (normalized->>'authorized_role') not in ('supervisor','jefe') or
    (normalized->>'personnel_code') !~ '^[A-Z0-9][A-Z0-9_-]{1,31}$' or
    nullif(normalized->>'given_names','') is null or
    nullif(normalized->>'paternal_surname','') is null or
    nullif(normalized->>'job_title','') is null then
  raise exception 'Completa código, nombres, apellidos, cargo y estado laboral activo' using errcode='22023';
 end if;

 -- Una corrección real de la solicitud exige justificación humana.
 requires_evidence :=
    upper(btrim(coalesce(declaration.given_names,''))) is distinct from normalized->>'given_names' or
    upper(btrim(coalesce(declaration.paternal_surname,''))) is distinct from normalized->>'paternal_surname' or
    nullif(upper(btrim(coalesce(declaration.maternal_surname,''))),'') is distinct from normalized->>'maternal_surname' or
    btrim(coalesce(declaration.job_title,'')) is distinct from normalized->>'job_title' or
    declaration.requested_role is distinct from normalized->>'authorized_role' or
    declaration.requested_department_id::text is distinct from normalized->>'department_id' or
    (declaration.claimed_code is not null and declaration.claimed_code is distinct from normalized->>'personnel_code') or
    declaration.dni is distinct from clean_dni;
 if requires_evidence and length(given_reason)<10 then
  raise exception 'Hay diferencias con la solicitud: explica la verificación en al menos 10 caracteres' using errcode='22023';
 end if;
 if normalized->>'authorized_email' is distinct from verified_mail and length(given_reason)<10 then
  raise exception 'El correo autorizado no coincide con Google: documenta la verificación independiente' using errcode='22023';
 end if;
 audit_reason := coalesce(nullif(given_reason,''),'Identidad, ficha y departamento corroborados por administrador');

 -- Prepara (o reutiliza) la solicitud de vinculación de forma transaccional.
 prepared := tareo360_user_admin.prepare_personnel_review(p_user,p_expected_profile_revision);
 select * into request_row from public.personnel_link_requests
  where id=(prepared->>'id')::uuid for update;
 if not found or request_row.status<>'pending' or request_row.google_email is distinct from verified_mail then
  raise exception 'La vinculación Google cambió; actualiza la ventana' using errcode='40001';
 end if;

 if p_personnel_id is null then
  if request_row.candidate_personnel_id is not null then
   raise exception 'Existe una ficha reservada: selecciónala antes de crear otra' using errcode='23505';
  end if;
  -- Inserción exclusiva. La función delegada rechaza duplicados de código/correo.
  person := tareo360_user_admin.create_personnel_for_review(normalized);
  created_person := true;
 else
  select * into person from public.personnel_directory where id=p_personnel_id for update;
  if not found or person.link_status='linked' or person.auth_user_id is not null or
     (person.link_status='pending' and request_row.candidate_personnel_id is distinct from person.id) or
     (request_row.candidate_personnel_id is not null and request_row.candidate_personnel_id<>person.id) then
   raise exception 'La ficha está vinculada, reservada por otra solicitud o cambió; actualiza la selección' using errcode='23505';
  end if;
  if person.revision is distinct from p_expected_personnel_revision then
   raise exception 'La ficha oficial fue modificada; vuelve a cargarla' using errcode='40001';
  end if;
  current_data := jsonb_build_object(
   'personnel_code',person.personnel_code,'given_names',person.given_names,
   'paternal_surname',person.paternal_surname,'maternal_surname',person.maternal_surname,
   'job_title',person.job_title,'authorized_role',person.authorized_role,
   'department_id',person.department_id::text,'authorized_email',person.authorized_email,
   'employment_status',person.employment_status
  );
  if current_data is distinct from normalized then
   if length(given_reason)<10 then
    raise exception 'La corrección de una ficha existente exige un motivo de al menos 10 caracteres' using errcode='22023';
   end if;
   -- Las fichas reservadas no admiten correcciones de identidad mientras
   -- estén en link_status=pending. Liberar la reserva DE ESTA MISMA solicitud,
   -- con auditoría, antes de corregir; todo se revierte si la aprobación falla.
   if person.link_status='pending' then
    perform tareo360_user_admin.release_personnel_candidate(request_row.id,audit_reason);
    select * into person from public.personnel_directory where id=p_personnel_id for update;
    if not found or person.link_status<>'unlinked' or person.auth_user_id is not null then
     raise exception 'La ficha reservada cambió durante la corrección; actualiza la ventana' using errcode='40001';
    end if;
   end if;
   person := tareo360_user_admin.correct_personnel(person.id,person.revision,normalized,audit_reason);
  end if;
 end if;

 -- Los cambios de DNI y la corroboración quedan en auditorías preexistentes.
 if target.dni is distinct from clean_dni then
  target := tareo360_user_admin.update_pending_dni(p_user,target.revision,clean_dni,audit_reason);
 end if;
 perform tareo360_user_admin.review_registration(
  p_user,'verify',left(audit_reason,500),declaration.revision
 );
 result := tareo360_user_admin.review_personnel_request(
  request_row.id,person.id,'approve',audit_reason,
  normalized->>'authorized_email' is distinct from verified_mail
 );
 return jsonb_build_object(
  'status',result->>'status',
  'personnel_id',person.id,
  'personnel_code',person.personnel_code,
  'created_personnel',created_person,
  'approved_user_id',p_user
 );
end;
$function$;
revoke all on function tareo360_user_admin.approve_registration_atomic(uuid,bigint,bigint,uuid,bigint,jsonb,text,text,boolean) from public,anon,authenticated;
grant execute on function tareo360_user_admin.approve_registration_atomic(uuid,bigint,bigint,uuid,bigint,jsonb,text,text,boolean) to authenticated;

create function public.admin_approve_registration_atomic(
 p_user uuid,p_expected_profile_revision bigint,p_expected_registration_revision bigint,
 p_personnel_id uuid,p_expected_personnel_revision bigint,p_personnel_data jsonb,
 p_dni text,p_reason text,p_identity_confirmed boolean
) returns jsonb language sql security invoker set search_path='' as $function$
 select tareo360_user_admin.approve_registration_atomic(
  p_user,p_expected_profile_revision,p_expected_registration_revision,
  p_personnel_id,p_expected_personnel_revision,p_personnel_data,p_dni,p_reason,p_identity_confirmed
 );
$function$;
revoke all on function public.admin_approve_registration_atomic(uuid,bigint,bigint,uuid,bigint,jsonb,text,text,boolean) from public,anon,authenticated;
grant execute on function public.admin_approve_registration_atomic(uuid,bigint,bigint,uuid,bigint,jsonb,text,text,boolean) to authenticated;
commit;
