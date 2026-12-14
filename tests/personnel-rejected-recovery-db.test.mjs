import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createReviewFixture,reviewId,reviewOwner,reviewUser} from './fixtures/migration-review-db.mjs';

let db;
const admin=reviewId(1),department=reviewId(101);
async function addGoogleUser(n){
 const id=reviewId(n),email=`fixture${n}@example.invalid`;
 await reviewOwner(db,'insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at,last_sign_in_at) values($1,$2,$3,$4,now())',[id,email,{full_name:'Nombre de Google sin autoridad'},new Date().toISOString()]);
 await reviewOwner(db,"insert into auth.identities(user_id,provider,identity_data) values($1,'google',$2)",[id,{email,email_verified:true}]);
 return {id,email};
}

before(async()=>{
 db=await createReviewFixture();
 await reviewOwner(db,"alter table auth.identities add column identity_data jsonb not null default '{}'::jsonb");
 await reviewOwner(db,"update auth.identities i set identity_data=jsonb_build_object('email',u.email,'email_verified',true) from auth.users u where u.id=i.user_id");
 const administration=await fs.readFile(new URL('../supabase/migrations/20261112214849_user_administration.sql',import.meta.url),'utf8');
 await db.exec(administration);
 const personnel=await fs.readFile(new URL('../supabase/migrations/20261113162103_personnel_directory.sql',import.meta.url),'utf8');
 await db.exec(personnel);
 await reviewOwner(db,'create table if not exists public.team_assignments(supervisor_id uuid,chief_id uuid,valid_from date,valid_until date)');
 await reviewOwner(db,'alter table public.profiles add column if not exists section_id uuid');
 await reviewOwner(db,'alter table public.personnel_directory add column if not exists section_id uuid');
 const recovery=await fs.readFile(new URL('../supabase/migrations/20261206205950_recover_rejected_accounts_via_personnel.sql',import.meta.url),'utf8');
 await db.exec(recovery);
 const unified=await fs.readFile(new URL('../supabase/migrations/20261206213000_unify_user_personnel_management.sql',import.meta.url),'utf8');
 await db.exec(unified);
 const adminRole=await fs.readFile(new URL('../supabase/migrations/20261214120000_allow_admin_role_assignment_from_user_review.sql',import.meta.url),'utf8');
 await db.exec(adminRole);
});
after(async()=>{if(db)await db.close()});

test('recupera la misma cuenta rechazada al vincular una ficha oficial, sin mover registros',async()=>{
 const rejected=await addGoogleUser(16);
 await reviewOwner(db,"update public.profiles set full_name='Jose Garcia',role='supervisor',active=false,approval_status='rejected',department_id=$2 where id=$1",[rejected.id,department]);
 const official={
  personnel_code:'SUP-RECOVER',given_names:'JOSE',paternal_surname:'GARCIA',maternal_surname:'ROJAS',
  job_title:'Supervisor de prueba',authorized_role:'supervisor',department_id:department,
  authorized_email:rejected.email,employment_status:'active'
 };
 await reviewUser(db,admin,'select public.admin_import_personnel($1::jsonb)',[JSON.stringify([official])]);
 const person=(await reviewOwner(db,"select * from public.personnel_directory where personnel_code='SUP-RECOVER'")).rows[0];
 const recordsBefore=(await reviewOwner(db,'select id,owner_id,department_id,task_detail from public.work_records order by id')).rows;

 await reviewUser(db,admin,'select public.admin_attach_existing_personnel($1,$2,$3,$4)',[
  person.id,rejected.id,'Identidad verificada mediante RRHH',true
 ]);

 const profile=(await reviewOwner(db,'select id,email,full_name,role,active,approval_status,department_id from public.profiles where id=$1',[rejected.id])).rows[0];
 const linked=(await reviewOwner(db,'select auth_user_id,link_status from public.personnel_directory where id=$1',[person.id])).rows[0];
 assert.equal(profile.id,rejected.id);
 assert.equal(profile.email,rejected.email);
 assert.equal(profile.full_name,'JOSE GARCIA ROJAS');
 assert.equal(profile.role,'supervisor');
 assert.equal(profile.active,true);
 assert.equal(profile.approval_status,'approved');
 assert.equal(profile.department_id,department);
 assert.equal(linked.auth_user_id,rejected.id);
 assert.equal(linked.link_status,'linked');
 assert.equal((await reviewOwner(db,"select count(*)::int n from public.personnel_link_audit where auth_user_id=$1 and action='attach'",[rejected.id])).rows[0].n,1);
 assert.equal((await reviewOwner(db,"select count(*)::int n from public.user_approval_audit where target_id=$1 and action='approve'",[rejected.id])).rows[0].n,1);
 assert.deepEqual((await reviewOwner(db,'select id,owner_id,department_id,task_detail from public.work_records order by id')).rows,recordsBefore);
});


