-- Allow an administrator to review a complete registration draft without requiring
-- the worker to press Submit first. The administrator's verification is audited and
-- promotes the draft to submitted inside the same approval transaction.

begin;

do $migration$
declare
  review_definition text;
  approve_definition text;
  old_review_guard text;
  new_review_guard text;
  old_verify_update text;
  new_verify_update text;
  old_approve_guard text;
  new_approve_guard text;
begin
  review_definition := replace(
    pg_get_functiondef(
      'tareo360_user_admin.review_registration(uuid,text,text,bigint)'::regprocedure
    ),
    chr(13),
    ''
  );

  old_review_guard := $old$
 if not found or existing.status<>'submitted' or existing.revision is distinct from p_expected_revision then
  raise exception 'Solicitud no enviada o modificada; actualiza la ventana' using errcode='40001';end if;
$old$;

  new_review_guard := $new$
 if not found or existing.revision is distinct from p_expected_revision or
    (existing.status<>'submitted' and not(
     p_action='verify' and existing.status='draft'
     and nullif(btrim(coalesce(existing.given_names,'')),'') is not null
     and nullif(btrim(coalesce(existing.paternal_surname,'')),'') is not null
     and existing.dni is not null and existing.dni ~ '^[0-9]{8}$'
     and nullif(btrim(coalesce(existing.job_title,'')),'') is not null
     and existing.requested_role is not null and existing.requested_role in ('supervisor','jefe')
     and length(btrim(coalesce(p_reason,'')))>=10
     and existing.requested_department_id is not null
     and exists(select 1 from public.departments d
       where d.id=existing.requested_department_id and d.active)
     and existing.requested_section_id is not null
     and exists(select 1 from public.organizational_sections s
       where s.id=existing.requested_section_id
        and s.department_id=existing.requested_department_id and s.active)
    )) then
  raise exception 'Solicitud no enviada, incompleta o modificada; actualiza la ventana' using errcode='40001';end if;
$new$;

  if position(old_review_guard in review_definition)=0 then
    raise exception 'No se encontró la validación esperada de review_registration; migración cancelada';
  end if;
  review_definition := replace(review_definition,old_review_guard,new_review_guard);

  old_verify_update := $old$
  update public.user_registration_requests set verified_by=actor_id,verified_at=clock_timestamp(),verification_reason=btrim(p_reason),
   revision=revision+1,updated_at=clock_timestamp() where auth_user_id=p_user returning * into saved;
$old$;

  new_verify_update := $new$
  update public.user_registration_requests
   set status='submitted',
       submitted_at=coalesce(submitted_at,clock_timestamp()),
       verified_by=actor_id,
       verified_at=clock_timestamp(),
       verification_reason=btrim(p_reason),
       revision=revision+1,
       updated_at=clock_timestamp()
   where auth_user_id=p_user returning * into saved;
$new$;

  if position(old_verify_update in review_definition)=0 then
    raise exception 'No se encontró la actualización esperada de verificación; migración cancelada';
  end if;
  review_definition := replace(review_definition,old_verify_update,new_verify_update);
  execute review_definition;

  approve_definition := replace(
    pg_get_functiondef(
      'tareo360_user_admin.approve_registration_atomic(uuid,bigint,bigint,uuid,bigint,jsonb,text,text,boolean)'::regprocedure
    ),
    chr(13),
    ''
  );

  old_approve_guard := $old$
  if not found or declaration.status <> 'submitted' or declaration.revision is distinct from p_expected_registration_revision then
    return jsonb_build_object('status','already_processed','approved_user_id',p_user);
  end if;
$old$;

  new_approve_guard := $new$
  if not found or declaration.status not in ('submitted','draft')
     or declaration.revision is distinct from p_expected_registration_revision then
    return jsonb_build_object('status','already_processed','approved_user_id',p_user);
  end if;

  if declaration.status='draft' and (
     nullif(btrim(coalesce(declaration.given_names,'')),'') is null
     or nullif(btrim(coalesce(declaration.paternal_surname,'')),'') is null
     or declaration.dni is null or declaration.dni !~ '^[0-9]{8}$'
     or nullif(btrim(coalesce(declaration.job_title,'')),'') is null
     or coalesce(declaration.requested_role,'') not in ('supervisor','jefe')
     or declaration.requested_department_id is null
     or not exists(select 1 from public.departments d
       where d.id=declaration.requested_department_id and d.active)
     or declaration.requested_section_id is null
     or not exists(select 1 from public.organizational_sections s
       where s.id=declaration.requested_section_id
        and s.department_id=declaration.requested_department_id and s.active)
  ) then
    raise exception 'La solicitud está incompleta; debe incluir nombres, DNI, cargo, departamento y sección válidos antes de aprobar'
      using errcode='22023';
  end if;

  if declaration.status='draft' and length(btrim(coalesce(p_reason,'')))<10 then
    raise exception 'Documenta la revisión administrativa del borrador con al menos 10 caracteres'
      using errcode='22023';
  end if;
$new$;

  if position(old_approve_guard in approve_definition)=0 then
    raise exception 'No se encontró la validación esperada de approve_registration_atomic; migración cancelada';
  end if;
  approve_definition := replace(approve_definition,old_approve_guard,new_approve_guard);
  execute approve_definition;
end;
$migration$;

notify pgrst,'reload schema';

commit;
