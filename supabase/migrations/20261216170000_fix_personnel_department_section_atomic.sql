-- Keep profiles.department_id and profiles.section_id synchronized with the linked
-- personnel row during administrative transfers. Preserve the composite FK.
begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

create or replace function tareo360_user_admin.manage_user(
 p_target_id uuid,p_action text,p_role text,p_department_id uuid,p_reason text,
 p_expected_revision bigint,p_full_name text,p_dni text
) returns public.profiles
 language plpgsql security definer set search_path='' as $function$
declare actor_id uuid:=(select auth.uid()); target public.profiles;
begin
 if actor_id is null or not tareo_private.is_admin() then
  raise exception 'Solo un administrador activo puede procesar solicitudes' using errcode='42501';
 end if;
 update tareo360_user_admin.user_administration_lock set revision=revision+1 where singleton;
 perform 1 from public.profiles where id=actor_id and role='admin' and active and approval_status='approved' for update;
 if not found then raise exception 'Acceso administrativo revocado' using errcode='42501';end if;
 if p_action is null or p_action not in ('approve','reject','update','disable') then
  raise exception 'Acción no permitida' using errcode='22023';
 end if;
 if p_target_id=actor_id then raise exception 'No puedes cambiar tu propio acceso' using errcode='42501';end if;
 select * into target from public.profiles where id=p_target_id for update;
 if not found then raise exception 'Perfil no encontrado' using errcode='P0002';end if;
 if p_expected_revision is null or target.revision<>p_expected_revision then
  raise exception 'El perfil cambió durante la revisión; actualiza la lista' using errcode='40001';
 end if;
 if p_role is null or (target.role='admin' and p_role<>'admin') or
    (target.role<>'admin' and p_role not in ('supervisor','jefe','asistente_operativo','admin')) then
  raise exception 'Solo se puede asignar Administrador, Supervisor, Jefe de Área o Asistente Operativo; un administrador existente conserva su rol' using errcode='22023';
 end if;
 if length(coalesce(p_reason,''))>1000 then raise exception 'Motivo demasiado largo' using errcode='22023';end if;
 if p_action in ('reject','disable') and nullif(btrim(p_reason),'') is null then
  raise exception 'El motivo es obligatorio' using errcode='22023';
 end if;
 if p_action='reject' and (target.approval_status<>'pending' or target.role='admin') then
  raise exception 'Solo se rechazan solicitudes pendientes no administrativas' using errcode='22023';
 end if;
 if p_action in ('update','disable') and target.approval_status<>'approved' then
  raise exception 'La cuenta debe estar aprobada' using errcode='22023';
 end if;
 if p_action='approve' and target.approval_status='approved' then
  raise exception 'La cuenta ya está aprobada' using errcode='22023';
 end if;
 if p_action in ('approve','update') then
  if nullif(btrim(p_full_name),'') is null or length(p_full_name)>200 or
     (nullif(btrim(p_dni),'') is not null and p_dni !~ '^[0-9]{8}$') then
   raise exception 'Nombre o DNI no válido' using errcode='22023';
  end if;
  if target.role<>'admin' and p_department_id is null then
   raise exception 'Selecciona un departamento activo' using errcode='22023';end if;
  if p_department_id is not null then
   perform 1 from public.departments where id=p_department_id and active for share;
   if not found then raise exception 'Selecciona un departamento activo' using errcode='22023';end if;
  end if;
 end if;
 if p_action='approve' and not exists(
  select 1 from auth.users u where u.id=target.id and u.email_confirmed_at is not null
  and exists(select 1 from auth.identities i where i.user_id=u.id and i.provider='google')
 ) then raise exception 'El usuario debe autenticar y verificar su identidad con Google antes de aprobarse' using errcode='22023';end if;
 perform set_config('tareo360.approval_reason',coalesce(btrim(p_reason),''),true);
 update public.profiles set
  full_name=case when p_action in ('approve','update') then btrim(p_full_name) else full_name end,
  dni=case when p_action in ('approve','update') then nullif(btrim(p_dni),'') else dni end,
  role=case when p_action in ('approve','update') then p_role else role end,
  department_id=case when p_action in ('approve','update','disable') then p_department_id else department_id end,
  section_id=case
   when p_action in ('approve','update','disable') and exists(
    select 1 from public.personnel_directory pd where pd.auth_user_id=target.id
   ) then (select pd.section_id from public.personnel_directory pd where pd.auth_user_id=target.id)
   else section_id end,
  active=p_action in ('approve','update'),
  approval_status=case p_action when 'reject' then 'rejected' when 'disable' then 'disabled' else 'approved' end,
  approved_at=case when p_action='approve' then clock_timestamp() else approved_at end,
  approved_by=case when p_action='approve' then actor_id else approved_by end
 where id=target.id returning * into target;
 return target;
end;
$function$;

create or replace function tareo360_user_admin.correct_personnel(
 p_id uuid,p_expected_revision bigint,p_data jsonb,p_reason text
) returns public.personnel_directory
 language plpgsql security definer set search_path='' as $function$
