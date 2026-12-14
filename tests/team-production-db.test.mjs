import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist';
import {createReviewFixture,reviewId as id,reviewOwner as owner,reviewUser as user} from './fixtures/migration-review-db.mjs';

let db,records={},assignment,legacy;
const dept=id(101),autoDept=id(102),admin=id(1),chiefA=id(5),chiefB=id(6),supA=id(3),supB=id(7),peer=id(8),chiefC=id(9),supC=id(10),chiefD=id(11),supD=id(12);
const path=file=>new URL('../supabase/migrations/'+file,import.meta.url);
before(async()=>{
 db=await createReviewFixture({pgliteOptions:{extensions:{btree_gist}}});
 await owner(db,"alter table auth.identities add column identity_data jsonb not null default '{}'::jsonb");
 await owner(db,"insert into public.departments(id,name) values($1,'MANTENIMIENTO MT')",[autoDept]);
 for(const n of [5,6,7,8,9,10,11,12]){
  await owner(db,'insert into auth.users values($1,$2,$3,now(),now())',[id(n),`team${n}@example.invalid`,{full_name:`Persona sintética ${n}`}]);
  await owner(db,"insert into auth.identities(user_id,provider,identity_data) values($1,'google',jsonb_build_object('email',$2::text,'email_verified',true))",[id(n),`team${n}@example.invalid`]);
  const role=[5,6,9,11].includes(n)?'jefe':'supervisor',department=[9,10].includes(n)?autoDept:dept;
  await owner(db,'update public.profiles set active=true,role=$2,department_id=$3,full_name=$4 where id=$1',[id(n),role,department,'Persona Sintética']);
 }
 await owner(db,"update public.profiles set full_name='Persona Sintética' where id=$1",[supA]);
 for(const file of ['20261112214849_user_administration.sql','20261113162103_personnel_directory.sql','20261115194124_user_registration_requests.sql','20261115211925_simplified_atomic_user_approval.sql'])
  await db.exec(await fs.readFile(path(file),'utf8'));
 for(const [key,who] of Object.entries({a:supA,b:supB,peer})){
  records[key]=(await user(db,who,"insert into public.work_records(owner_id,department_id,kind,work_date,task_detail) values($1,$2,'tareo','2026-11-12','Dato sintético') returning id",[who,dept])).rows[0].id;
 }
 legacy=(await owner(db,'select to_jsonb(r) data from public.work_records r where id=$1',[records.a])).rows[0].data;
 for(const [n,who,role,department] of [[3,supA,'supervisor',dept],[5,chiefA,'jefe',dept],[6,chiefB,'jefe',dept],[7,supB,'supervisor',dept],[8,peer,'supervisor',dept],[9,chiefC,'jefe',autoDept],[10,supC,'supervisor',autoDept],[11,chiefD,'jefe',dept],[12,supD,'supervisor',dept]]){
  await owner(db,`insert into public.personnel_directory(personnel_code,given_names,paternal_surname,job_title,authorized_role,department_id,employment_status,link_status,auth_user_id)
   values($1,'Persona','Sintética','Prueba',$2,$3,'active','linked',$4)`,[`TEST-${n}`,role,department,who]);
 }
 await owner(db,`update public.profiles p set role=pd.authorized_role,department_id=pd.department_id,
  full_name=btrim(pd.given_names||' '||pd.paternal_surname||' '||coalesce(pd.maternal_surname,''))
  from public.personnel_directory pd where pd.auth_user_id=p.id`);
 await db.exec(await fs.readFile(path('20261114163903_team_assignments_production.sql'),'utf8'));
 assignment=(await user(db,admin,'select * from public.admin_create_team_assignment($1,$2,$3,$4)',[supA,chiefA,'2000-01-01','Autorización sintética independiente'])).rows[0];
 await owner(db,'select 1');
 await db.exec(await fs.readFile(path('20261204235900_organizational_sections_registration.sql'),'utf8'));
 await db.exec(await fs.readFile(path('20261206024522_allow_department_scoped_section_reads.sql'),'utf8'));
 const sectionA=(await owner(db,"insert into public.organizational_sections(department_id,name) values($1,'SECCIÓN A') returning id",[dept])).rows[0].id;
 const sectionB=(await owner(db,"insert into public.organizational_sections(department_id,name) values($1,'SECCIÓN B') returning id",[dept])).rows[0].id;
 for(const [who,section] of [[supA,sectionA],[chiefA,sectionA],[supB,sectionB],[chiefB,sectionB],[peer,sectionB],[supD,sectionA],[chiefD,sectionA]]){
  await owner(db,'update public.personnel_directory set section_id=$2 where auth_user_id=$1',[who,section]);
  await owner(db,'update public.profiles set section_id=$2 where id=$1',[who,section]);
 }
 await db.exec(await fs.readFile(path('20261210155426_section_head_read_scope.sql'),'utf8'));
 await db.exec(await fs.readFile(path('20261214203453_team_section_membership_independent.sql'),'utf8'));
});
after(async()=>{await db?.close()});

