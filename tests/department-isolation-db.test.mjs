import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createReviewFixture,reviewId as id,reviewOwner as owner,reviewUser as user} from './fixtures/migration-review-db.mjs';

const migration=await fs.readFile(new URL('../supabase/migrations/20261112214849_user_administration.sql',import.meta.url),'utf8');
const A=id(101),B=id(102),admin=id(1),supervisor=id(3),pending=id(4),colleague=id(5),supervisorB=id(6),jefe=id(7),jefeB=id(8),disabled=id(9),rejected=id(10);
let db,oldRecord,teamRecord,foreignRecord;
async function decide(target,action,role,department,reason='Prueba local de aislamiento'){
 const p=(await owner(db,'select * from public.profiles where id=$1',[target])).rows[0];
 return user(db,admin,'select * from public.admin_manage_user($1,$2,$3,$4,$5,$6,$7,$8)',[target,action,role,department,reason,p.revision,p.full_name,p.dni]);
}
async function insertRecord(actor,department,detail){return (await user(db,actor,"insert into public.work_records(owner_id,department_id,kind,work_date,task_detail) values($1,$2,'tareo','2026-11-12',$3) returning id",[actor,department,detail])).rows[0].id}
before(async()=>{
 db=await createReviewFixture();
 await owner(db,"insert into public.departments(id,name) values($1,'Área B sintética')",[B]);
 for(const n of [5,6,7,8,9,10]){
  await owner(db,'insert into auth.users values($1,$2,$3,now(),now())',[id(n),`area${n}@example.invalid`,{full_name:`Usuario independiente ${n}`}]);
  await owner(db,"insert into auth.identities values($1,'google')",[id(n)]);
  await owner(db,"update public.profiles set active=$2,role=$3,department_id=$4 where id=$1",[id(n),n!==10,[7,8].includes(n)?'jefe':'supervisor',[6,8].includes(n)?B:A]);
 }
 await owner(db,'select 1');await db.exec(migration);
 oldRecord=(await owner(db,'select id from public.work_records where owner_id=$1',[supervisor])).rows[0].id;
 teamRecord=await insertRecord(colleague,A,'Equipo A');foreignRecord=await insertRecord(supervisorB,B,'Equipo B');
 await owner(db,"insert into public.catalog_items(kind,name,department_id) values('actividad','General',null),('unidad','Unidad A',$1),('unidad','Unidad B',$2)",[A,B]);
 await decide(disabled,'disable','supervisor',A);await decide(rejected,'reject','supervisor',A);
});
after(async()=>{await db?.close()});

test('administrador conserva consulta global; supervisores y jefes consultan todo su departamento',async()=>{
 assert.equal((await user(db,admin,'select * from public.work_records')).rows.length,3);
 for(const actor of [supervisor,colleague,jefe]){
  const rows=(await user(db,actor,'select * from public.work_records order by id')).rows;
  assert.equal(rows.length,2);assert.ok(rows.every(r=>r.department_id===A));
 }
 for(const actor of [supervisorB,jefeB]){const rows=(await user(db,actor,'select * from public.work_records')).rows;assert.equal(rows.length,1);assert.equal(rows[0].department_id,B)}
});

test('conocer el UUID no permite SELECT, UPDATE ni historial de otro departamento',async()=>{
 for(const actor of [supervisor,jefe]){
  assert.equal((await user(db,actor,'select * from public.work_records where id=$1',[foreignRecord])).rows.length,0);
  assert.equal((await user(db,actor,"update public.work_records set status='enviado' where id=$1 returning id",[foreignRecord])).rows.length,0);
  assert.equal((await user(db,actor,'select * from public.record_audit where record_id=$1',[foreignRecord])).rows.length,0);
 }
 assert.equal((await user(db,colleague,'select * from public.record_audit where record_id=$1',[oldRecord])).rows.length,1);
});

test('lectura de equipo no amplía escritura: supervisor solo propio; jefe revisa estado',async()=>{
 assert.equal((await user(db,supervisor,"update public.work_records set task_detail='No permitido' where id=$1 returning id",[teamRecord])).rows.length,0);
 assert.equal((await user(db,supervisor,"update public.work_records set comments='Edición propia' where id=$1 returning id",[oldRecord])).rows.length,1);
 assert.equal((await user(db,jefe,"update public.work_records set status='aprobado' where id=$1 returning id",[teamRecord])).rows.length,1);
 await assert.rejects(user(db,jefe,"update public.work_records set task_detail='No permitido' where id=$1",[teamRecord]));
 await assert.rejects(user(db,colleague,"update public.work_records set comments='Aprobado bloqueado' where id=$1",[teamRecord]));
 assert.equal((await user(db,admin,"update public.work_records set comments='Revisión global' where id=$1 returning id",[foreignRecord])).rows.length,1);
});

