-- Return stale profile revisions as structured conflicts instead of repeated SQLSTATE 40001 errors.
-- Check before taking the global admin lock, then recheck under lock to preserve concurrency safety.

create table if not exists tareo360_user_admin.personnel_revision_conflicts (
  actor_id uuid not null,
  actor_session_id uuid,
  target_id uuid not null,
  expected_profile_revision bigint not null,
  actual_profile_revision bigint not null,
  first_seen timestamptz not null default clock_timestamp(),
  last_seen timestamptz not null default clock_timestamp(),
  occurrences bigint not null default 1,
  primary key (actor_id, target_id, expected_profile_revision, actual_profile_revision)
);

revoke all on table tareo360_user_admin.personnel_revision_conflicts from public, anon, authenticated;

do $migration$
declare
  definition text;
  old_block text;
  new_block text;
begin
  definition := pg_get_functiondef(
    'tareo360_user_admin.save_user_personnel_atomic(uuid,bigint,uuid,bigint,jsonb,text,text,boolean,text)'::regprocedure
  );

  old_block := $old$
 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 if not tareo360_user_admin.personnel_is_admin() then
  raise exception 'Acceso administrativo revocado' using errcode='42501';
 end if;
 select * into target from public.profiles where id=p_auth_user_id for update;
 if not found then raise exception 'Perfil no encontrado' using errcode='P0002';end if;
 if p_expected_profile_revision is null or target.revision<>p_expected_profile_revision then
  raise exception 'El usuario cambió durante la revisión; actualiza la lista' using errcode='40001';
 end if;
$old$;

  new_block := $new$
 -- Reject stale profile revisions before taking the global administration lock.
 -- Recheck after locking to preserve the original optimistic-concurrency guarantee.
 select * into target from public.profiles where id=p_auth_user_id;
 if not found then raise exception 'Perfil no encontrado' using errcode='P0002';end if;
 if p_expected_profile_revision is null or target.revision<>p_expected_profile_revision then
  insert into tareo360_user_admin.personnel_revision_conflicts(
   actor_id,actor_session_id,target_id,expected_profile_revision,actual_profile_revision
  ) values (
   (select auth.uid()),
   nullif((select auth.jwt()->>'session_id'),'')::uuid,
   target.id,
   coalesce(p_expected_profile_revision,-1),
   target.revision
  )
  on conflict (actor_id,target_id,expected_profile_revision,actual_profile_revision)
  do update set
   actor_session_id=excluded.actor_session_id,
   last_seen=clock_timestamp(),
   occurrences=tareo360_user_admin.personnel_revision_conflicts.occurrences+1;
  return jsonb_build_object(
   'status','conflict',
   'conflict_type','profile_revision',
   'message','El usuario cambió durante la revisión; actualiza la lista',
   'expected_revision',p_expected_profile_revision,
   'actual_revision',target.revision
  );
 end if;

 perform 1 from tareo360_user_admin.user_administration_lock where singleton for update;
 if not tareo360_user_admin.personnel_is_admin() then
  raise exception 'Acceso administrativo revocado' using errcode='42501';
 end if;
 select * into target from public.profiles where id=p_auth_user_id for update;
 if not found then raise exception 'Perfil no encontrado' using errcode='P0002';end if;
 if p_expected_profile_revision is null or target.revision<>p_expected_profile_revision then
  insert into tareo360_user_admin.personnel_revision_conflicts(
   actor_id,actor_session_id,target_id,expected_profile_revision,actual_profile_revision
  ) values (
   (select auth.uid()),
   nullif((select auth.jwt()->>'session_id'),'')::uuid,
   target.id,
   coalesce(p_expected_profile_revision,-1),
   target.revision
  )
  on conflict (actor_id,target_id,expected_profile_revision,actual_profile_revision)
  do update set
   actor_session_id=excluded.actor_session_id,
   last_seen=clock_timestamp(),
   occurrences=tareo360_user_admin.personnel_revision_conflicts.occurrences+1;
  return jsonb_build_object(
   'status','conflict',
   'conflict_type','profile_revision',
   'message','El usuario cambió durante la revisión; actualiza la lista',
   'expected_revision',p_expected_profile_revision,
   'actual_revision',target.revision
  );
 end if;
$new$;

  if position(old_block in definition)=0 then
    raise exception 'No se encontró el bloque de concurrencia esperado; migración cancelada';
  end if;

  definition := replace(definition,old_block,new_block);
  execute definition;
end;
$migration$;