test('migración productiva limita lectura a propios, jefe asignado y administrador',async()=>{
 assert.equal((await user(db,supA,'select id from public.work_records where id=$1',[records.a])).rows.length,1);
 assert.equal((await user(db,supA,'select id from public.work_records where id=$1',[records.peer])).rows.length,0);
 assert.equal((await user(db,chiefA,'select id from public.work_records where id=$1',[records.a])).rows.length,1);
 assert.equal((await user(db,chiefA,'select id from public.work_records where id=$1',[records.b])).rows.length,0);
 assert.equal((await user(db,chiefB,'select id from public.work_records where id=$1',[records.a])).rows.length,0);
 assert.equal((await user(db,admin,'select id from public.work_records where id=$1',[records.b])).rows.length,1);
 assert.equal((await user(db,'','select id from public.work_records where id=$1',[records.a],'anon')).rows.length,0);
});
test('jefe de sección consulta todos los supervisores y registros de su sección, sin ampliar permisos de revisión',async()=>{
 assert.equal((await user(db,chiefB,'select id from public.profiles where id=$1',[peer])).rows.length,1);
 assert.equal((await user(db,chiefB,'select id from public.work_records where id=$1',[records.peer])).rows.length,1);
 assert.equal((await user(db,chiefA,'select id from public.profiles where id=$1',[peer])).rows.length,0);
 assert.equal((await user(db,chiefA,'select id from public.work_records where id=$1',[records.peer])).rows.length,0);
 const blocked=await user(db,chiefB,"update public.work_records set comments='Cambio no autorizado' where id=$1 returning id",[records.peer]);
 assert.equal(blocked.rows.length,0);
});

test('secciones visibles solo dentro del departamento para perfiles aprobados',async()=>{
 const local=(await owner(db,'select id from public.organizational_sections where department_id=$1 order by name limit 1',[dept])).rows[0]?.id;
 const external=(await owner(db,'select id from public.organizational_sections where department_id=$1 order by name limit 1',[autoDept])).rows[0]?.id;
 assert.ok(local&&external);
 assert.equal((await user(db,supA,'select id from public.organizational_sections where id=$1',[local])).rows.length,1);
 assert.equal((await user(db,supA,'select id from public.organizational_sections where id=$1',[external])).rows.length,0);
 assert.equal((await user(db,supC,'select id from public.organizational_sections where id=$1',[external])).rows.length,1);
 assert.equal((await user(db,admin,'select id from public.organizational_sections where id=$1',[external])).rows.length,1);
});