test('catálogos globales se leen sin filtrar departamento; solo admin puede escribir',async()=>{
 for(const actor of [admin,supervisor,colleague,supervisorB,jefe,jefeB])assert.equal((await user(db,actor,'select * from public.catalog_items')).rows.length,3);
 for(const actor of [supervisor,jefe]){
  await assert.rejects(user(db,actor,"insert into public.catalog_items(kind,name) values('actividad','No permitido')"),{code:'42501'});
  assert.equal((await user(db,actor,"update public.catalog_items set name='No permitido' returning id")).rows.length,0);
 }
 assert.equal((await user(db,admin,"update public.catalog_items set name='General actualizado' where name='General' returning id")).rows.length,1);
});

test('pendientes, rechazados y desactivados no leen ni escriben información operativa',async()=>{
 for(const actor of [pending,rejected,disabled]){
  for(const table of ['work_records','record_audit','catalog_items','departments'])assert.equal((await user(db,actor,`select * from public.${table}`)).rows.length,0,table);
  await assert.rejects(insertRecord(actor,A,'No permitido'));
  await assert.rejects(user(db,actor,"insert into public.departments(name) values('No permitido')"),{code:'42501'});
  assert.equal((await user(db,actor,'select * from public.profiles')).rows.length,1);
 }
});

test('cambiar departamento revoca acceso por owner_id y changed_by sin trasladar históricos',async()=>{
 const before=(await owner(db,'select to_jsonb(r) row from public.work_records r where id=$1',[oldRecord])).rows[0].row;
 await decide(supervisor,'update','supervisor',B);
 assert.equal((await user(db,supervisor,'select * from public.work_records where id=$1',[oldRecord])).rows.length,0);
 assert.equal((await user(db,supervisor,"update public.work_records set comments='Acceso antiguo' where id=$1 returning id",[oldRecord])).rows.length,0);
 assert.equal((await user(db,supervisor,'select * from public.record_audit where record_id=$1',[oldRecord])).rows.length,0);
 assert.ok((await user(db,supervisor,'select * from public.work_records')).rows.every(r=>r.department_id===B));
 await assert.rejects(insertRecord(supervisor,A,'Área anterior'));
 await insertRecord(supervisor,B,'Nueva área autorizada');
 assert.deepEqual((await owner(db,'select to_jsonb(r) row from public.work_records r where id=$1',[oldRecord])).rows[0].row,before);
 assert.equal((await user(db,jefe,'select * from public.work_records where id=$1',[oldRecord])).rows.length,1);
 const audit=(await user(db,admin,'select * from public.user_approval_audit where target_id=$1',[supervisor])).rows.at(-1);
 assert.equal(audit.previous_data.department_id,A);assert.equal(audit.new_data.department_id,B);
});

test('jefe transferido pierde revisión y auditoría del área anterior con el mismo JWT',async()=>{
 await decide(jefe,'update','jefe',B);
 assert.equal((await user(db,jefe,'select * from public.work_records where id=$1',[teamRecord])).rows.length,0);
 assert.equal((await user(db,jefe,"update public.work_records set status='observado' where id=$1 returning id",[teamRecord])).rows.length,0);
 assert.equal((await user(db,jefe,'select * from public.record_audit where record_id=$1',[teamRecord])).rows.length,0);
 assert.equal((await user(db,jefe,"update public.work_records set status='observado' where id=$1 returning id",[foreignRecord])).rows.length,1);
});

test('administrar departamentos no permite escalar perfiles y solo admin crea, renombra o desactiva',async()=>{
 for(const actor of [supervisorB,jefeB]){
  await assert.rejects(user(db,actor,"insert into public.departments(name) values('Intrusión')"),{code:'42501'});
  assert.equal((await user(db,actor,'update public.departments set active=false where id=$1 returning id',[A])).rows.length,0);
 }
 const created=(await user(db,admin,"insert into public.departments(name) values('Área real de prueba local') returning *")).rows[0];
 assert.equal((await user(db,admin,"update public.departments set name='Área renombrada',active=false where id=$1 returning id",[created.id])).rows.length,1);
 await assert.rejects(decide(pending,'approve','supervisor',created.id),{code:'22023'});
 await decide(pending,'approve','supervisor',A);
 assert.equal((await user(db,pending,'select * from public.work_records where id=$1',[oldRecord])).rows.length,1);
 assert.equal((await user(db,pending,'select * from public.work_records where id=$1',[foreignRecord])).rows.length,0);
});

