-- SOLO LECTURA. Aplicar en copia aislada tras las cinco etapas y en producción solo
-- después de aprobación. Las condiciones falsas requieren detener la activación.
begin transaction isolation level repeatable read read only;
set local statement_timeout='30s';
select version from supabase_migrations.schema_migrations
where version in ('20261112210904','20261112214849','20261113162103','20261114163903','20261114163908','20261114203528')
order by version;
select jsonb_build_object(
 'admin',to_regnamespace('tareo360_user_admin') is not null,
 'personnel',to_regclass('public.personnel_directory') is not null,
 'teams',to_regclass('public.team_assignments') is not null,
 'team_audit',to_regclass('tareo360_team.assignment_audit') is not null,
 'team_rpc',to_regprocedure('public.admin_create_team_assignment(uuid,uuid,date,text)') is not null,
 'team_scope',to_regprocedure('tareo360_team.can_access_record(uuid,uuid,date,boolean)') is not null,
 'execution',to_regclass('tareo360_execution.reservations') is not null,
 'save_rpc',to_regprocedure('public.save_tareo_activities(jsonb)') is not null,
 'review_rpc',to_regprocedure('public.review_tareo_activity(uuid,text,bigint)') is not null,
 'activity_pairs',to_regclass('public.activity_pairs') is not null,
 'activity_import_rpc',to_regprocedure('public.admin_import_activity_pairs(text,jsonb)') is not null) as object_status;
select c.oid::regclass::text as relation,c.relrowsecurity as rls,
 has_table_privilege('anon',c.oid,'INSERT') as anon_insert,
 has_table_privilege('authenticated',c.oid,'INSERT') as authenticated_insert
from pg_class c where c.oid in
 (to_regclass('public.team_assignments'),to_regclass('tareo360_team.assignment_audit'),
  to_regclass('tareo360_execution.reservations'),to_regclass('public.activity_pairs'),
  to_regclass('public.activity_import_batches')) order by 1;
select polrelid::regclass::text as relation,polname as policy,polpermissive as permissive
from pg_policy where polrelid in
 (to_regclass('public.profiles'),to_regclass('public.work_records'),
  to_regclass('public.record_audit'),to_regclass('public.team_assignments'))
and polname like '%team%' order by 1,2;
select tgrelid::regclass::text as relation,tgname,tgenabled
from pg_trigger where not tgisinternal and tgrelid in
 (to_regclass('public.work_records'),to_regclass('public.team_assignments'))
and (tgname like '%execution%' or tgname like '%team%') order by 1,2;
select 'conteos_posteriores' as control,
 (select count(*) from public.profiles) as profiles,
 (select count(*) from public.work_records) as work_records,
 (select count(*) from public.record_audit) as record_audit,
 (select count(*) from public.team_assignments) as assignments,
 (select count(*) from public.activity_pairs) as activity_pairs,
 (select count(*) from public.activity_import_batches) as activity_import_batches;
commit;
