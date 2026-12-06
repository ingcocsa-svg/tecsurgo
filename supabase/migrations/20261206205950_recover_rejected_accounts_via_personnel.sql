-- Recover a rejected Google account only when it is linked to an active official roster entry.
-- The identity and historical records remain unchanged; approval and linkage are atomic.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

create or replace function tareo360_user_admin.attach_existing_personnel(
 p_personnel_id uuid,p_auth_user_id uuid,p_reason text,p_identity_verified boolean
) returns jsonb
language plpgsql security definer set search_path='' as $function$
declare
 person public.personnel_directory;
 target public.profiles;
 mail text;
 official_name text;
 exact_mail boolean;
begin
 if not tareo360_user_admin.personnel_is_admin() then
  raise exception 'Solo el administrador puede conciliar cuentas existentes' using errcode='42501';
 end if;
 if length(btrim(coalesce(p_reason,'')))<10 or not coalesce(p_identity_verified,false) then
  raise exception 'Documenta la verificación externa de la identidad' using errcode='22023';
 end if;

 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 select * into person from public.personnel_directory where id=p_personnel_id for update;
 select * into target from public.profiles where id=p_auth_user_id for update;

 if person.id is null or person.link_status<>'unlinked' or person.employment_status<>'active'
    or target.id is null
    or not (
      (target.active and target.approval_status='approved')
      or (not target.active and target.approval_status='rejected')
    )
    or target.role not in ('supervisor','jefe','asistente_operativo') then
  raise exception 'Ficha o cuenta existente no elegible' using errcode='22023';
 end if;
 if not exists(select 1 from public.departments where id=person.department_id and active) then
  raise exception 'Departamento autorizado inactivo' using errcode='22023';
 end if;
 if person.authorized_role='asistente_operativo' and exists(
    select 1 from public.team_assignments a
    where (a.supervisor_id=target.id or a.chief_id=target.id)
      and daterange(a.valid_from,a.valid_until,'[)') @> (clock_timestamp() at time zone 'America/Lima')::date
   ) then
  raise exception 'Cierra la asignación vigente antes de cambiar a Asistente operativo' using errcode='55000';
 end if;

 mail:=tareo360_user_admin.verified_google_email(target.id);
 if mail is null then raise exception 'Cuenta Google no verificada' using errcode='42501';end if;
 exact_mail:=coalesce(person.authorized_email=mail,false);
 official_name:=btrim(person.given_names||' '||person.paternal_surname||' '||coalesce(person.maternal_surname,''));

 update public.personnel_directory
 set auth_user_id=target.id,link_status='linked',revision=revision+1,updated_at=clock_timestamp()
 where id=person.id;

 perform tareo360_user_admin.manage_user(
  target.id,
  case when target.approval_status='rejected' then 'approve' else 'update' end,
  person.authorized_role,person.department_id,p_reason,target.revision,official_name,target.dni
 );

 insert into public.personnel_link_audit(personnel_id,auth_user_id,actor_id,action,details)
 values(person.id,target.id,(select auth.uid()),'attach',
  jsonb_build_object('exact_email',exact_mail,'recovered_rejected_account',target.approval_status='rejected','reason',p_reason));

 return jsonb_build_object('status','linked','recovered',target.approval_status='rejected');
end;
$function$;

notify pgrst,'reload schema';
commit;
