-- Enforce V9 rules for new/changed Tareo data without invalidating legacy records.
-- No work_records rows are rewritten by this migration.
begin;
set local lock_timeout='5s';
set local statement_timeout='20s';

create or replace function tareo360_execution.validate_v9_journey_fields()
returns trigger
language plpgsql
security invoker
set search_path=''
as $function$
declare
 local_today date := (now() at time zone 'America/Lima')::date;
 legacy_f_service boolean := false;
 legacy_f_sst boolean := false;
 legacy_f_detail boolean := false;
 legacy_a_service boolean := false;
begin
 if new.kind<>'tareo' or new.execution_version is distinct from 1 then return new;end if;

 if new.parameter is null or new.parameter not in ('A','B','C','D','E','F') then
  raise exception 'Parámetro Tareo inválido. Usa A, B, C, D, E o F.' using errcode='22023';
 end if;

 if new.jornada_date is null or new.work_date is null
   or new.jornada_date>local_today or new.work_date>local_today then
  raise exception 'La fecha de inicio del Tareo no puede ser futura.' using errcode='22023';
 end if;

 -- Grandfather each already-invalid F field only while that exact field remains unchanged.
 -- This lets old drafts be edited/corrected incrementally without hiding or erasing their data.
 if tg_op='UPDATE' and old.kind='tareo' and old.parameter='F' and new.parameter='F' then
  legacy_f_service :=
   nullif(btrim(coalesce(old.service_name,'')),'') is not null
   and new.service_name is not distinct from old.service_name;
  legacy_f_sst :=
   nullif(btrim(coalesce(old.sst,'')),'') is not null
   and new.sst is not distinct from old.sst;
  legacy_f_detail :=
   btrim(coalesce(old.task_detail,'')) is distinct from 'Almuerzo'
   and new.task_detail is not distinct from old.task_detail;
 end if;

 if new.parameter='F' and (
   (nullif(btrim(coalesce(new.service_name,'')),'') is not null and not legacy_f_service)
   or (nullif(btrim(coalesce(new.sst,'')),'') is not null and not legacy_f_sst)
   or (btrim(coalesce(new.task_detail,'')) is distinct from 'Almuerzo' and not legacy_f_detail)
 ) then
  raise exception 'El parámetro F es almuerzo y no admite actividad operativa ni SST/INC; el detalle debe ser Almuerzo.'
   using errcode='22023';
 end if;

 -- A previously submitted A row without service remains reviewable/editable
 -- while its missing service value is untouched. New submissions still require it.
 if tg_op='UPDATE' and old.kind='tareo' and old.parameter='A' and new.parameter='A'
   and old.status in ('enviado','aprobado')
   and nullif(btrim(coalesce(old.service_name,'')),'') is null
   and nullif(btrim(coalesce(new.service_name,'')),'') is null then
  legacy_a_service := true;
 end if;

 if new.status in ('enviado','aprobado') and new.parameter='A'
   and nullif(btrim(coalesce(new.service_name,'')),'') is null
   and not legacy_a_service then
  raise exception 'Completa la actividad operativa del bloque A antes de enviar.'
   using errcode='22023';
 end if;

 return new;
end
$function$;

revoke all on function tareo360_execution.validate_v9_journey_fields() from public,anon,authenticated;
drop trigger if exists record_01_tareo_v9_fields_guard on public.work_records;
create trigger record_01_tareo_v9_fields_guard
 before insert or update on public.work_records
 for each row execute function tareo360_execution.validate_v9_journey_fields();

commit;