test('RPC deniega cliente ajeno y escritura directa; exige fichas vinculadas',async()=>{
 await assert.rejects(user(db,supA,'select public.admin_create_team_assignment($1,$2,$3,$4)',[supB,chiefB,'2000-01-01','Intento no autorizado']),{code:'42501'});
 await assert.rejects(user(db,admin,"insert into public.team_assignments(supervisor_id,chief_id,department_id,valid_from,verified_by,reason) values($1,$2,$3,'2000-01-01',$4,'Escritura directa')",[supB,chiefB,dept,admin]),{code:'42501'});
 await assert.rejects(user(db,admin,'select public.admin_create_team_assignment($1,$2,$3,$4)',[supA,chiefB,'2000-01-01','Autorización sintética independiente']),/superpuestas/);
});
test('vigencias, revisión obsoleta y auditoría preservan historia',async()=>{
 await assert.rejects(user(db,supA,'select public.admin_close_team_assignment($1,$2,$3,$4)',[assignment.id,assignment.revision,'2025-01-01','No autorizado']),{code:'42501'});
 await assert.rejects(user(db,admin,'select public.admin_close_team_assignment($1,$2,$3,$4)',[assignment.id,9,'2025-01-01','Revisión incorrecta']),{code:'40001'});
 const closed=(await user(db,admin,'select * from public.admin_close_team_assignment($1,$2,$3,$4)',[assignment.id,assignment.revision,'2025-01-01','Cierre sintético verificado'])).rows[0];
 assert.equal(closed.revision,1);
 assert.equal((await user(db,chiefA,'select id from public.work_records where id=$1',[records.a])).rows.length,1,'el jefe conserva lectura de su sección tras cerrar la asignación de revisión');
 const blocked=await user(db,chiefA,"update public.work_records set comments='Cambio no autorizado' where id=$1 returning id",[records.a]);
 assert.equal(blocked.rows.length,0,'cerrar la asignación revoca edición y revisión');
 assert.equal((await user(db,admin,'select id from public.work_records where id=$1',[records.a])).rows.length,1);
 assert.equal((await user(db,admin,'select * from public.admin_list_team_assignment_audit() where assignment_id=$1',[assignment.id])).rows.length,2);
 assert.deepEqual((await owner(db,'select to_jsonb(r) data from public.work_records r where id=$1',[records.a])).rows[0].data,legacy);
});
test('cambiar el jefe responsable no cambia la sección directa del supervisor',async()=>{
 const first=(await user(db,admin,'select * from public.admin_create_team_assignment($1,$2,$3,$4)',[supD,chiefA,'2025-01-01','Primera asignación sintética verificada'])).rows[0];
 assert.equal(first.section_id,(await owner(db,"select id from public.organizational_sections where department_id=$1 and name='SECCIÓN A'",[dept])).rows[0].id);
 await user(db,admin,'select public.admin_close_team_assignment($1,$2,$3,$4)',[first.id,first.revision,'2026-01-01','Cambio de responsable de sección verificado']);
 const next=(await user(db,admin,'select * from public.admin_create_team_assignment($1,$2,$3,$4)',[supD,chiefD,'2026-01-01','Nuevo responsable de revisión verificado'])).rows[0];
 const section=(await owner(db,"select id from public.organizational_sections where department_id=$1 and name='SECCIÓN A'",[dept])).rows[0].id;
 assert.equal(next.section_id,section);
 assert.equal((await owner(db,'select section_id from public.profiles where id=$1',[supD])).rows[0].section_id,section);
 assert.equal((await owner(db,'select section_id from public.personnel_directory where auth_user_id=$1',[supD])).rows[0].section_id,section);
});

test('un vínculo de revisión no hereda una sección cuando el supervisor no la tiene',async()=>{
 await owner(db,'update public.profiles set section_id=null where id=$1',[supB]);
 await owner(db,'update public.personnel_directory set section_id=null where auth_user_id=$1',[supB]);
 await assert.rejects(
  user(db,admin,'select public.admin_create_team_assignment($1,$2,$3,$4)',[supB,chiefB,'2026-01-01','No debe heredar sección']),
  {code:'23514'}
 );
 assert.equal((await owner(db,'select section_id from public.profiles where id=$1',[supB])).rows[0].section_id,null);
 assert.equal((await owner(db,'select section_id from public.personnel_directory where auth_user_id=$1',[supB])).rows[0].section_id,null);
});