declare
 person public.personnel_directory; target public.profiles; code text; names text;
 paternal text; maternal text; title text; role_name text; dept uuid; section uuid;
 old_section uuid; mail text; state text; official_name text; old_name text; old_code text;
begin
 if not tareo360_user_admin.personnel_is_admin() then raise exception 'Solo el administrador puede corregir fichas' using errcode='42501';end if;
 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 select * into person from public.personnel_directory where id=p_id for update;
 if not found or p_expected_revision is null or person.revision<>p_expected_revision then
  raise exception 'La ficha cambió; actualiza la lista' using errcode='40001';end if;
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
 begin section:=nullif(p_data->>'section_id','')::uuid;
 exception when invalid_text_representation then raise exception 'Sección inválida' using errcode='22023';end;
 if not (p_data ? 'section_id') then section:=person.section_id;end if;
 old_section:=person.section_id;
 if role_name='asistente_operativo' then section:=null;end if;
 if code !~ '^[A-Z0-9][A-Z0-9_-]{1,31}$' or length(names) not between 1 and 120 or
    length(paternal) not between 1 and 80 or length(title) not between 1 and 150 or
    (maternal is not null and length(maternal)>80) or role_name not in ('jefe','supervisor','asistente_operativo') or
    state not in ('active','inactive') or dept is null or
    (mail is not null and (length(mail)>254 or mail !~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}$')) then
  raise exception 'Datos inválidos de la ficha' using errcode='22023';end if;
 if not exists(select 1 from public.departments where id=dept and active) then
  raise exception 'Departamento inexistente o inactivo' using errcode='22023';end if;
 if section is not null and not exists(
  select 1 from public.organizational_sections where id=section and department_id=dept and active
 ) then raise exception 'La sección debe estar activa y pertenecer al departamento' using errcode='22023';end if;
 if person.link_status='pending' and code<>person.personnel_code then
  raise exception 'Resuelve la solicitud pendiente antes de cambiar el código' using errcode='22023';end if;
 if person.link_status='pending' and
    (person.given_names,person.paternal_surname,person.maternal_surname,person.authorized_role,person.department_id,person.section_id,person.authorized_email,person.employment_status)
    is distinct from (names,paternal,maternal,role_name,dept,section,mail,state) then
  raise exception 'Resuelve la solicitud pendiente antes de cambiar la identidad' using errcode='22023';end if;
 if person.link_status='linked' and length(btrim(coalesce(p_reason,'')))<10 then
  raise exception 'Documenta la corrección vinculada con al menos 10 caracteres' using errcode='22023';end if;
 if code<>person.personnel_code and exists(
  select 1 from public.personnel_directory other where other.personnel_code=code and other.id<>person.id
 ) then raise exception 'El código de personal ya está registrado' using errcode='23505', constraint='personnel_directory_personnel_code_key';end if;
 old_code:=person.personnel_code;
 if person.auth_user_id is not null and
   (person.section_id is distinct from section or person.authorized_role is distinct from role_name) and
   exists(select 1 from public.team_assignments a where (a.chief_id=person.auth_user_id or a.supervisor_id=person.auth_user_id)
    and daterange(a.valid_from,a.valid_until,'[)') @> (clock_timestamp() at time zone 'America/Lima')::date) then
  raise exception 'Cierra la asignación vigente antes de cambiar la sección o el rol' using errcode='55000';end if;
 old_name:=btrim(person.given_names||' '||person.paternal_surname||' '||coalesce(person.maternal_surname,''));
 official_name:=btrim(names||' '||paternal||' '||coalesce(maternal,''));
 update public.personnel_directory set personnel_code=code,given_names=names,paternal_surname=paternal,maternal_surname=maternal,
  job_title=title,authorized_role=role_name,department_id=dept,section_id=section,authorized_email=mail,employment_status=state,
  revision=revision+1,updated_at=clock_timestamp() where id=p_id returning * into person;
 if person.auth_user_id is not null then
  select * into target from public.profiles where id=person.auth_user_id for update;
  if not found or target.role='admin' then raise exception 'La ficha vinculada no corresponde a un usuario operativo' using errcode='42501';end if;
  if target.active and state='inactive' then
   perform tareo360_user_admin.manage_user(target.id,'disable',target.role,dept,p_reason,target.revision,target.full_name,target.dni);
  elsif target.active and (target.full_name,target.role,target.department_id,target.section_id)
       is distinct from (official_name,role_name,dept,section) then
   perform tareo360_user_admin.manage_user(target.id,'update',role_name,dept,p_reason,target.revision,official_name,target.dni);
  elsif not target.active then
   update public.profiles set department_id=dept,section_id=section
    where id=target.id and (department_id is distinct from dept or section_id is distinct from section);
  end if;
 end if;
 insert into public.personnel_link_audit(personnel_id,auth_user_id,actor_id,action,details)
  values(person.id,person.auth_user_id,(select auth.uid()),'correct',jsonb_build_object(
   'reason',btrim(p_reason),'previous_name',old_name,'new_name',official_name,'previous_section_id',old_section,
   'new_section_id',section,'previous_personnel_code',old_code,'new_personnel_code',person.personnel_code));
 return person;
end;
$function$;

commit;