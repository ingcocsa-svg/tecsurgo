-- Enforce the V9.0.1 Tareo field rules at the database boundary.
-- Legacy rows are not rewritten; only execution_version=1 rows are checked.
begin;
set local lock_timeout='5s';
set local statement_timeout='20s';

create or replace function tareo360_execution.validate_v9_journey_fields()
returns trigger
language plpgsql
security invoker
set search_path=''
as $function$
declare local_today date := (now() at time zone 'America/Lima')::date;
begin
 if new.kind<>'tareo' or new.execution_version is distinct from 1 then return new;end if;

 if new.parameter is null or new.parameter not in ('A','B','C','D','E','F') then
  raise exception 'Parámetro Tareo inválido. Usa A, B, C, D, E o F.' using errcode='22023';
 end if;

 if new.jornada_date is null or new.work_date is null
   or new.jornada_date>local_today or new.work_date>local_today then
  raise exception 'La fecha de inicio del Tareo no puede ser futura.' using errcode='22023';
 end if;

 if new.parameter='F' and (
   nullif(btrim(coalesce(new.service_name,'')),'') is not null
   or nullif(btrim(coalesce(new.sst,'')),'') is not null
   or btrim(coalesce(new.task_detail,'')) is distinct from 'Almuerzo'
 ) then
  raise exception 'El parámetro F es almuerzo y no admite actividad operativa ni SST/INC; el detalle debe ser Almuerzo.'
   using errcode='22023';
 end if;

 if new.status in ('enviado','aprobado') and new.parameter='A'
   and nullif(btrim(coalesce(new.service_name,'')),'') is null then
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
