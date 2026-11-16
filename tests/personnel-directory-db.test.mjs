import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createReviewFixture,reviewId,reviewOwner,reviewUser} from './fixtures/migration-review-db.mjs';

let db,profilesBefore,recordsBefore;
const admin=reviewId(1),secondAdmin=reviewId(2),supervisor=reviewId(3),pending=reviewId(4),department=reviewId(101);
const row=(code,email='fixture4@example.invalid')=>({personnel_code:code,given_names:'María',paternal_surname:'Quispe',maternal_surname:'Rojas',job_title:'Supervisora',authorized_role:'supervisor',department_id:department,authorized_email:email,employment_status:'active'});
async function addGoogleUser(n,verified=true){const id=reviewId(n),email=`fixture${n}@example.invalid`;await reviewOwner(db,'insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at,last_sign_in_at) values($1,$2,$3,$4,now())',[id,email,{full_name:'Nombre Google sin autoridad'},verified?new Date().toISOString():null]);await reviewOwner(db,"insert into auth.identities(user_id,provider,identity_data) values($1,'google',$2)",[id,{email,email_verified:verified}]);return id}
before(async()=>{
 db=await createReviewFixture();
 await reviewOwner(db,"alter table auth.identities add column identity_data jsonb not null default '{}'::jsonb");
 await reviewOwner(db,"update auth.identities i set identity_data=jsonb_build_object('email',u.email,'email_verified',true) from auth.users u where u.id=i.user_id");
 const administration=await fs.readFile(new URL('../supabase/migrations/20261112214849_user_administration.sql',import.meta.url),'utf8');
 await db.exec(administration);
 profilesBefore=(await reviewOwner(db,'select id,role,active,department_id,full_name,approval_status from public.profiles order by id')).rows;
 recordsBefore=(await reviewOwner(db,'select id,owner_id,department_id,task_detail from public.work_records order by id')).rows;
 const sql=await fs.readFile(new URL('../supabase/migrations/20261113162103_personnel_directory.sql',import.meta.url),'utf8');
 await db.exec(sql);
});
after(async()=>{if(db)await db.close()});

test('la nueva migración no altera administradores, perfiles ni tareos existentes',async()=>{
 assert.deepEqual((await reviewOwner(db,'select id,role,active,department_id,full_name,approval_status from public.profiles order by id')).rows,profilesBefore);
 assert.deepEqual((await reviewOwner(db,'select id,owner_id,department_id,task_detail from public.work_records order by id')).rows,recordsBefore);
 assert.equal((await reviewOwner(db,'select count(*)::int n from public.profiles where role=$1 and active', ['admin'])).rows[0].n,2);
});

test('el padrón y las solicitudes solo son visibles para administradores activos',async()=>{
 assert.equal((await reviewUser(db,admin,'select count(*)::int n from public.personnel_directory')).rows[0].n,0);
 for(const user of [supervisor,pending]){
  assert.equal((await reviewUser(db,user,'select * from public.personnel_directory')).rows.length,0);
  assert.equal((await reviewUser(db,user,'select * from public.personnel_link_requests')).rows.length,0);
  await assert.rejects(reviewUser(db,user,"select public.admin_import_personnel('[]'::jsonb)"),{code:'42501'});
 }
});

test('un usuario autenticado no puede consultar el correo verificado de otra cuenta',async()=>{
 await assert.rejects(
  reviewUser(db,pending,'select tareo360_user_admin.verified_google_email($1) as email',[admin]),
  {code:'42501'}
 );
});

test('importación administra códigos y correos únicos sin crear cuentas Auth',async()=>{
 const beforeUsers=(await reviewOwner(db,'select count(*)::int n from auth.users')).rows[0].n;
 const imported=await reviewUser(db,admin,'select public.admin_import_personnel($1::jsonb) as result',[JSON.stringify([row('SUP-001')])]);
 assert.equal(imported.rows[0].result.created,1);
 assert.equal((await reviewOwner(db,'select count(*)::int n from auth.users')).rows[0].n,beforeUsers);
 const person=(await reviewOwner(db,"select * from public.personnel_directory where personnel_code='SUP-001'")).rows[0];
 assert.equal(person.link_status,'unlinked');assert.equal(person.auth_user_id,null);
 await assert.rejects(reviewUser(db,admin,'select public.admin_import_personnel($1::jsonb)',[JSON.stringify([row('SUP-002'),row('SUP-002')])]),{code:'23505'});
 assert.equal((await reviewOwner(db,'select count(*)::int n from public.personnel_directory')).rows[0].n,1);
});

