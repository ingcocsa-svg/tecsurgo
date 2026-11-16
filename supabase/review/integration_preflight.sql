-- SOLO LECTURA. Ejecutar primero en una copia restaurada; producción requiere
-- autorización posterior. No contiene DDL, DML ni datos de personas.
begin transaction isolation level repeatable read read only;
set local statement_timeout='30s';

select 'version_inicial_registrada' as control,
 exists(select 1 from supabase_migrations.schema_migrations
        where version='20261112210904')::text as resultado;
select 'objetos_base' as control,
 jsonb_build_object(
  'profiles',to_regclass('public.profiles') is not null,
  'departments',to_regclass('public.departments') is not null,
  'catalog_items',to_regclass('public.catalog_items') is not null,
  'work_records',to_regclass('public.work_records') is not null,
  'record_audit',to_regclass('public.record_audit') is not null,
  'auth_identity_data',exists(select 1 from pg_attribute where attrelid=to_regclass('auth.identities') and attname='identity_data' and not attisdropped),
  'admin_schema',to_regnamespace('tareo360_user_admin') is not null,
  'personnel',to_regclass('public.personnel_directory') is not null,
  'teams',to_regclass('public.team_assignments') is not null,
  'execution',to_regnamespace('tareo360_execution') is not null,
  'activity_pairs',to_regclass('public.activity_pairs') is not null) as resultado;
select n.nspname,c.relname,pg_get_userbyid(c.relowner) as owner,
 c.relrowsecurity as rls,c.relforcerowsecurity as force_rls,
 has_table_privilege('anon',c.oid,'SELECT') as anon_select,
 has_table_privilege('authenticated',c.oid,'SELECT') as authenticated_select
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname in
 ('profiles','departments','catalog_items','work_records','record_audit','user_approval_audit','personnel_directory','team_assignments','activity_pairs','activity_import_batches')
order by c.relname;
select schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check
from pg_policies where schemaname='public' and tablename in
 ('profiles','departments','catalog_items','work_records','record_audit','personnel_directory','team_assignments','activity_pairs','activity_import_batches')
order by tablename,policyname;
select t.tgrelid::regclass::text as relation,t.tgname as trigger_name,
 t.tgenabled as enabled,t.tgfoid::regprocedure::text as function_name
from pg_trigger t where not t.tgisinternal and t.tgrelid in
 (to_regclass('public.profiles'),to_regclass('public.work_records'),to_regclass('public.record_audit'))
order by 1,2;
select p.oid::regprocedure::text as function_name,pg_get_userbyid(p.proowner) as owner,
 p.prosecdef as security_definer,p.proconfig as settings,
 has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
 has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname in ('tareo_private','tareo360_user_admin','tareo360_team','tareo360_execution')
order by 1;
select 'conteos_sin_identidades' as control,
 (select count(*) from public.departments) as departments,
 (select count(*) from public.catalog_items) as catalog_items,
 (select count(*) from public.profiles) as profiles,
 (select count(*) from public.work_records) as work_records,
 (select count(*) from public.record_audit) as record_audit;
-- La migración de ejecución puede rechazar datos históricos si sus intervalos
-- inferidos se solapan. Comparar casos nocturnos en copia aislada antes de instalar.
select count(*) filter (where kind='tareo' and start_time is not null and end_time is not null and end_time<=start_time) as cruces_medianoche,
 count(*) filter (where kind='tareo' and start_time is not null and shift ilike '%noche%') as turnos_nocturnos,
 count(*) filter (where kind='tareo' and start_time is null) as tareos_sin_inicio
from public.work_records;
commit;
