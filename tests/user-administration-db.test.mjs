import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {installTareoPrivateSchema} from './fixtures/tareo-private-schema.mjs';

// Real PostgreSQL semantics in memory. No Supabase credentials or network calls.
const db=new PGlite();
const uid=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const admin=uid(1),admin2=uid(2),supervisor=uid(3),other=uid(4),manager=uid(5),pending=uid(6),rejected=uid(7),unverified=uid(8),dept=uid(101),otherDept=uid(102);
let authRole='authenticated';
async function asUser(id,sql,params=[]){
 await db.exec(`reset role;set role ${authRole};`);
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id||'']);
 return db.query(sql,params);
}
async function asOwner(sql,params=[]){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub','',false)");return db.query(sql,params)}
async function profile(id){return (await asOwner('select * from public.profiles where id=$1',[id])).rows[0]}
async function decide(actor,target,action,role='supervisor',department=dept,reason=null,revision){
 const current=await profile(target);if(revision===undefined)revision=current.revision;
 return asUser(actor,'select * from public.admin_manage_user($1,$2,$3,$4,$5,$6,$7,$8)',[target,action,role,department,reason,revision,current.full_name,current.dni]);
}
before(async()=>{
 await db.exec(`
  create role anon;create role authenticated;create role service_role bypassrls;
  create schema auth;grant usage on schema auth to anon,authenticated;
  create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}'::jsonb,email_confirmed_at timestamptz);
  create table auth.identities(user_id uuid references auth.users(id),provider text);
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  grant execute on function auth.uid() to public;
 `);
 await installTareoPrivateSchema(db);
 await db.exec('grant select,insert,update,delete on all tables in schema public to authenticated;grant usage on all sequences in schema public to authenticated;');
 for(const [id,name] of [[admin,'Admin A'],[admin2,'Admin B'],[supervisor,'Supervisor A'],[other,'Supervisor B'],[manager,'Jefe A'],[pending,'Solicitud A'],[rejected,'Solicitud B'],[unverified,'Identidad sin verificar']]){
  await db.query('insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at) values($1,$2,$3,$4)',[id,`${id.slice(-2)}@example.invalid`,{full_name:name,role:'admin'},id===unverified?null:new Date().toISOString()]);
  if(id!==unverified)await db.query("insert into auth.identities(user_id,provider) values($1,'google')",[id]);
 }
 await db.query('insert into public.departments(id,name) values($1,$2),($3,$4)',[dept,'Área A',otherDept,'Área B']);
 await db.query("update public.profiles set role=case when id in ($1,$2) then 'admin' when id=$3 then 'jefe' else 'supervisor' end,active=id in($1,$2,$3,$4,$5),department_id=case when id=$5 then $7::uuid else $6::uuid end",[admin,admin2,manager,supervisor,other,dept,otherDept]);
 const migration=await fs.readFile(new URL('../supabase/migrations/20261112214849_user_administration.sql',import.meta.url),'utf8');
 await db.exec(migration);
 for(const owner of [supervisor,other]){
  const department=owner===supervisor?dept:otherDept;
  await asUser(owner,"insert into public.work_records(owner_id,department_id,kind,work_date,task_detail) values($1,$2,'tareo','2026-11-12','Registro sintético')",[owner,department]);
 }
});
after(async()=>{await db.close()});

test('el correo o user_metadata no crean administradores; perfiles nuevos quedan pendientes',async()=>{
 const row=await profile(pending);assert.equal(row.role,'supervisor');assert.equal(row.active,false);assert.equal(row.approval_status,'pending');assert.equal(row.approved_at,null);
});
test('solo administradores activos listan todas las solicitudes',async()=>{
 assert.equal((await asUser(admin,'select * from public.admin_list_users()')).rows.length,8);
 for(const user of [supervisor,manager,pending])await assert.rejects(asUser(user,'select * from public.admin_list_users()'),{code:'42501'});
});
test('supervisor, jefe, pendiente y anónimo no pueden aprobar ni escalar permisos',async()=>{
 for(const user of [supervisor,manager,pending])await assert.rejects(decide(user,pending,'approve'),{code:'42501'});
 authRole='anon';await assert.rejects(asUser(null,'select * from public.admin_list_users()'),{code:'42501'});await assert.rejects(asUser(null,"select * from public.admin_manage_user($1,$2,$3,$4,null,0,'Prueba',null)",[pending,'approve','supervisor',dept]),{code:'42501'});authRole='authenticated';
});
test('ningún cliente, incluido un administrador, puede escribir directamente profiles',async()=>{
 for(const user of [admin,supervisor,manager]){
  await assert.rejects(asUser(user,"update public.profiles set role='admin' where id=$1",[supervisor]),{code:'42501'});
  await assert.rejects(asUser(user,'delete from public.profiles where id=$1',[supervisor]),{code:'42501'});
 }
});
test('aprobar exige departamento y una identidad Google verificada',async()=>{
 await assert.rejects(decide(admin,pending,'approve','supervisor',null),{code:'22023'});
 await assert.rejects(decide(admin,unverified,'approve'),{code:'22023'});
 await assert.rejects(decide(admin,pending,'approve','admin'),{code:'22023'});
});
test('aprobar asigna rol y área y registra actor, fecha y cambios atómicamente',async()=>{
 const result=await decide(admin,pending,'approve','jefe',dept,'Solicitud validada');const saved=result.rows[0];
 assert.equal(saved.role,'jefe');assert.equal(saved.active,true);assert.equal(saved.approval_status,'approved');assert.equal(saved.approved_by,admin);assert.ok(saved.approved_at);
 const events=(await asUser(admin,'select * from public.user_approval_audit where target_id=$1',[pending])).rows;
 assert.equal(events.length,1);assert.equal(events[0].actor_id,admin);assert.equal(events[0].action,'approve');assert.equal(events[0].reason,'Solicitud validada');assert.equal(events[0].previous_data.active,false);assert.equal(events[0].new_data.role,'jefe');
});
test('revisiones obsoletas y fallos no producen auditoría ni actualizaciones parciales',async()=>{
 const current=await profile(pending);const count=(await asOwner('select count(*)::int n from public.user_approval_audit')).rows[0].n;
 await assert.rejects(decide(admin,pending,'update','supervisor',dept,null,current.revision-1),{code:'40001'});
 assert.equal((await profile(pending)).role,'jefe');assert.equal((await asOwner('select count(*)::int n from public.user_approval_audit')).rows[0].n,count);
});
test('rechazo requiere motivo, conserva el perfil y deniega acceso operativo',async()=>{
 await assert.rejects(decide(admin,rejected,'reject'),{code:'22023'});
 await decide(admin,rejected,'reject','supervisor',dept,'Solicitud no autorizada');
 assert.equal((await profile(rejected)).approval_status,'rejected');assert.equal((await asUser(rejected,'select * from public.work_records')).rows.length,0);
});
test('departamentos y propiedad siguen protegidos por las políticas existentes',async()=>{
 const mine=await asUser(supervisor,'select * from public.work_records');assert.equal(mine.rows.length,1);assert.equal(mine.rows[0].owner_id,supervisor);
 const team=await asUser(manager,'select * from public.work_records');assert.equal(team.rows.length,1);assert.equal(team.rows[0].department_id,dept);
 const ownProfile=await asUser(supervisor,'select * from public.profiles');assert.equal(ownProfile.rows.length,1);assert.equal(ownProfile.rows[0].id,supervisor);
});
test('una cuenta desactivada pierde lectura, escritura e historial con el mismo JWT',async()=>{
 await decide(admin,supervisor,'disable','supervisor',dept,'Acceso suspendido');
 assert.equal((await profile(supervisor)).active,false);
 for(const table of ['work_records','departments','catalog_items','record_audit','user_approval_audit'])assert.equal((await asUser(supervisor,`select * from public.${table}`)).rows.length,0,table);
 await assert.rejects(asUser(supervisor,"insert into public.work_records(owner_id,department_id,kind,work_date,task_detail) values($1,$2,'tareo','2026-11-12','No permitido')",[supervisor,dept]),error=>['42501','P0001'].includes(error.code));
 assert.equal((await asUser(supervisor,'select * from public.profiles')).rows.length,1);
});
test('el administrador no cambia su propio rol ni acceso',async()=>{
 await assert.rejects(decide(admin,admin,'disable','admin',null,'Auto suspensión'),{code:'42501'});
 await assert.rejects(decide(admin,admin,'update','supervisor'),{code:'42501'});
});
test('un administrador revocado pierde inmediatamente la capacidad de gestionar',async()=>{
 await decide(admin,admin2,'disable','admin',dept,'Suspensión de prueba');
 await assert.rejects(decide(admin2,rejected,'approve'),{code:'42501'});
 await assert.rejects(asUser(admin2,'select * from public.admin_list_users()'),{code:'42501'});
 assert.equal((await asUser(admin2,'select * from public.user_approval_audit')).rows.length,0);
});
test('el último administrador no puede eliminarse o desactivarse ni en SQL privilegiado',async()=>{
 await assert.rejects(asOwner('delete from public.profiles where id=$1',[admin]),{code:'23514'});
 await assert.rejects(asOwner("update public.profiles set active=false,approval_status='disabled' where id=$1",[admin]),{code:'23514'});
 assert.equal((await profile(admin)).active,true);
});
test('historial protegido: no lectura no administrativa ni edición, ni siquiera accidental',async()=>{
 assert.equal((await asUser(manager,'select * from public.user_approval_audit')).rows.length,0);
 await assert.rejects(asUser(admin,"update public.user_approval_audit set reason='Cambiar evidencia'"),{code:'42501'});
 await assert.rejects(asOwner('delete from public.user_approval_audit'),{code:'42501'});
});
