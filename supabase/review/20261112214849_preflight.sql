-- READ ONLY. Run in SQL Editor for project lzinqccixnlxjyghozyf.
-- Returns metadata and booleans for the one administrator specified by the user.
-- Does not return password hashes, API keys, JWTs, Auth tokens or operational rows.
begin transaction isolation level repeatable read read only;
set local statement_timeout='30s';

select jsonb_pretty(jsonb_build_object(
 'database',current_database(),'operator',current_user,'postgres_version',current_setting('server_version'),
 'tables',(
  select jsonb_agg(jsonb_build_object('schema',n.nspname,'table',c.relname,'owner',pg_get_userbyid(c.relowner),'kind',c.relkind,'rls',c.relrowsecurity,'force_rls',c.relforcerowsecurity,'acl',c.relacl::text) order by n.nspname,c.relname)
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where (n.nspname='public' and c.relname in ('departments','profiles','catalog_items','work_records','record_audit','user_approval_audit')) or n.nspname='tareo360_user_admin'
 ),
 'columns',(
  select jsonb_agg(jsonb_build_object('table',c.relname,'column',a.attname,'type',format_type(a.atttypid,a.atttypmod),'not_null',a.attnotnull,'default',pg_get_expr(d.adbin,d.adrelid),'column_acl',a.attacl::text) order by c.relname,a.attnum)
  from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace
  left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum
  where n.nspname='public' and c.relname in ('departments','profiles','catalog_items','work_records','record_audit','user_approval_audit') and a.attnum>0 and not a.attisdropped
 ),
 'constraints',(
  select jsonb_agg(jsonb_build_object('table',conrelid::regclass::text,'name',conname,'type',contype,'definition',pg_get_constraintdef(oid,true)) order by conrelid::regclass::text,conname)
  from pg_constraint where conrelid in (select c.oid from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname in ('departments','profiles','catalog_items','work_records','record_audit','user_approval_audit'))
 ),
 'policies',(
  select jsonb_agg(to_jsonb(p) order by p.tablename,p.policyname) from pg_policies p
  where p.schemaname='public' and p.tablename in ('departments','profiles','catalog_items','work_records','record_audit','user_approval_audit')
 ),
 'triggers',(
  select jsonb_agg(jsonb_build_object('table',t.tgrelid::regclass::text,'name',t.tgname,'enabled',t.tgenabled,'function',t.tgfoid::regprocedure::text,'definition',pg_get_triggerdef(t.oid,true)) order by t.tgrelid::regclass::text,t.tgname)
  from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace
  where not t.tgisinternal and ((n.nspname='public' and c.relname in ('departments','profiles','catalog_items','work_records','record_audit')) or (n.nspname='auth' and c.relname='users'))
 ),
 'functions',(
  select jsonb_agg(jsonb_build_object('oid',p.oid,'signature',p.oid::regprocedure::text,'owner',pg_get_userbyid(p.proowner),'security_definer',p.prosecdef,'settings',p.proconfig,'acl',p.proacl::text,'definition',pg_get_functiondef(p.oid)) order by p.oid::regprocedure::text)
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where p.prokind='f' and (n.nspname in ('tareo_private','tareo360_user_admin') or (n.nspname='public' and (p.prosecdef or p.proname in ('is_admin','is_active','is_manager_of','create_pending_profile','touch_updated_at','admin_list_users','admin_manage_user'))))
 ),
 'canonical_helper_schema',(
  select jsonb_build_object('name',n.nspname,'owner',pg_get_userbyid(n.nspowner),'acl',n.nspacl::text,
   'authenticated_usage',has_schema_privilege('authenticated',n.oid,'USAGE'),
   'authenticated_create',has_schema_privilege('authenticated',n.oid,'CREATE'),
   'anon_usage',has_schema_privilege('anon',n.oid,'USAGE'))
  from pg_namespace n where n.nspname='tareo_private'
 ),
 'timestamp_guard_diagnostic',(
  select jsonb_build_object('signature',p.oid::regprocedure::text,'owner',pg_get_userbyid(p.proowner),
   'security_invoker',not p.prosecdef,'returns_trigger',p.prorettype='trigger'::regtype and not p.proretset,
   'empty_search_path','search_path=""'=any(coalesce(p.proconfig,array[]::text[])),
   'normalized_body',lower(regexp_replace(p.prosrc,'\s','','g')),
   'body_matches_guard',lower(regexp_replace(p.prosrc,'\s','','g'))='beginnew.updated_at=now();returnnew;end;',
   'profiles_timestamp_binding_matches',exists(select 1 from pg_trigger t where t.tgrelid='public.profiles'::regclass and not t.tgisinternal and t.tgname='profiles_timestamp' and t.tgfoid=p.oid and t.tgenabled='O' and t.tgtype=19 and t.tgqual is null and t.tgnargs=0))
  from pg_proc p where p.oid=to_regprocedure('tareo_private.touch_updated_at()')
 ),
 'policy_helper_dependencies',(
  select jsonb_agg(jsonb_build_object('table',pol.polrelid::regclass::text,'policy',pol.polname,'function_oid',f.oid,'function',f.oid::regprocedure::text,'schema',n.nspname) order by pol.polrelid::regclass::text,pol.polname,f.oid)
  from pg_depend d join pg_policy pol on d.classid='pg_policy'::regclass and d.objid=pol.oid
  join pg_proc f on d.refclassid='pg_proc'::regclass and d.refobjid=f.oid join pg_namespace n on n.oid=f.pronamespace
  where pol.polrelid in ('public.profiles'::regclass,'public.departments'::regclass,'public.catalog_items'::regclass,'public.work_records'::regclass,'public.record_audit'::regclass)
   and f.proname in ('is_admin','is_active','is_manager_of')
 ),
 'canonical_helper_dependents',(
  select jsonb_agg(jsonb_build_object('function',f.oid::regprocedure::text,'dependent',pg_describe_object(d.classid,d.objid,d.objsubid),'dependency_type',d.deptype) order by f.oid,d.classid,d.objid)
  from pg_depend d join pg_proc f on d.refclassid='pg_proc'::regclass and d.refobjid=f.oid join pg_namespace n on n.oid=f.pronamespace
  where n.nspname='tareo_private' and f.proname in ('is_admin','is_active','is_manager_of','touch_updated_at','create_pending_profile')
 ),
 'views',(
  select jsonb_agg(jsonb_build_object('schema',n.nspname,'view',c.relname,'owner',pg_get_userbyid(c.relowner),'options',c.reloptions,'acl',c.relacl::text,'definition',pg_get_viewdef(c.oid,true)) order by c.relname)
  from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('v','m')
 ),
 'indexes',(
  select jsonb_agg(to_jsonb(i) order by i.tablename,i.indexname) from pg_indexes i
  where i.schemaname='public' and i.tablename in ('profiles','departments','work_records','record_audit','user_approval_audit')
 ),
 'client_roles',(
  select jsonb_agg(jsonb_build_object('name',rolname,'superuser',rolsuper,'bypass_rls',rolbypassrls,'inherit',rolinherit) order by rolname)
  from pg_roles where rolname in ('anon','authenticated','authenticator','service_role',current_user)
 ),
 'role_memberships',(
  select jsonb_agg(jsonb_build_object('role',r.rolname,'member',u.rolname) order by r.rolname,u.rolname)
  from pg_auth_members m join pg_roles r on r.oid=m.roleid join pg_roles u on u.oid=m.member
  where u.rolname in ('anon','authenticated','authenticator','service_role') or r.rolname in ('anon','authenticated')
 ),
 'api_schemas_db_settings',(
  select jsonb_agg(s.setting) from pg_db_role_setting d cross join lateral unnest(d.setconfig) s(setting) where s.setting like 'pgrst.db_schemas=%'
 ),
 'new_schema_already_exists',exists(select 1 from pg_namespace where nspname='tareo360_user_admin')
)) as schema_review;

-- Existing administrator: read only, never promotes anyone by email.
select p.id,p.role,p.active,
 exists(select 1 from auth.users u where u.id=p.id and u.email_confirmed_at is not null) as email_confirmed,
 exists(select 1 from auth.users u where u.id=p.id and u.last_sign_in_at is not null) as has_signed_in,
 exists(select 1 from auth.identities i where i.user_id=p.id and i.provider='google') as has_google_identity
from public.profiles p where lower(p.email)='ing.cocsa@gmail.com';
select count(*) as active_admin_count from public.profiles where role='admin' and active;

-- Fingerprints only; no operational rows are returned. Save the results privately.
select 'departments' as table_name,count(*) as row_count,md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' order by t.id),'')) as content_fingerprint from public.departments t
union all select 'catalog_items',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' order by t.id),'')) from public.catalog_items t
union all select 'work_records',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' order by t.id),'')) from public.work_records t
union all select 'record_audit',count(*),md5(coalesce(string_agg(md5(to_jsonb(t)::text),'' order by t.id),'')) from public.record_audit t;
commit;
