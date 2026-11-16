import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createReviewFixture,reviewId as id,reviewOwner as owner,reviewUser as user} from './fixtures/migration-review-db.mjs';

const migration=await fs.readFile(new URL('../supabase/migrations/20261112214849_user_administration.sql',import.meta.url),'utf8');
let db,beforeProfiles,beforeOperational,beforeHelpers,beforePolicyBindings;
async function operational(database){const rows={};for(const name of ['departments','catalog_items','work_records','record_audit'])rows[name]=(await owner(database,`select to_jsonb(t) as row from public.${name} t order by id`)).rows;return rows}
async function helpers(database){return (await owner(database,"select p.oid,pg_get_functiondef(p.oid) as definition,p.proowner,p.proacl::text,p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='tareo_private' order by p.oid")).rows}
async function policyBindings(database){return (await owner(database,`select pol.oid,pol.polname,pol.polrelid,d.refobjid as function_oid from pg_policy pol join pg_depend d on d.classid='pg_policy'::regclass and d.objid=pol.oid join pg_proc f on d.refclassid='pg_proc'::regclass and f.oid=d.refobjid join pg_namespace n on n.oid=f.pronamespace where n.nspname='tareo_private' and pol.polname<>'profiles_admin_update' order by pol.oid,d.refobjid`)).rows}
before(async()=>{
 db=await createReviewFixture();beforeProfiles=(await owner(db,'select to_jsonb(p) as row from public.profiles p order by id')).rows;
 beforeOperational=await operational(db);beforeHelpers=await helpers(db);beforePolicyBindings=await policyBindings(db);await db.exec(migration);
});
after(async()=>{await db?.close()});

test('la migración conserva todos los campos históricos y ambos administradores',async()=>{
 const after=(await owner(db,"select to_jsonb(p)-array['approval_status','approved_at','approved_by','revision'] as row from public.profiles p order by id")).rows;
 assert.deepEqual(after,beforeProfiles);
 const admin=(await owner(db,"select role,active,approval_status,approved_at,approved_by from public.profiles where email='fixture1@example.invalid'")).rows[0];
 assert.deepEqual(admin,{role:'admin',active:true,approval_status:'approved',approved_at:null,approved_by:null});
});
test('departamentos, catálogos, registros operativos y record_audit quedan idénticos',async()=>{
 assert.deepEqual(await operational(db),beforeOperational);
 assert.equal((await owner(db,'select count(*)::int n from public.user_approval_audit')).rows[0].n,0);
 assert.equal((await owner(db,"select tgenabled from pg_trigger where tgrelid='public.profiles'::regclass and tgname='profiles_timestamp'")).rows[0].tgenabled,'O');
});
test('la política restrictiva bloquea permisos heredados y políticas permisivas antiguas',async()=>{
 assert.equal((await owner(db,"select has_column_privilege('authenticated','public.profiles','role','UPDATE') as allowed")).rows[0].allowed,true);
 const result=await user(db,id(3),"update public.profiles set role='admin' where id=$1 returning role",[id(3)]);
 assert.equal(result.rows.length,0);assert.equal((await owner(db,'select role from public.profiles where id=$1',[id(3)])).rows[0].role,'supervisor');
});
test('la política restrictiva anónima bloquea una política SELECT permisiva heredada',async()=>{
 assert.equal((await user(db,null,'select * from public.work_records',[],'anon')).rows.length,0);
});
test('los administradores conservados pueden usar la RPC a pesar del bloqueo de UPDATE directo',async()=>{
 const result=await user(db,id(1),"select * from public.admin_manage_user($1,'approve','supervisor',$2,'Revisión de solicitud',0,'Persona sintética 4',null)",[id(4),id(101)]);
 assert.equal(result.rows[0].active,true);assert.equal(result.rows[0].approved_by,id(1));
});
test('el SQL de inventario es ejecutable y termina sin dejar una transacción abierta',async()=>{
 await owner(db,'select 1');const sql=await fs.readFile(new URL('../supabase/review/20261112214849_preflight.sql',import.meta.url),'utf8');
 const result=await db.exec(sql);const inventory=JSON.parse(result.find(r=>r.fields.some(f=>f.name==='schema_review')).rows[0].schema_review);
 assert.equal(inventory.canonical_helper_schema.name,'tareo_private');assert.equal(inventory.functions.filter(f=>f.signature.startsWith('tareo_private.')).length,5);assert.ok(inventory.policy_helper_dependencies.every(d=>d.schema==='tareo_private'));
 assert.equal(inventory.timestamp_guard_diagnostic.body_matches_guard,true);assert.equal(inventory.timestamp_guard_diagnostic.security_invoker,true);assert.equal(inventory.timestamp_guard_diagnostic.profiles_timestamp_binding_matches,true);
 assert.equal((await owner(db,'select 1 as ok')).rows[0].ok,1);
});
test('el SQL posterior comprueba permisos y las ACL predeterminadas no abren esquema ni secuencia',async()=>{
 await owner(db,'select 1');const sql=await fs.readFile(new URL('../supabase/review/20261112214849_postcheck.sql',import.meta.url),'utf8');
 const results=await db.exec(sql);
 const schema=results.find(r=>r.fields.some(f=>f.name==='authenticated_create')).rows[0];assert.equal(schema.authenticated_create,false);assert.equal(schema.authenticated_usage,true);assert.equal(schema.anon_usage,false);assert.equal(schema.client_can_change_lock,false);
 const sequence=results.find(r=>r.fields.some(f=>f.name==='audit_sequence_update')).rows[0];assert.equal(sequence.audit_sequence_update,false);assert.equal(sequence.audit_sequence_usage,false);
});
test('la reejecución falla antes de cambiar objetos o perfiles',async()=>{
 await owner(db,'select 1');const before=(await db.query('select to_jsonb(p) as row from public.profiles p order by id')).rows;
 await assert.rejects(db.exec(migration),{code:'55000'});await db.exec('rollback');
 assert.deepEqual((await owner(db,'select to_jsonb(p) as row from public.profiles p order by id')).rows,before);
});
test('preflight aborta por RLS deshabilitada y por trigger no revisado, sin DDL parcial',async()=>{
 const fixture=await createReviewFixture();try{
  await fixture.exec('alter table public.work_records disable row level security');
  await assert.rejects(fixture.exec(migration),{code:'55000'});await fixture.exec('rollback');
  assert.equal((await owner(fixture,"select to_regnamespace('tareo360_user_admin') is null as absent")).rows[0].absent,true);
  await fixture.exec(`alter table public.work_records enable row level security;
   create function public.unreviewed_profile_trigger() returns trigger language plpgsql as $$begin return new;end;$$;
   create trigger unknown_profile_trigger before update on public.profiles for each row execute function public.unreviewed_profile_trigger();`);
  await assert.rejects(fixture.exec(migration),{code:'55000'});await fixture.exec('rollback');
  assert.equal((await owner(fixture,"select count(*)::int n from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='approval_status'")).rows[0].n,0);
 }finally{await fixture.close()}
});

