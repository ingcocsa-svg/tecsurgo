-- READ ONLY: run through the independent connection to the intended project.
-- No records, credentials or auth tokens are returned; no migration is applied.
begin transaction isolation level repeatable read read only;
set local statement_timeout='30s';
select role,active,department_id,id as administrator_profile_id
from public.profiles where lower(email)='ing.cocsa@gmail.com';
select count(*) as departments,count(*) filter(where active) as active_departments from public.departments;
select role,active,count(*) as accounts from public.profiles group by role,active order by role,active;
select c.relname,c.relrowsecurity,c.relforcerowsecurity,pg_get_userbyid(c.relowner) as owner,
 has_table_privilege('authenticated',c.oid,'SELECT') as client_select,
 has_table_privilege('authenticated',c.oid,'INSERT') as client_insert,
 has_table_privilege('authenticated',c.oid,'UPDATE') as client_update,
 has_table_privilege('anon',c.oid,'SELECT') as anon_select,
 pg_has_role('authenticated',c.relowner,'USAGE') as client_inherits_owner
from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ('profiles','departments','catalog_items','work_records','record_audit');
select tablename,policyname,permissive,roles,cmd,qual,with_check from pg_policies
where schemaname='public' and tablename in ('profiles','departments','catalog_items','work_records','record_audit') order by tablename,policyname;
select t.tgrelid::regclass as table_name,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid,true) as definition
from pg_trigger t where t.tgrelid in ('public.work_records'::regclass,'public.record_audit'::regclass) and not t.tgisinternal;
select p.oid::regprocedure as signature,pg_get_userbyid(p.proowner) as owner,p.prosecdef,p.proconfig,
 has_function_privilege('authenticated',p.oid,'EXECUTE') as client_execute
from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='tareo_private';
select n.nspname,p.oid::regprocedure as privileged_function,p.prosecdef
from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','tareo_private') and p.prosecdef;
select c.relname,pg_get_userbyid(c.relowner) as owner,c.reloptions from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('v','m');
select to_regprocedure('public.admin_list_users()') is not null as administration_rpc_installed,
 exists(select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='revision') as administration_columns_installed;
commit;