test('correo Google exacto muestra solo nombre propio y la solicitud queda pendiente',async()=>{
 const preview=(await reviewUser(db,pending,'select public.personnel_match_preview() as result')).rows[0].result;
 assert.equal(preview.matched,true);assert.equal(preview.official_name,'María Quispe Rojas');
 const submitted=(await reviewUser(db,pending,'select public.personnel_request_link(null) as result')).rows[0].result;
 assert.equal(submitted.status,'pending');
 assert.equal((await reviewUser(db,pending,'select public.personnel_my_request_status() as status')).rows[0].status,'pending');
 assert.equal((await reviewUser(db,pending,'select * from public.work_records')).rows.length,0);
 const request=(await reviewOwner(db,'select * from public.personnel_link_requests')).rows[0];
 assert.equal(request.match_method,'email');assert.ok(request.candidate_personnel_id);
});

test('un usuario pendiente no puede aprobarse por la RPC antigua sin ficha vinculada',async()=>{
 const profile=(await reviewOwner(db,'select * from public.profiles where id=$1',[pending])).rows[0];
 await assert.rejects(reviewUser(db,admin,'select * from public.admin_manage_user($1,$2,$3,$4,$5,$6,$7,$8)',[pending,'approve','supervisor',department,'Bypass',profile.revision,'Nombre falso',null]),{code:'42501'});
 assert.equal((await reviewOwner(db,'select active from public.profiles where id=$1',[pending])).rows[0].active,false);
});

test('el administrador aprueba con ficha autorizada y queda auditable sin mover registros',async()=>{
 const request=(await reviewOwner(db,'select id,candidate_personnel_id from public.personnel_link_requests')).rows[0];
 const before=(await reviewOwner(db,'select count(*)::int n from public.work_records')).rows[0].n;
 const result=(await reviewUser(db,admin,'select public.admin_review_personnel_request($1,$2,$3,$4,$5) as result',[request.id,request.candidate_personnel_id,'approve','Correo verificado',false])).rows[0].result;
 assert.equal(result.status,'approved');
 const profile=(await reviewOwner(db,'select * from public.profiles where id=$1',[pending])).rows[0];
 assert.equal(profile.active,true);assert.equal(profile.full_name,'María Quispe Rojas');assert.equal(profile.role,'supervisor');
 assert.equal((await reviewOwner(db,'select count(*)::int n from public.work_records')).rows[0].n,before);
 assert.equal((await reviewUser(db,admin,"select count(*)::int n from public.personnel_link_audit where action='approve'")).rows[0].n,1);
});

test('nombres repetidos no producen coincidencias; el código ajeno no revela ni reserva fichas',async()=>{
 const attacker=await addGoogleUser(11),legitimate=await addGoogleUser(12);
 await reviewUser(db,admin,'select public.admin_import_personnel($1::jsonb)',[JSON.stringify([row('SUP-002','fixture12@example.invalid'),{...row('SUP-003','fixture3@example.invalid'),job_title:'Supervisor'}])]);
 assert.equal((await reviewUser(db,attacker,'select public.personnel_match_preview() as result')).rows[0].result.matched,false);
 assert.equal((await reviewUser(db,attacker,"select public.personnel_request_link('SUP-002') as result")).rows[0].result.status,'pending');
 const claim=(await reviewOwner(db,'select * from public.personnel_link_requests where auth_user_id=$1',[attacker])).rows[0];
 assert.equal(claim.candidate_personnel_id,null);assert.equal(claim.claimed_code,'SUP-002');
 assert.equal((await reviewUser(db,legitimate,'select public.personnel_match_preview() as result')).rows[0].result.matched,true);
 const target=(await reviewOwner(db,"select * from public.personnel_directory where personnel_code='SUP-002'")).rows[0];
 assert.equal(target.link_status,'unlinked');
 await assert.rejects(reviewUser(db,admin,'select public.admin_review_personnel_request($1,$2,$3,$4,$5)',[claim.id,target.id,'approve','Código declarado',false]),{code:'22023'});
 assert.equal((await reviewOwner(db,'select active from public.profiles where id=$1',[attacker])).rows[0].active,false);
 await reviewUser(db,admin,'select public.admin_review_personnel_request($1,null,$2,$3,false)',[claim.id,'reject','Identidad no acreditada']);
 assert.equal((await reviewUser(db,attacker,'select public.personnel_my_request_status() as status')).rows[0].status,'rejected');
});

