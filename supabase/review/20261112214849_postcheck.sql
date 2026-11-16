-- READ ONLY. Run only AFTER a separately authorized migration application.
begin transaction isolation level repeatable read read only;
set local statement_timeout='30s';

select id,role,active,approval_status,approved_at,approved_by,revision
from public.profiles where lower(email)='ing.cocsa@gmail.com';
select count(*) as active_admin_count from public.profiles where role='admin' and active and approval_status='approved';
select count(*) as invalid_states from public.profiles
where active is distinct from (approval_status='approved') or approval_status not in ('pending','approved','rejected','disabled');

select c.relname,c.relrowsecurity,c.relforcerowsecurity,pg_get_userbyid(c.relowner) as owner
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='public' and c.relname in ('profiles','departments','catalog_items','work_records','record_audit','user_approval_audit');
select tablename,policyname,permissive,roles,cmd,qual,with_check from pg_policies
where schemaname='public' and tablename in ('profiles','departments','catalog_items','work_records','record_audit','user_approval_audit') order by tablename,policyname;

select p.oid::regprocedure as signature,pg_get_userbyid(p.proowner) as owner,p.prosecdef,p.proconfig,
 has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
 has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname in ('tareo_private','tareo360_user_admin') or (n.nspname='public' and p.proname in ('is_admin','is_active','is_manager_of','admin_list_users','admin_manage_user'))
order by p.oid::regprocedure::text;
select has_schema_privilege('authenticated','tareo360_user_admin','USAGE') as authenticated_usage,
 has_schema_privilege('authenticated','tareo360_user_admin','CREATE') as authenticated_create,
 has_schema_privilege('anon','tareo360_user_admin','USAGE') as anon_usage,
 has_table_privilege('authenticated','tareo360_user_admin.user_administration_lock','UPDATE') as client_can_change_lock;
select has_table_privilege('authenticated','public.profiles','UPDATE') as profiles_table_update,
 has_table_privilege('authenticated','public.user_approval_audit','INSERT') as audit_insert,
 has_table_privilege('authenticated','public.user_approval_audit','UPDATE') as audit_update,
 has_table_privilege('authenticated','public.user_approval_audit','DELETE') as audit_delete,
 has_table_privilege('authenticated','public.user_approval_audit','TRUNCATE') as audit_truncate;
select has_sequence_privilege('authenticated',pg_get_serial_sequence('public.user_approval_audit','id'),'USAGE') as audit_sequence_usage,
 has_sequence_privilege('authenticated',pg_get_serial_sequence('public.user_approval_audit','id'),'UPDATE') as audit_sequence_update;
select tgname,tgenabled from pg_trigger where tgrelid='public.profiles'::regclass and not tgisinternal order by tgname;

-- Compare exactly with preflight under a write-free maintenance window.
select 'departments' as table_name,count(*) as row_count,md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' order by t.id),'')) as content_fingerprint from public.departments t
union all select 'catalog_items',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' order by t.id),'')) from public.catalog_items t
union all select 'work_records',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' order by t.id),'')) from public.work_records t
union all select 'record_audit',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' order by t.id),'')) from public.record_audit t;
commit;
