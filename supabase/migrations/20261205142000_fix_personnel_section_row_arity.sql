-- Fix the pending-registration row comparison after adding section_id.
-- The personnel correction RPC compares the same eight fields on both sides.
do $fix_personnel_section_row_arity$
declare
 definition text;
 patched text;
 old_tuple constant text := '(names,paternal,maternal,role_name,dept,mail,state)';
 new_tuple constant text := '(names,paternal,maternal,role_name,dept,section,mail,state)';
 occurrences integer;
begin
 perform set_config('lock_timeout','5s',true);
 perform set_config('statement_timeout','30s',true);

 definition:=pg_get_functiondef(
  'tareo360_user_admin.correct_personnel(uuid,bigint,jsonb,text)'::regprocedure
 );

 if position(new_tuple in definition)>0 then
  if position(old_tuple in definition)>0 then
   raise exception 'La función correct_personnel contiene ambas comparaciones; revisión manual requerida';
  end if;
  return;
 end if;

 occurrences:=(length(definition)-length(replace(definition,old_tuple,'')))/length(old_tuple);
 if occurrences<>1 then
  raise exception 'Se esperaba una comparación pendiente con siete campos; se encontraron %',occurrences;
 end if;

 patched:=replace(definition,old_tuple,new_tuple);
 if patched=definition or position(new_tuple in patched)=0 then
  raise exception 'No se pudo corregir la comparación de sección en correct_personnel';
 end if;

 execute patched;
end
$fix_personnel_section_row_arity$;

notify pgrst,'reload schema';
