set local lock_timeout='5s';
set local statement_timeout='30s';

-- Only applies to Salidas and Acompañamiento. Tareo and administrative deletion unchanged.
create or replace function tareo_private.guard_operational_owner_edit()
returns trigger language plpgsql security definer set search_path='' as $$
declare actor public.profiles;
begin
 if new.kind not in ('salida','acompanamiento') then return new; end if;
 select * into actor from public.profiles
 where id=(select auth.uid()) and active and approval_status='approved';
 if actor.id is null then raise exception 'Cuenta no autorizada' using errcode='42501'; end if;
 if tg_op='INSERT' then
  if actor.role not in ('supervisor','admin','jefe') or new.owner_id is distinct from actor.id
     or new.department_id is distinct from actor.department_id or new.status not in ('borrador','enviado')
     or new.review_comment is not null then
   raise exception 'Solo puedes crear tus propios reportes en borrador o enviados' using errcode='42501';
  end if;
  return new;
 end if;
 if old.owner_id=actor.id then
  if actor.role not in ('supervisor','admin','jefe') or old.department_id is distinct from actor.department_id
     or old.status not in ('borrador','observado') or new.status not in ('borrador','enviado','observado')
     or (new.status='observado' and old.status<>'observado')
     or (old.status='observado' and new.status='borrador')
     or new.review_comment is distinct from old.review_comment then
   raise exception 'Solo puedes corregir tus propios reportes en borrador u observados' using errcode='42501';
  end if;
  return new;
 end if;
 if actor.role not in ('admin','jefe','asistente_operativo')
    or (actor.role<>'admin' and not tareo360_team.can_access_record(old.owner_id,old.department_id,old.work_date,true))
    or old.status not in ('enviado','observado')
    or new.status not in ('aprobado','observado')
    or (actor.role='asistente_operativo' and new.status<>'observado')
    or (new.status='observado' and length(btrim(coalesce(new.review_comment,'')))<10)
    or (new.status='aprobado' and new.review_comment is not null)
    or (to_jsonb(new)-array['status','review_comment','updated_at','record_revision'])
       is distinct from (to_jsonb(old)-array['status','review_comment','updated_at','record_revision']) then
  raise exception 'El revisor solo puede aprobar u observar reportes ajenos autorizados; no puede editar sus datos' using errcode='42501';
 end if;
 return new;
end;
$$;
revoke all on function tareo_private.guard_operational_owner_edit() from public,anon,authenticated;
create trigger record_02_operational_owner_guard before insert or update on public.work_records
 for each row execute function tareo_private.guard_operational_owner_edit();

-- Keep current assigned-team scope; allow a chief to consult/edit only their own
-- Salidas/Acompañamiento under the existing active/department/owner guards.
alter policy records_assigned_team_read on public.work_records
 using (tareo360_team.can_access_record(owner_id,department_id,work_date,false)
  or (kind in ('salida','acompanamiento') and owner_id=(select auth.uid())));
alter policy records_assigned_team_update on public.work_records
 using (tareo360_team.can_access_record(owner_id,department_id,work_date,true)
  or (kind in ('salida','acompanamiento') and owner_id=(select auth.uid())))
 with check (tareo360_team.can_access_record(owner_id,department_id,work_date,true)
  or (kind in ('salida','acompanamiento') and owner_id=(select auth.uid())));
;
