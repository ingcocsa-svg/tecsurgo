-- Avoid a second profiles UPDATE after personnel_sync_profile_section
-- has already copied the changed section to the linked account.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

do $patch$
declare
 definition text;
 old_statement constant text:='update public.profiles set section_id=section where id=person.auth_user_id;';
 new_statement constant text:='update public.profiles set section_id=section where id=person.auth_user_id and section_id is distinct from section;';
begin
 if to_regprocedure('tareo360_user_admin.correct_personnel(uuid,bigint,jsonb,text)') is null then
  raise exception 'No existe correct_personnel; no se puede aplicar la corrección de sincronización';
 end if;

 definition:=pg_get_functiondef('tareo360_user_admin.correct_personnel(uuid,bigint,jsonb,text)'::regprocedure);
 if position(new_statement in definition)>0 then
  raise exception 'correct_personnel ya contiene la corrección de sincronización';
 end if;
 if position(old_statement in definition)=0 then
  raise exception 'No se encontró exactamente la actualización esperada de profiles; requiere revisión manual';
 end if;

 definition:=replace(definition,old_statement,new_statement);
 execute definition;

 if position(new_statement in pg_get_functiondef('tareo360_user_admin.correct_personnel(uuid,bigint,jsonb,text)'::regprocedure))=0 then
  raise exception 'No se pudo verificar la corrección de correct_personnel';
 end if;
end
$patch$;

notify pgrst,'reload schema';
commit;
