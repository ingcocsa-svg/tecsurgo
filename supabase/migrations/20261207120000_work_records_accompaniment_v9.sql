-- Additive V9 accompaniment payload; preserve legacy columns and existing records.
-- Extend the existing row-write guard so reviewers cannot alter operational details.
begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

do $preflight$
declare function_oid oid; source text; new_count integer; old_count integer;
begin
 if to_regclass('public.work_records') is null then
  raise exception 'Falta public.work_records' using errcode='55000';
 end if;
 if to_regnamespace('tareo_private') is null or to_regprocedure('tareo_private.prevent_unauthorized_record_change()') is null then
  raise exception 'Falta tareo_private.prevent_unauthorized_record_change()' using errcode='55000';
 end if;
 select p.oid,p.prosrc into function_oid,source
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='tareo_private' and p.proname='prevent_unauthorized_record_change'
  and p.pronargs=0 and p.prorettype='trigger'::regtype and not p.proretset and p.prosecdef
  and 'search_path=""'=any(coalesce(p.proconfig,array[]::text[]));
 if function_oid is null then
  raise exception 'La función de autorización no coincide con la firma segura esperada' using errcode='55000';
 end if;
 if not exists(select 1 from pg_trigger t where t.tgrelid='public.work_records'::regclass
  and t.tgname='record_write_authorization' and not t.tgisinternal and t.tgenabled='O'
  and t.tgfoid=function_oid and t.tgtype=23 and t.tgqual is null and t.tgnargs=0) then
  raise exception 'El trigger record_write_authorization no usa la función privada esperada' using errcode='55000';
 end if;
 select count(*) into new_count from regexp_matches(source,'\mnew\.displacements\M','gi');
 select count(*) into old_count from regexp_matches(source,'\mold\.displacements\M','gi');
 -- The production guard compares fields for both assistant and jefe roles (2 pairs).
 -- The local legacy fixture has only the jefe comparison (1 pair); accept either known shape.
 if source ~* '\m(new|old)\.accompaniment_data\M' or new_count not in (1,2) or old_count not in (1,2) or new_count<>old_count then
  raise exception 'La comparación operativa cambió; revisar manualmente antes de modificar la autorización' using errcode='55000';
 end if;
end;
$preflight$;

alter table public.work_records
 add column if not exists accompaniment_data jsonb not null default '{}'::jsonb;

do $constraint$
begin
 if not exists(select 1 from pg_constraint where conrelid='public.work_records'::regclass
  and conname='work_records_accompaniment_data_object' and contype='c') then
  alter table public.work_records add constraint work_records_accompaniment_data_object
   check(jsonb_typeof(accompaniment_data)='object');
 end if;
end;
$constraint$;

do $contract$
declare definition text;
begin
 select pg_get_constraintdef(oid) into definition
 from pg_constraint
 where conrelid='public.work_records'::regclass
  and conname='required_acomp_contract' and contype='c';
 if definition is null then
  raise exception 'No se encontró required_acomp_contract; revisar el esquema antes de modificarlo' using errcode='55000';
 end if;
 if position('status' in lower(definition))>0 then
  if position('borrador' in lower(definition))=0
   or position('acompanamiento' in lower(definition))=0
   or position('contractor' in lower(definition))=0 then
   raise exception 'required_acomp_contract tiene una definición distinta; revisión manual requerida' using errcode='55000';
  end if;
 else
  if position('acompanamiento' in lower(definition))=0
   or position('contractor' in lower(definition))=0 then
   raise exception 'required_acomp_contract no coincide con la regla esperada' using errcode='55000';
  end if;
  alter table public.work_records drop constraint required_acomp_contract;
  alter table public.work_records add constraint required_acomp_contract
   check(kind<>'acompanamiento' or status='borrador'
    or nullif(trim(coalesce(contractor,'')),'') is not null);
 end if;
end;
$contract$;

do $contract_postcheck$
declare definition text;
begin
 select pg_get_constraintdef(oid) into definition
 from pg_constraint
 where conrelid='public.work_records'::regclass
  and conname='required_acomp_contract' and contype='c';
 if definition is null
  or position('acompanamiento' in lower(definition))=0
  or position('status' in lower(definition))=0
  or position('borrador' in lower(definition))=0
  or position('contractor' in lower(definition))=0 then
  raise exception 'No se confirmó la regla de borradores incompletos de Acompañamiento' using errcode='55000';
 end if;
end;
$contract_postcheck$;

comment on column public.work_records.accompaniment_data is
 'Datos V9 de Acompañamiento: ubicaciones, actividad principal, SST y detalle cronológico de intervalos.';

do $patch_function$
declare definition text; patched text;
begin
 select pg_get_functiondef('tareo_private.prevent_unauthorized_record_change()'::regprocedure) into definition;
 patched:=regexp_replace(definition,'\mnew\.displacements\M','new.displacements,new.accompaniment_data','gi');
 patched:=regexp_replace(patched,'\mold\.displacements\M','old.displacements,old.accompaniment_data','gi');
 if patched=definition then
  raise exception 'No se pudo incorporar accompaniment_data a la función de autorización' using errcode='55000';
 end if;
 execute patched;
end;
$patch_function$;

do $postcheck$
begin
 if not exists(select 1 from pg_trigger t where t.tgrelid='public.work_records'::regclass
  and t.tgname='record_write_authorization' and t.tgfoid='tareo_private.prevent_unauthorized_record_change()'::regprocedure
  and not t.tgisinternal and t.tgenabled='O' and t.tgtype=23 and t.tgqual is null and t.tgnargs=0)
  or (select prosrc from pg_proc where oid='tareo_private.prevent_unauthorized_record_change()'::regprocedure) !~* '\mnew\.accompaniment_data\M'
  or (select prosrc from pg_proc where oid='tareo_private.prevent_unauthorized_record_change()'::regprocedure) !~* '\mold\.accompaniment_data\M'
  or not exists(select 1 from pg_constraint where conrelid='public.work_records'::regclass
   and conname='work_records_accompaniment_data_object' and contype='c') then
  raise exception 'No se confirmó la protección de accompaniment_data' using errcode='55000';
 end if;
end;
$postcheck$;

notify pgrst,'reload schema';
commit;