test('solo un administrador reabre un rechazo y permite una nueva solicitud sin acceso operativo',async()=>{
 const attacker=reviewId(11),old=(await reviewOwner(db,'select * from public.personnel_link_requests where auth_user_id=$1',[attacker])).rows[0];
 await assert.rejects(reviewUser(db,supervisor,'select public.admin_reopen_personnel_request($1,$2)',[old.id,'Revisión documentada']),{code:'42501'});
 await reviewUser(db,admin,'select public.admin_reopen_personnel_request($1,$2)',[old.id,'Nueva evidencia recibida']);
 assert.equal((await reviewUser(db,attacker,'select public.personnel_my_request_status() as status')).rows[0].status,'none');
 await reviewUser(db,attacker,"select public.personnel_request_link('SUP-002')");
 assert.equal((await reviewUser(db,attacker,'select public.personnel_my_request_status() as status')).rows[0].status,'pending');
 assert.equal((await reviewUser(db,attacker,'select * from public.work_records')).rows.length,0);
});

test('el correo inexistente y la identidad Google sin verificar no habilitan acceso',async()=>{
 const unknown=await addGoogleUser(13),unverified=await addGoogleUser(14,false);
 assert.equal((await reviewUser(db,unknown,'select public.personnel_match_preview() as result')).rows[0].result.matched,false);
 await reviewUser(db,unknown,'select public.personnel_request_link(null)');
 assert.equal((await reviewOwner(db,'select candidate_personnel_id from public.personnel_link_requests where auth_user_id=$1',[unknown])).rows[0].candidate_personnel_id,null);
 await assert.rejects(reviewUser(db,unverified,'select public.personnel_request_link(null)'),{code:'42501'});
 assert.equal((await reviewUser(db,unknown,'select * from public.work_records')).rows.length,0);
});

test('un usuario operativo no puede alterar directamente fichas ni solicitudes',async()=>{
 for(const table of ['personnel_directory','personnel_link_requests','personnel_link_audit']){
  await assert.rejects(reviewUser(db,supervisor,`delete from public.${table}`),{code:'42501'});
 }
});

test('validación SQL revierte importaciones parciales y rechaza trabajador',async()=>{
 await assert.rejects(reviewUser(db,admin,'select public.admin_import_personnel($1::jsonb)',[JSON.stringify([row('SUP-010','new@example.invalid'),row('SUP-011','fixture4@example.invalid')])]),{code:'23505'});
 assert.equal((await reviewOwner(db,"select count(*)::int n from public.personnel_directory where personnel_code='SUP-010'")).rows[0].n,0);
 await assert.rejects(reviewUser(db,admin,'select public.admin_import_personnel($1::jsonb)',[JSON.stringify([{...row('SUP-012','worker@example.invalid'),authorized_role:'trabajador'}])]),{code:'22023'});
});

