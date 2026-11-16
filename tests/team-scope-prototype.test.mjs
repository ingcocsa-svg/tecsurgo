import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createReviewFixture,reviewId as id,reviewOwner as owner,reviewUser as user} from './fixtures/migration-review-db.mjs';
let db,records={},assignments={};
const dept=id(101),admin=id(1),chiefA=id(5),chiefB=id(6),supA=id(3),supB=id(7),peerA=id(8);
before(async()=>{
 db=await createReviewFixture();
 await owner(db,"alter table auth.identities add column identity_data jsonb not null default '{}'::jsonb");
 for(const n of [5,6,7,8]){
  await owner(db,'insert into auth.users values($1,$2,$3,now(),now())',[id(n),`synthetic${n}@example.invalid`,{full_name:`Persona sintética ${n}`}]);
  await owner(db,"insert into auth.identities(user_id,provider) values($1,'google')",[id(n)]);
  await owner(db,"update public.profiles set active=true,role=$2,department_id=$3 where id=$1",[id(n),n<7?'jefe':'supervisor',dept]);
 }
 await owner(db,"update auth.identities i set identity_data=jsonb_build_object('email',u.email,'email_verified',true) from auth.users u where u.id=i.user_id");
 for(const file of ['20261112214849_user_administration.sql','20261113162103_personnel_directory.sql'])await db.exec(await fs.readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
 for(const [key,actor] of Object.entries({a:supA,b:supB,peer:peerA}))records[key]=(await user(db,actor,"insert into public.work_records(owner_id,department_id,kind,work_date,task_detail) values($1,$2,'tareo',(current_timestamp at time zone 'America/Lima')::date,'Dato sintético') returning id",[actor,dept])).rows[0].id;
 // Reproduce the current department-wide leak before testing the narrower policy.
 assert.equal((await user(db,chiefA,'select id from public.work_records where id=any($1::uuid[])',[[records.a,records.b]])).rows.length,2);
 await owner(db,"select set_config('tareo360.review_mode','isolated',false)");
 await db.exec(await fs.readFile(new URL('../supabase/review/team_scope_prototype.sql',import.meta.url),'utf8'));
 for(const [key,sup,chief] of [['a',supA,chiefA],['b',supB,chiefB],['peer',peerA,chiefA]])assignments[key]=(await owner(db,"insert into public.team_assignments(supervisor_id,chief_id,department_id,valid_from,verified_by,reason) values($1,$2,$3,(current_timestamp at time zone 'America/Lima')::date-10,$4,'Verificación sintética independiente') returning id",[sup,chief,dept,admin])).rows[0].id;
});
after(async()=>{await db?.close()});

test('jefes del mismo departamento ven solo su equipo y sus perfiles',async()=>{
 assert.equal((await user(db,chiefA,'select id from public.work_records where id=$1',[records.a])).rows.length,1);
 assert.equal((await user(db,chiefA,'select id from public.work_records where id=$1',[records.b])).rows.length,0);
 assert.equal((await user(db,chiefA,'select id from public.profiles where id=$1',[supB])).rows.length,0);
 assert.equal((await user(db,chiefB,'select id from public.work_records where id=$1',[records.a])).rows.length,0);
 assert.equal((await user(db,admin,'select id from public.work_records where id=any($1::uuid[])',[[records.a,records.b]])).rows.length,2);
});
test('un jefe ajeno no aprueba ni consulta auditoría con UUID conocido',async()=>{
 assert.equal((await user(db,chiefA,"update public.work_records set status='aprobado' where id=$1 returning id",[records.b])).rows.length,0);
 assert.equal((await user(db,chiefA,'select id from public.record_audit where record_id=$1',[records.b])).rows.length,0);
 assert.equal((await user(db,chiefA,"update public.work_records set status='aprobado' where id=$1 returning id",[records.a])).rows.length,1);
 await assert.rejects(user(db,chiefA,'update public.work_records set owner_id=$2 where id=$1',[records.a,supB]),/reasignar/);
});
test('supervisor consulta equipo explícito sin editar compañeros ni otros equipos',async()=>{
 assert.equal((await user(db,supA,'select id from public.work_records where id=$1',[records.peer])).rows.length,1);
 assert.equal((await user(db,supA,'select id from public.work_records where id=$1',[records.b])).rows.length,0);
 assert.equal((await user(db,supA,"update public.work_records set task_detail='Intento' where id=$1 returning id",[records.peer])).rows.length,0);
});
test('asignaciones niegan manipulación y escalamiento por clientes y preservan historia',async()=>{
 await assert.rejects(user(db,supA,'update public.team_assignments set chief_id=$2 where id=$1',[assignments.a,chiefB]),{code:'42501'});
 assert.equal((await user(db,supA,"update public.profiles set role='admin' where id=$1 returning id",[supA])).rows.length,0);
 assert.equal((await owner(db,'select role from public.profiles where id=$1',[supA])).rows[0].role,'supervisor');
 await assert.rejects(owner(db,'update public.team_assignments set chief_id=$2 where id=$1',[assignments.a,chiefB]),/sobrescribir/);
 await assert.rejects(owner(db,"insert into public.team_assignments(supervisor_id,chief_id,department_id,valid_from,verified_by,reason) values($1,$2,$3,current_date-1,$4,'Segundo equipo superpuesto')",[supA,chiefB,dept,admin]),/superpuestas/);
 await assert.rejects(owner(db,'delete from public.team_assignments where id=$1',[assignments.a]),/Conservar/);
});
test('cerrar una asignación revoca al jefe anterior sin borrar el registro',async()=>{
 await owner(db,"update public.team_assignments set valid_until=(current_timestamp at time zone 'America/Lima')::date,reason='Fin de asignación documentado' where id=$1",[assignments.a]);
 assert.equal((await user(db,chiefA,'select id from public.work_records where id=$1',[records.a])).rows.length,0);
 assert.equal((await user(db,admin,'select id from public.work_records where id=$1',[records.a])).rows.length,1);
 assert.equal((await owner(db,'select count(*)::int n from tareo360_team_review.assignment_audit where assignment_id=$1',[assignments.a])).rows[0].n,2);
 await assert.rejects(owner(db,"update tareo360_team_review.assignment_audit set after_data='{}'"));
});
test('cuentas pendientes y desactivadas no obtienen acceso por una asignación',async()=>{
 assert.equal((await user(db,id(4),'select id from public.work_records')).rows.length,0);
 const p=(await owner(db,'select * from public.profiles where id=$1',[chiefB])).rows[0];
 await user(db,admin,'select public.admin_manage_user($1,$2,$3,$4,$5,$6,$7,$8)',[chiefB,'disable','jefe',dept,'Desactivación sintética',p.revision,p.full_name,null]);
 assert.equal((await user(db,chiefB,'select id from public.work_records')).rows.length,0);
});
test('trasladar un supervisor revoca equipo anterior y conserva departamento histórico',async()=>{
 const input={personnel_code:'TEST-008',given_names:'Persona',paternal_surname:'Sintética',maternal_surname:null,job_title:'Supervisor de prueba',authorized_role:'supervisor',department_id:dept,authorized_email:'synthetic8@example.invalid',employment_status:'active'};
 await user(db,admin,'select public.admin_import_personnel($1::jsonb)',[JSON.stringify([input])]);
 const person=(await owner(db,"select * from public.personnel_directory where personnel_code='TEST-008'")).rows[0];
 await user(db,admin,'select public.admin_attach_existing_personnel($1,$2,$3,$4)',[person.id,peerA,'Verificación sintética de identidad',true]);
 assert.equal((await user(db,chiefA,'select id from public.work_records where id=$1',[records.peer])).rows.length,1);
 const newDept=id(102);await owner(db,"insert into public.departments(id,name) values($1,'Otro departamento sintético')",[newDept]);
 const current=(await owner(db,'select * from public.personnel_directory where id=$1',[person.id])).rows[0];
 await user(db,admin,'select public.admin_correct_personnel($1,$2,$3::jsonb,$4)',[person.id,current.revision,JSON.stringify({...input,department_id:newDept}),'Traslado sintético autorizado']);
 assert.equal((await user(db,chiefA,'select id from public.work_records where id=$1',[records.peer])).rows.length,0);
 assert.equal((await user(db,peerA,'select id from public.work_records where id=$1',[records.peer])).rows.length,0);
 assert.equal((await user(db,admin,'select department_id from public.work_records where id=$1',[records.peer])).rows[0].department_id,dept);
});
test('reaplicar el prototipo falla sin duplicar tablas ni asignaciones',async()=>{
 const before=(await owner(db,'select count(*)::int n from public.team_assignments')).rows[0].n;
 await assert.rejects(db.exec(await fs.readFile(new URL('../supabase/review/team_scope_prototype.sql',import.meta.url),'utf8')),/ya está instalado/);
 await db.exec('rollback');
 assert.equal((await owner(db,'select count(*)::int n from public.team_assignments')).rows[0].n,before);
});
