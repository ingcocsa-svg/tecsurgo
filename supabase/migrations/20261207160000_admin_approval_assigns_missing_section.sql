-- Preserve an administrator-selected section when approving legacy requests
-- submitted before section selection became mandatory.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

do $fix$
declare definition text; patched text;
begin
 definition:=replace(pg_get_functiondef(
  'tareo360_user_admin.approve_registration_atomic(uuid,bigint,bigint,uuid,bigint,jsonb,text,text,boolean)'::regprocedure
 ),chr(13),'');
 patched:=replace(definition,
  $old$declaration public.user_registration_requests;$old$,
  $new$declaration public.user_registration_requests;
 registration_previous jsonb;$new$);
 if patched=definition then raise exception 'Could not add registration audit snapshot';end if;
 definition:=patched;
 patched:=replace(definition,
  $old$  perform tareo360_user_admin.review_registration(
    p_user,'verify',left(audit_reason,500),declaration.revision
  );$old$,
  $new$  -- The form's section is already validated against the active department.
  -- Persist the administrator's reviewed assignment before marking the request verified,
  -- so the personnel-link trigger reads the same section and the change is auditable.
  if declaration.requested_department_id is distinct from person.department_id
     or declaration.requested_section_id is distinct from person.section_id then
    registration_previous:=to_jsonb(declaration);
    update public.user_registration_requests
       set requested_department_id=person.department_id,
           requested_section_id=person.section_id,
           revision=revision+1,
           updated_at=clock_timestamp()
     where auth_user_id=p_user
     returning * into declaration;
    if not found then
      raise exception 'No se pudo guardar el departamento y sección verificados' using errcode='40001';
    end if;
    insert into public.user_registration_audit(auth_user_id,actor_id,action,reason,previous_data,new_data)
     values(p_user,actor_id,'assign_section',audit_reason,registration_previous,to_jsonb(declaration));
  end if;
  perform tareo360_user_admin.review_registration(
    p_user,'verify',left(audit_reason,500),declaration.revision
  );$new$);
 if patched=definition then raise exception 'Could not persist the verified section before approval';end if;
 execute patched;
end
$fix$;

notify pgrst,'reload schema';
commit;