test('administra y recupera una cuenta rechazada creando su ficha desde una sola RPC',async()=>{
 const rejected=await addGoogleUser(18);
 await reviewOwner(db,"update public.profiles set full_name='Jose Garcia',role='supervisor',active=false,approval_status='rejected',department_id=$2 where id=$1",[rejected.id,department]);
 const profileRevision=(await reviewOwner(db,'select revision from public.profiles where id=$1',[rejected.id])).rows[0].revision;
 const official={personnel_code:'SUP-RECOVER-16',given_names:'JOSE',paternal_surname:'GARCIA',maternal_surname:'ROJAS',
  job_title:'Jefe de sección',authorized_role:'jefe',department_id:department,section_id:null,
  authorized_email:rejected.email,employment_status:'active'};
 await reviewUser(db,admin,'select public.admin_save_user_personnel_atomic($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9)',[
  rejected.id,profileRevision,null,null,JSON.stringify(official),'12345678','Identidad y cargo verificados por Recursos Humanos',true,'approve'
 ]);
 const profile=(await reviewOwner(db,'select id,email,full_name,dni,role,active,approval_status,department_id from public.profiles where id=$1',[rejected.id])).rows[0];
 const linked=(await reviewOwner(db,"select auth_user_id,link_status,personnel_code from public.personnel_directory where personnel_code='SUP-RECOVER-16'")).rows[0];
 assert.equal(profile.id,rejected.id);assert.equal(profile.email,rejected.email);
 assert.equal(profile.full_name,'JOSE GARCIA ROJAS');assert.equal(profile.dni,'12345678');
 assert.equal(profile.role,'jefe');assert.equal(profile.active,true);assert.equal(profile.approval_status,'approved');
 assert.equal(profile.department_id,department);assert.equal(linked.auth_user_id,rejected.id);assert.equal(linked.link_status,'linked');
 assert.equal((await reviewOwner(db,"select count(*)::int n from public.personnel_link_audit where auth_user_id=$1 and action='attach'",[rejected.id])).rows[0].n,1);
 assert.equal((await reviewOwner(db,"select count(*)::int n from public.user_approval_audit where target_id=$1 and action='approve'",[rejected.id])).rows[0].n,1);
});

test('asigna Administrador desde la ficha sin convertir el rol operativo ni mover registros',async()=>{
 const active=await addGoogleUser(20);
 await reviewOwner(db,"update public.profiles set full_name='Usuario de prueba',role='supervisor',active=true,approval_status='approved',department_id=$2 where id=$1",[active.id,department]);
 const official={personnel_code:'SUP-ADMIN-20',given_names:'USUARIO',paternal_surname:'PRUEBA',maternal_surname:null,
  job_title:'Supervisor',authorized_role:'supervisor',department_id:department,authorized_email:active.email,employment_status:'active'};
 await reviewUser(db,admin,'select public.admin_import_personnel($1::jsonb)',[JSON.stringify([official])]);
 const unlinked=(await reviewOwner(db,"select * from public.personnel_directory where personnel_code='SUP-ADMIN-20'")).rows[0];
 await reviewUser(db,admin,'select public.admin_attach_existing_personnel($1,$2,$3,$4)',[
  unlinked.id,active.id,'Identidad verificada mediante Recursos Humanos',true
 ]);
 const linked=(await reviewOwner(db,'select * from public.personnel_directory where id=$1',[unlinked.id])).rows[0];
 const profile=(await reviewOwner(db,'select * from public.profiles where id=$1',[active.id])).rows[0];
 const recordsBefore=(await reviewOwner(db,'select id,owner_id,department_id,task_detail from public.work_records order by id')).rows;
 await reviewUser(db,admin,'select public.admin_save_user_personnel_atomic($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9)',[
  active.id,profile.revision,linked.id,linked.revision,JSON.stringify({...official,account_role:'admin'}),
  '12345678','Promoción autorizada y verificada por la gerencia',false,'save'
 ]);
 const promoted=(await reviewOwner(db,'select role,active,approval_status,department_id,section_id from public.profiles where id=$1',[active.id])).rows[0];
 const preserved=(await reviewOwner(db,'select authorized_role,department_id,auth_user_id,link_status from public.personnel_directory where id=$1',[linked.id])).rows[0];
 assert.equal(promoted.role,'admin');assert.equal(promoted.active,true);assert.equal(promoted.approval_status,'approved');
 assert.equal(promoted.department_id,null);assert.equal(promoted.section_id,null);
 assert.equal(preserved.authorized_role,'supervisor');assert.equal(preserved.department_id,department);
 assert.equal(preserved.auth_user_id,active.id);assert.equal(preserved.link_status,'linked');
 const audit=(await reviewOwner(db,"select action,reason,previous_data->>'role' as old_role,new_data->>'role' as new_role from public.user_approval_audit where target_id=$1 order by id desc limit 1",[active.id])).rows[0];
 assert.equal(audit.action,'update');assert.equal(audit.reason,'Promoción autorizada y verificada por la gerencia');
 assert.equal(audit.old_role,'supervisor');assert.equal(audit.new_role,'admin');
 assert.deepEqual((await reviewOwner(db,'select id,owner_id,department_id,task_detail from public.work_records order by id')).rows,recordsBefore);
});