test('ejecución productiva exige equipos y conserva históricos',async()=>{
 const before=(await owner(db,'select to_jsonb(r) data from public.work_records r where id=$1',[records.a])).rows[0].data;
 await db.exec(await fs.readFile(path('20261114163908_tareo_execution_production.sql'),'utf8'));
 const after=(await owner(db,'select to_jsonb(r) data from public.work_records r where id=$1',[records.a])).rows[0].data;
 for(const [key,value] of Object.entries(before))assert.deepEqual(after[key],value,key);
 assert.equal(after.execution_version,null);
 assert.equal((await user(db,supA,'select public.tareo_execution_status() version')).rows[0].version,1);
});
test('RPC productiva guarda jornada nocturna y solo el jefe asignado la revisa',async()=>{
 await user(db,admin,'select public.admin_create_team_assignment($1,$2,$3,$4)',[supA,chiefA,'2026-01-01','Nueva vigencia sintética validada']);
 const item={client_request_id:id(400),work_date:'2030-02-01',jornada_date:'2030-02-01',
  status:'enviado',task_detail:'Maniobras sintéticas de madrugada',
  execution_start:'2030-02-01T04:00:00-05:00',execution_end:'2030-02-01T05:00:00-05:00',
  unit_name:null,service_name:null,sst:null,parameter:'A',comments:null};
 const save=who=>user(db,who,'select public.save_tareo_activities($1::jsonb) result',[JSON.stringify([item])]);
 const first=(await save(supA)).rows[0].result[0];
 assert.equal(first.duration_minutes,60);
 assert.equal((await save(supA)).rows[0].result[0].id,first.id);
 assert.equal((await user(db,chiefA,'select id from public.work_records where id=$1',[first.id])).rows.length,1);
 assert.equal((await user(db,chiefB,'select id from public.work_records where id=$1',[first.id])).rows.length,0);
 await assert.rejects(user(db,chiefB,'select public.review_tareo_activity($1,$2,$3)',[first.id,'aprobado',first.record_revision]),/no disponible|no autorizado/i);
 const reviewed=(await user(db,chiefA,'select public.review_tareo_activity($1,$2,$3) result',[first.id,'aprobado',first.record_revision])).rows[0].result;
 assert.equal(reviewed.status,'aprobado');
 await assert.rejects(user(db,supA,"update public.work_records set comments='Cambio directo' where id=$1",[first.id]),{code:'42501'});
});


test('la autoasignación crea vínculos por sección sin modificar la membresía de nadie',async()=>{
 const section=(await owner(db,'select id from public.organizational_sections where department_id=$1 and active',[autoDept])).rows[0].id;
 for(const who of [chiefC,supC]){
  await owner(db,'update public.profiles set section_id=$2 where id=$1',[who,section]);
  await owner(db,'update public.personnel_directory set section_id=$2 where auth_user_id=$1',[who,section]);
 }
 const beforeChief=(await owner(db,'select section_id from public.profiles where id=$1',[chiefC])).rows[0].section_id;
 const beforeSupervisor=(await owner(db,'select section_id from public.profiles where id=$1',[supC])).rows[0].section_id;
 const result=(await user(db,admin,'select public.admin_auto_assign_unambiguous_teams() result')).rows[0].result;
 assert.ok(result.assigned_count>=1);
 assert.equal(result.sectioned_chiefs,0);
 assert.equal(result.sectioned_supervisors,0);
 const assignment=(await owner(db,'select section_id from public.team_assignments where supervisor_id=$1 and chief_id=$2 and valid_until is null',[supC,chiefC])).rows[0];
 assert.equal(assignment.section_id,section);
 assert.equal((await owner(db,'select section_id from public.profiles where id=$1',[chiefC])).rows[0].section_id,beforeChief);
 assert.equal((await owner(db,'select section_id from public.personnel_directory where auth_user_id=$1',[chiefC])).rows[0].section_id,beforeChief);
 assert.equal((await owner(db,'select section_id from public.profiles where id=$1',[supC])).rows[0].section_id,beforeSupervisor);
 assert.equal((await owner(db,'select section_id from public.personnel_directory where auth_user_id=$1',[supC])).rows[0].section_id,beforeSupervisor);
 const record=(await user(db,supC,"insert into public.work_records(owner_id,department_id,kind,work_date,task_detail) values($1,$2,'tareo','2099-01-01','Sección asignada directamente') returning id",[supC,autoDept])).rows[0].id;
 assert.equal((await user(db,chiefC,'select id from public.work_records where id=$1',[record])).rows.length,1);
 assert.equal((await user(db,chiefA,'select id from public.work_records where id=$1',[record])).rows.length,0);
});