test('sin correo coincidente la aprobación exige evidencia externa; una ficha vinculada no se reasigna',async()=>{
 await reviewUser(db,admin,'select public.admin_import_personnel($1::jsonb)',[JSON.stringify([row('SUP-004',null)])]);
 const person=(await reviewOwner(db,"select * from public.personnel_directory where personnel_code='SUP-004'")).rows[0];
 const claimant=reviewId(13),req=(await reviewOwner(db,'select * from public.personnel_link_requests where auth_user_id=$1',[claimant])).rows[0];
 await assert.rejects(reviewUser(db,admin,'select public.admin_review_personnel_request($1,$2,$3,$4,$5)',[req.id,person.id,'approve','Nada',true]),{code:'22023'});
 await reviewUser(db,admin,'select public.admin_review_personnel_request($1,$2,$3,$4,$5)',[req.id,person.id,'approve','Identidad validada por RRHH',true]);
 assert.equal((await reviewOwner(db,'select auth_user_id from public.personnel_directory where id=$1',[person.id])).rows[0].auth_user_id,claimant);
 const other=await addGoogleUser(15);await reviewUser(db,other,"select public.personnel_request_link('SUP-004')");
 const otherReq=(await reviewOwner(db,'select * from public.personnel_link_requests where auth_user_id=$1',[other])).rows[0];
 assert.equal(otherReq.candidate_personnel_id,null);
 await assert.rejects(reviewUser(db,admin,'select public.admin_review_personnel_request($1,$2,$3,$4,$5)',[otherReq.id,person.id,'approve','Otra persona validada',true]),{code:'23505'});
});

test('la corrección de área conserva registros y revoca el área anterior; la baja laboral desactiva',async()=>{
 const otherDepartment=reviewId(102);
 await reviewOwner(db,'insert into public.departments(id,name) values($1,$2)',[otherDepartment,'Área nueva']);
 await reviewUser(db,pending,"insert into public.work_records(owner_id,department_id,kind,work_date,task_detail) values($1,$2,'tareo','2026-11-13','Registro anterior')",[pending,department]);
 const person=(await reviewOwner(db,"select * from public.personnel_directory where personnel_code='SUP-001'")).rows[0];
 const moved={...row('SUP-001'),department_id:otherDepartment};
 await assert.rejects(reviewUser(db,admin,'select public.admin_correct_personnel($1,null,$2::jsonb,$3)',[person.id,JSON.stringify(moved),'Traslado autorizado por RRHH']),{code:'40001'});
 await reviewUser(db,admin,'select public.admin_correct_personnel($1,$2,$3::jsonb,$4)',[person.id,person.revision,JSON.stringify(moved),'Traslado autorizado por RRHH']);
 const profile=(await reviewOwner(db,'select * from public.profiles where id=$1',[pending])).rows[0];
 assert.equal(profile.department_id,otherDepartment);
 assert.equal((await reviewUser(db,pending,'select * from public.work_records')).rows.length,0);
 assert.equal((await reviewOwner(db,"select count(*)::int n from public.work_records where owner_id=$1 and department_id=$2",[pending,department])).rows[0].n,1);
 const revised=(await reviewOwner(db,'select * from public.personnel_directory where id=$1',[person.id])).rows[0];
 await reviewUser(db,admin,'select public.admin_correct_personnel($1,$2,$3::jsonb,$4)',[person.id,revised.revision,JSON.stringify({...moved,employment_status:'inactive'}),'Baja laboral confirmada']);
 assert.equal((await reviewOwner(db,'select active from public.profiles where id=$1',[pending])).rows[0].active,false);
 assert.equal((await reviewUser(db,pending,'select * from public.work_records')).rows.length,0);
});

test('una cuenta activa heredada se concilia sin cambiar sus registros',async()=>{
 const person=(await reviewOwner(db,"select * from public.personnel_directory where personnel_code='SUP-003'")).rows[0];
 const before=(await reviewOwner(db,'select count(*)::int n from public.work_records where owner_id=$1',[supervisor])).rows[0].n;
 await assert.rejects(reviewUser(db,admin,'select public.admin_attach_existing_personnel($1,$2,$3,$4)',[person.id,supervisor,'Sin evidencia',false]),{code:'22023'});
 await reviewUser(db,admin,'select public.admin_attach_existing_personnel($1,$2,$3,$4)',[person.id,supervisor,'Identidad verificada por RRHH',true]);
 assert.equal((await reviewOwner(db,'select auth_user_id from public.personnel_directory where id=$1',[person.id])).rows[0].auth_user_id,supervisor);
 assert.equal((await reviewOwner(db,'select count(*)::int n from public.work_records where owner_id=$1',[supervisor])).rows[0].n,before);
});