test('no permite asignar Administrador mientras existan asignaciones vigentes o programadas',async()=>{
 const active=await addGoogleUser(21);
 await reviewOwner(db,"update public.profiles set full_name='Supervisor asignado',role='supervisor',active=true,approval_status='approved',department_id=$2 where id=$1",[active.id,department]);
 const official={personnel_code:'SUP-ADMIN-21',given_names:'SUPERVISOR',paternal_surname:'ASIGNADO',maternal_surname:null,
  job_title:'Supervisor',authorized_role:'supervisor',department_id:department,authorized_email:active.email,employment_status:'active'};
 await reviewUser(db,admin,'select public.admin_import_personnel($1::jsonb)',[JSON.stringify([official])]);
 const unlinked=(await reviewOwner(db,"select * from public.personnel_directory where personnel_code='SUP-ADMIN-21'")).rows[0];
 await reviewUser(db,admin,'select public.admin_attach_existing_personnel($1,$2,$3,$4)',[
  unlinked.id,active.id,'Identidad verificada mediante Recursos Humanos',true
 ]);
 const linked=(await reviewOwner(db,'select * from public.personnel_directory where id=$1',[unlinked.id])).rows[0];
 const profile=(await reviewOwner(db,'select * from public.profiles where id=$1',[active.id])).rows[0];
 await reviewOwner(db,"insert into public.team_assignments(supervisor_id,chief_id,valid_from,valid_until) values($1,$2,(clock_timestamp() at time zone 'America/Lima')::date,null)",[active.id,admin]);
 await assert.rejects(reviewUser(db,admin,'select public.admin_save_user_personnel_atomic($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9)',[
  active.id,profile.revision,linked.id,linked.revision,JSON.stringify({...official,account_role:'admin'}),
  null,'Promoción autorizada y verificada por la gerencia',false,'save'
 ]),{code:'55000'});
 assert.equal((await reviewOwner(db,'select role from public.profiles where id=$1',[active.id])).rows[0].role,'supervisor');
});

test('edita ficha vinculada y DNI de una cuenta activa de forma atómica',async()=>{
 const active=await addGoogleUser(19);
 await reviewOwner(db,"update public.profiles set full_name='Usuario Inicial',role='supervisor',active=false,approval_status='rejected',department_id=$2 where id=$1",[active.id,department]);
 const official={personnel_code:'SUP-LINKED-19',given_names:'USUARIO',paternal_surname:'INICIAL',maternal_surname:null,
  job_title:'Supervisor',authorized_role:'supervisor',department_id:department,section_id:null,
  authorized_email:active.email,employment_status:'active'};
 await reviewUser(db,admin,'select public.admin_import_personnel($1::jsonb)',[JSON.stringify([official])]);
 const person=(await reviewOwner(db,"select * from public.personnel_directory where personnel_code='SUP-LINKED-19'")).rows[0];
 await reviewUser(db,admin,'select public.admin_attach_existing_personnel($1,$2,$3,$4)',[person.id,active.id,'Identidad verificada por Recursos Humanos',true]);
 const linked=(await reviewOwner(db,'select * from public.personnel_directory where id=$1',[person.id])).rows[0];
 const profile=(await reviewOwner(db,'select * from public.profiles where id=$1',[active.id])).rows[0];
 const revised={...official,given_names:'NOMBRE CORREGIDO',paternal_surname:'APELLIDO',job_title:'Jefe de sección',authorized_role:'jefe'};
 await reviewUser(db,admin,'select public.admin_save_user_personnel_atomic($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9)',[
  active.id,profile.revision,linked.id,linked.revision,JSON.stringify(revised),'87654321','Corrección autorizada y cotejada con RRHH',false,'save'
 ]);
 const saved=(await reviewOwner(db,'select * from public.profiles where id=$1',[active.id])).rows[0];
 const savedPerson=(await reviewOwner(db,'select * from public.personnel_directory where id=$1',[person.id])).rows[0];
 assert.equal(saved.full_name,'NOMBRE CORREGIDO APELLIDO');assert.equal(saved.dni,'87654321');
 assert.equal(saved.role,'jefe');assert.equal(saved.department_id,department);assert.equal(saved.active,true);
 assert.equal(savedPerson.given_names,'NOMBRE CORREGIDO');assert.equal(savedPerson.authorized_role,'jefe');
 assert.equal(savedPerson.auth_user_id,active.id);assert.equal(savedPerson.link_status,'linked');
});