test('departamento NULL y auditoría huérfana no son información compartida',async()=>{
 await owner(db,"update public.profiles set department_id=null where id=$1",[colleague]);
 assert.equal((await user(db,colleague,'select * from public.work_records')).rows.length,0);
 assert.equal((await user(db,colleague,'select * from public.record_audit')).rows.length,0);
 await owner(db,"insert into public.record_audit(record_id,changed_by,action) values($1,$2,'DELETE')",[id(999),supervisorB]);
 assert.equal((await user(db,supervisorB,'select * from public.record_audit where record_id=$1',[id(999)])).rows.length,0);
 assert.equal((await user(db,admin,'select * from public.record_audit where record_id=$1',[id(999)])).rows.length,1);
 await owner(db,"select set_config('request.jwt.claim.sub',$1,false)",[admin]);
 const historical=(await db.query("insert into public.work_records(owner_id,department_id,kind,work_date,task_detail) values($1,null,'tareo','2026-11-12','Histórico sin área') returning id",[admin])).rows[0].id;
 assert.equal((await user(db,admin,'select * from public.work_records where id=$1',[historical])).rows.length,1);
 for(const actor of [colleague,supervisorB,jefeB])assert.equal((await user(db,actor,'select * from public.work_records where id=$1',[historical])).rows.length,0);
});

test('políticas permisivas antiguas no eluden los nuevos límites ni conceden escritura administrativa',async()=>{
 await owner(db,'select 1');
 await db.exec(`create policy legacy_records_wide_read on public.work_records for select to authenticated using(true);
  create policy legacy_records_wide_update on public.work_records for update to authenticated using(true) with check(true);
  create policy legacy_catalog_write on public.catalog_items for all to authenticated using(true) with check(true);
  create policy legacy_department_write on public.departments for all to authenticated using(true) with check(true);
  create policy legacy_profiles_read on public.profiles for select to authenticated using(true);`);
 try{
  assert.equal((await user(db,supervisorB,'select * from public.work_records where id=$1',[oldRecord])).rows.length,0);
  assert.equal((await user(db,supervisorB,"update public.work_records set comments='Corrección propia',status='borrador' where id=$1 returning id",[foreignRecord])).rows.length,1);
  // The transferred supervisor is in B but cannot update another owner's row.
  assert.equal((await user(db,supervisor,"update public.work_records set comments='Otro propietario' where id=$1 returning id",[foreignRecord])).rows.length,0);
  for(const actor of [supervisorB,jefeB]){
   await assert.rejects(user(db,actor,"insert into public.catalog_items(kind,name) values('actividad','Intrusión')"),{code:'42501'});
   assert.equal((await user(db,actor,"update public.catalog_items set name='Intrusión' returning id")).rows.length,0);
   assert.equal((await user(db,actor,"update public.departments set name='Intrusión' returning id")).rows.length,0);
  }
  assert.equal((await user(db,supervisorB,'select * from public.profiles')).rows.length,1);
  assert.ok((await user(db,jefeB,'select * from public.profiles')).rows.every(p=>p.id===jefeB||p.active&&p.department_id===B));
 }finally{
  await owner(db,'select 1');
  await db.exec(`drop policy legacy_records_wide_read on public.work_records;drop policy legacy_records_wide_update on public.work_records;
   drop policy legacy_catalog_write on public.catalog_items;drop policy legacy_department_write on public.departments;drop policy legacy_profiles_read on public.profiles;`);
 }
});

test('base sin departamentos: admin crea el primero y aprueba sin sembrar datos ficticios',async()=>{
 const empty=await createReviewFixture();try{
  await owner(empty,'delete from public.work_records');await owner(empty,'update public.profiles set department_id=null');await owner(empty,'delete from public.departments');
  await owner(empty,'select 1');await empty.exec(migration);
  assert.equal((await user(empty,admin,'select * from public.departments')).rows.length,0);
  const area=(await user(empty,admin,"insert into public.departments(name) values('Área elegida por administrador') returning *")).rows[0];
  const p=(await owner(empty,'select * from public.profiles where id=$1',[pending])).rows[0];
  await user(empty,admin,"select * from public.admin_manage_user($1,'approve','supervisor',$2,null,$3,$4,null)",[pending,area.id,p.revision,p.full_name]);
  assert.equal((await user(empty,pending,'select * from public.departments')).rows[0].id,area.id);
 }finally{await empty.close()}
});

test('desactivar un departamento conserva cuentas, históricos y operación existente',async()=>{
 const before=(await owner(db,'select to_jsonb(p) row from public.profiles p where id=$1',[pending])).rows[0].row;
 await user(db,admin,'update public.departments set active=false where id=$1',[A]);
 assert.deepEqual((await owner(db,'select to_jsonb(p) row from public.profiles p where id=$1',[pending])).rows[0].row,before);
 assert.equal((await user(db,pending,'select * from public.work_records where id=$1',[oldRecord])).rows.length,1);
 await insertRecord(pending,A,'Operación existente conservada');
 await assert.rejects(decide(disabled,'approve','supervisor',A),{code:'22023'});
 assert.equal((await user(db,admin,'select * from public.work_records where id=$1',[oldRecord])).rows.length,1);
});