test('las cinco funciones canónicas mantienen OID, cuerpo, propietario y ACL sin copias en public',async()=>{
 assert.equal(beforeHelpers.length,5);assert.deepEqual(await helpers(db),beforeHelpers);
 assert.equal((await owner(db,"select count(*)::int n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('is_admin','is_active','is_manager_of','touch_updated_at','create_pending_profile')")).rows[0].n,0);
 assert.equal((await owner(db,"select tgfoid=to_regprocedure('tareo_private.touch_updated_at()') as canonical from pg_trigger where tgrelid='public.profiles'::regclass and tgname='profiles_timestamp'")).rows[0].canonical,true);
});
test('las políticas anteriores conservan exactamente sus dependencias de tareo_private',async()=>{
 const bindings=await policyBindings(db),existing=new Set(beforePolicyBindings.map(p=>p.oid));
 assert.ok(beforePolicyBindings.length>0);assert.deepEqual(bindings.filter(p=>existing.has(p.oid)),beforePolicyBindings);
 assert.ok(bindings.filter(p=>!existing.has(p.oid)).every(p=>beforeHelpers.some(f=>f.oid===p.function_oid)));
});
test('create_pending_profile privado sigue creando perfiles pendientes sin aceptar roles de metadata',async()=>{
 await owner(db,'insert into auth.users values($1,$2,$3,now(),now())',[id(9),'nuevo@example.invalid',{full_name:'Alta sintética',role:'admin',active:true}]);
 const row=(await owner(db,'select role,active,approval_status,revision from public.profiles where id=$1',[id(9)])).rows[0];
 assert.deepEqual(row,{role:'supervisor',active:false,approval_status:'pending',revision:0});
});
test('is_manager_of no requiere inventar ni renombrar su argumento real',async()=>{
 const fixture=await createReviewFixture({managerArgument:'department_to_check'});try{
  const original=await helpers(fixture);await fixture.exec(migration);assert.deepEqual(await helpers(fixture),original);
  assert.equal((await owner(fixture,"select proargnames[1] as name from pg_proc where oid=to_regprocedure('tareo_private.is_manager_of(uuid)')")).rows[0].name,'department_to_check');
 }finally{await fixture.close()}
});
test('preflight falla cerrado ante helper ausente, duplicado, sin seguridad o dependencia de otra familia',async()=>{
 const fixture=await createReviewFixture();
 const rejected=async()=>{await assert.rejects(fixture.exec(migration),{code:'55000'});await fixture.exec('rollback');assert.equal((await owner(fixture,"select to_regnamespace('tareo360_user_admin') is null as absent")).rows[0].absent,true)};
 try{
  await fixture.exec('alter function tareo_private.is_admin() rename to renamed_admin');await rejected();await fixture.exec('alter function tareo_private.renamed_admin() rename to is_admin');
  await fixture.exec("create function public.is_admin() returns boolean language sql as $$select true$$");await rejected();await fixture.exec('drop function public.is_admin()');
  await fixture.exec('alter function tareo_private.is_admin() security invoker');await rejected();await fixture.exec('alter function tareo_private.is_admin() security definer');
  await fixture.exec('alter function tareo_private.is_admin() reset search_path');await rejected();await fixture.exec("alter function tareo_private.is_admin() set search_path=''");
  await fixture.exec("create schema other_authorization;create function other_authorization.is_active() returns boolean language sql stable security definer set search_path='' as $$select true$$;create policy unexpected_authorization on public.work_records for select to authenticated using(other_authorization.is_active());");await rejected();
 }finally{await fixture.close()}
});
test('una definición de timestamp distinta requiere revisión y no se sustituye silenciosamente',async()=>{
 const fixture=await createReviewFixture();try{
  const originalRows=(await owner(fixture,'select to_jsonb(p) as row from public.profiles p order by id')).rows;
  // Deliberately different SYNTHETIC body; not a claimed hosted definition.
  await fixture.exec("create or replace function tareo_private.touch_updated_at() returns trigger language plpgsql set search_path='' as $$begin new.updated_at=clock_timestamp();return new;end;$$");
  const changedBody=(await owner(fixture,"select pg_get_functiondef('tareo_private.touch_updated_at()'::regprocedure) as body")).rows[0].body;
  await assert.rejects(fixture.exec(migration),{code:'55000'});await fixture.exec('rollback');
  assert.deepEqual((await owner(fixture,'select to_jsonb(p) as row from public.profiles p order by id')).rows,originalRows);
  assert.equal((await owner(fixture,"select pg_get_functiondef('tareo_private.touch_updated_at()'::regprocedure) as body")).rows[0].body,changedBody);
 }finally{await fixture.close()}
});
test('las nuevas RPC y auditoría además verifican el perfil real si el helper heredado es demasiado amplio',async()=>{
 const fixture=await createReviewFixture();try{
  // Deliberately unsafe SYNTHETIC legacy definition, never a claimed real body.
  await fixture.exec("create or replace function tareo_private.is_admin() returns boolean language sql stable security definer set search_path='' as $$select true$$");
  const definition=(await owner(fixture,"select pg_get_functiondef('tareo_private.is_admin()'::regprocedure) as body")).rows[0].body;
  await fixture.exec(migration);
  await assert.rejects(user(fixture,id(3),'select * from public.admin_list_users()'),{code:'42501'});
  await assert.rejects(user(fixture,id(3),"select * from public.admin_manage_user($1,'approve','supervisor',$2,'No permitido',0,'Usuario sintético',null)",[id(4),id(101)]),{code:'42501'});
  await user(fixture,id(1),"select * from public.admin_manage_user($1,'approve','supervisor',$2,'Validado',0,'Persona sintética 4',null)",[id(4),id(101)]);
  assert.equal((await user(fixture,id(3),'select * from public.user_approval_audit')).rows.length,0);
  assert.equal((await user(fixture,id(1),'select * from public.user_approval_audit')).rows.length,1);
  assert.equal((await owner(fixture,"select pg_get_functiondef('tareo_private.is_admin()'::regprocedure) as body")).rows[0].body,definition);
 }finally{await fixture.close()}
});
test('touch_updated_at INVOKER con mayúsculas y espacios conserva la comparación estricta',async()=>{
 const fixture=await createReviewFixture();try{
  await fixture.exec(`create or replace function tareo_private.touch_updated_at() returns trigger language plpgsql security invoker set search_path='' as $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$`);
  const before=await helpers(fixture);await fixture.exec(migration);assert.deepEqual(await helpers(fixture),before);
 }finally{await fixture.close()}
});
test('un timestamp convertido a SECURITY DEFINER se rechaza sin cambiar su definición',async()=>{
 const fixture=await createReviewFixture();try{
  await fixture.exec('alter function tareo_private.touch_updated_at() security definer');
  const before=await helpers(fixture);await assert.rejects(fixture.exec(migration),{code:'55000'});await fixture.exec('rollback');
  assert.deepEqual(await helpers(fixture),before);
  assert.equal((await owner(fixture,"select to_regnamespace('tareo360_user_admin') is null as absent")).rows[0].absent,true);
 }finally{await fixture.close()}
});
