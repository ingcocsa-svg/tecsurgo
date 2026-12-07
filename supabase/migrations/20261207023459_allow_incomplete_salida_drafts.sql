-- Allow incomplete Salidas drafts while preserving mandatory fields on submitted reports.
-- This is additive: existing submitted records remain subject to the same contractor/SST rule.
begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

do $patch$
declare definition text;
begin
 if to_regclass('public.work_records') is null then
  raise exception 'Falta public.work_records' using errcode='55000';
 end if;

 select pg_get_constraintdef(oid) into definition
 from pg_constraint
 where conrelid='public.work_records'::regclass
  and conname='required_salida_fields' and contype='c';

 if definition is null then
  raise exception 'No se encontró required_salida_fields; revisar el esquema antes de modificarlo' using errcode='55000';
 end if;

 if position('status' in lower(definition))>0 then
  if position('borrador' in lower(definition))=0
   or position('contractor' in lower(definition))=0
   or position('sst' in lower(definition))=0
   or position('salida' in lower(definition))=0 then
   raise exception 'required_salida_fields tiene una definición distinta; revisión manual requerida' using errcode='55000';
  end if;
 else
  if position('salida' in lower(definition))=0
   or position('contractor' in lower(definition))=0
   or position('sst' in lower(definition))=0 then
   raise exception 'required_salida_fields no coincide con la regla esperada' using errcode='55000';
  end if;

  alter table public.work_records drop constraint required_salida_fields;
  alter table public.work_records add constraint required_salida_fields
   check(
    kind<>'salida'
    or status='borrador'
    or (
     nullif(trim(coalesce(contractor,'')),'') is not null
     and nullif(trim(coalesce(sst,'')),'') is not null
    )
   );
 end if;
end;
$patch$;

do $postcheck$
declare definition text;
begin
 select pg_get_constraintdef(oid) into definition
 from pg_constraint
 where conrelid='public.work_records'::regclass
  and conname='required_salida_fields' and contype='c';

 if definition is null
  or position('salida' in lower(definition))=0
  or position('status' in lower(definition))=0
  or position('borrador' in lower(definition))=0
  or position('contractor' in lower(definition))=0
  or position('sst' in lower(definition))=0 then
  raise exception 'No se confirmó la regla de borradores incompletos de Salidas' using errcode='55000';
 end if;
end;
$postcheck$;

commit;
