import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist';
import {createReviewFixture,reviewId as id,reviewOwner as owner,reviewUser as user} from './fixtures/migration-review-db.mjs';
let db,planned,legacyBefore,legacyId;
const admin=id(1),supervisor=id(3),chief=id(5),otherChief=id(6),other=id(7),dept=id(101);
const newRecord=(n,date='2024-02-01',start=null,end=null)=>({client_request_id:id(n),work_date:date,jornada_date:date,status:'borrador',task_detail:'Actividad sintética '+n,execution_start:start,execution_end:end,unit_name:null,service_name:null,sst:null,parameter:'A',comments:null});
const edit=(r,patch={})=>({...r,id:r.id,expected_revision:r.record_revision,...patch});
const save=async(who,rows)=>(await user(db,who,'select public.save_tareo_activities($1::jsonb) result',[JSON.stringify(rows)])).rows[0].result;
const review=async(who,r,status)=>(await user(db,who,'select public.review_tareo_activity($1,$2,$3) result',[r.id,status,r.record_revision])).rows[0].result;
before(async()=>{
 db=await createReviewFixture({pgliteOptions:{extensions:{btree_gist}}});
 await owner(db,"alter table auth.identities add column identity_data jsonb not null default '{}'::jsonb");
 for(const n of [5,6,7]){
  await owner(db,'insert into auth.users values($1,$2,$3,now(),now())',[id(n),`execution${n}@example.invalid`,{full_name:`Persona sintética ${n}`}]);
  await owner(db,"update public.profiles set role=$2,active=true,department_id=$3 where id=$1",[id(n),n===7?'supervisor':'jefe',dept]);
 }
 for(const file of ['20261112214849_user_administration.sql','20261113162103_personnel_directory.sql'])await db.exec(await fs.readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
 await owner(db,"select set_config('tareo360.review_mode','isolated',false)");
 await db.exec(await fs.readFile(new URL('../supabase/review/team_scope_prototype.sql',import.meta.url),'utf8'));
 for(const [sup,boss] of [[supervisor,chief],[other,otherChief]])await owner(db,"insert into public.team_assignments(supervisor_id,chief_id,department_id,valid_from,verified_by,reason) values($1,$2,$3,'2000-01-01',$4,'Asignación sintética verificada')",[sup,boss,dept,admin]);
 legacyBefore=(await owner(db,'select to_jsonb(r) data from public.work_records r limit 1')).rows[0].data;legacyId=legacyBefore.id;
 await db.exec(await fs.readFile(new URL('../supabase/review/tareo_execution_local_prototype.sql',import.meta.url),'utf8'));
 await db.exec(await fs.readFile(new URL('../supabase/migrations/20261115164647_retroactive_activity_policy.sql',import.meta.url),'utf8'));
});
after(async()=>{await db?.close()});

test('migración conserva filas históricas y no autoriza clientes a reservas internas',async()=>{
 const row=(await owner(db,'select to_jsonb(r) data from public.work_records r where id=$1',[legacyId])).rows[0].data;
 for(const [key,value] of Object.entries(legacyBefore))assert.deepEqual(row[key],value,key);
 assert.equal(row.execution_version,null);
 await assert.rejects(user(db,supervisor,'select * from tareo360_execution.reservations'),{code:'42501'});
 assert.equal((await user(db,supervisor,'select public.tareo_execution_status() version')).rows[0].version,1);
 assert.equal((await user(db,id(4),'select public.tareo_execution_status() version')).rows[0].version,null);
});
test('planificación múltiple atómica sin horario y reintento sin duplicados',async()=>{
 const batch=[newRecord(201),newRecord(202)];planned=await save(supervisor,batch);
 assert.equal(planned.length,2);assert.equal(planned[0].start_time,null);assert.equal(planned[0].execution_end,null);assert.equal(planned[0].duration_minutes,null);
 assert.deepEqual((await save(supervisor,batch)).map(r=>r.id),planned.map(r=>r.id));
 assert.equal((await owner(db,'select count(*)::int n from public.work_records where client_request_id=any($1::uuid[])',[[id(201),id(202)]])).rows[0].n,2);
 await assert.rejects(save(supervisor,[newRecord(203),{...newRecord(204),task_detail:'',status:'enviado'}]),/detalle/);
 assert.equal((await owner(db,'select count(*)::int n from public.work_records where client_request_id=$1',[id(203)])).rows[0].n,0);
});
test('actividad planificada inicia a las 04:00 y finaliza sobre el mismo ID',async()=>{
 const open=(await save(supervisor,[edit(planned[0],{execution_start:'2024-02-01T04:00:00-05:00'})]))[0];
 assert.equal(open.id,planned[0].id);assert.equal(open.duration_minutes,null);assert.equal(open.start_time,'04:00:00');
 const closed=(await save(supervisor,[edit(open,{execution_end:'2024-02-01T06:00:00-05:00',status:'enviado'})]))[0];
 assert.equal(closed.id,open.id);assert.equal(closed.duration_minutes,120);assert.equal(closed.record_revision,2);planned[0]=closed;
});
test('envío incompleto denegado en RPC y escritura directa, sin depender de la interfaz',async()=>{
 await assert.rejects(save(supervisor,[edit(planned[1],{status:'enviado'})]),/Completa/);
 await assert.rejects(user(db,supervisor,"update public.work_records set status='enviado' where id=$1",[planned[1].id]),/RPC/);
 await assert.rejects(review(chief,planned[1],'aprobado'),/Completa/);
 await assert.rejects(user(db,supervisor,"update public.work_records set execution_version=null,execution_start=now() where id=$1",[planned[1].id]),/RPC/);
});
test('retroactivo y cruce entre fechas consecutivas: frontera permitida, superposición denegada',async()=>{
 const night=(await save(supervisor,[newRecord(205,'2025-03-01','2025-03-01T23:00:00-05:00','2025-03-02T02:00:00-05:00')]))[0];assert.equal(night.duration_minutes,180);
 await assert.rejects(save(supervisor,[newRecord(206,'2025-03-02','2025-03-02T01:00:00-05:00','2025-03-02T03:00:00-05:00')]),/Cruce/);
 const adjacent=(await save(supervisor,[{...newRecord(207,'2025-03-02','2025-03-02T02:00:00-05:00','2025-03-02T03:00:00-05:00'),jornada_date:'2025-03-01'}]))[0];assert.equal(adjacent.duration_minutes,60);
 await assert.rejects(save(supervisor,[{...newRecord(208,'2025-03-02','2025-03-02T02:30:00-05:00','2025-03-02T04:00:00-05:00'),jornada_date:'2025-02-28'}]),/Cruce/);
 await save(other,[newRecord(209,'2025-03-02','2025-03-02T02:30:00-05:00','2025-03-02T04:00:00-05:00')]);
});
test('actividad abierta reserva hasta cierre; permite planificar sin inventar fin',async()=>{
 const running=(await save(supervisor,[newRecord(210,'2026-01-01','2026-01-01T04:00:00-05:00')]))[0];
 await assert.rejects(save(supervisor,[newRecord(211,'2026-01-02','2026-01-02T04:00:00-05:00','2026-01-02T05:00:00-05:00')]),/Cruce/);
 await save(supervisor,[newRecord(212,'2026-01-02')]);
 await save(supervisor,[edit(running,{execution_end:'2026-01-01T06:00:00-05:00'})]);
 await save(supervisor,[newRecord(211,'2026-01-02','2026-01-02T04:00:00-05:00','2026-01-02T05:00:00-05:00')]);
});
test('instantes futuros no se registran como ejecución real',async()=>{
 await assert.rejects(save(supervisor,[newRecord(217,'2035-01-01','2035-01-01T08:00:00-05:00')]),/futuro/);
});
test('revisión de versión rechaza edición obsoleta de otro dispositivo',async()=>{
 const first=(await save(supervisor,[edit(planned[1],{comments:'Cambio del dispositivo A'})]))[0];
 await assert.rejects(save(supervisor,[edit(planned[1],{comments:'Cambio obsoleto del dispositivo B'})]),{code:'40001'});
 assert.equal((await user(db,supervisor,'select comments from public.work_records where id=$1',[first.id])).rows[0].comments,'Cambio del dispositivo A');
});
test('jefe asignado revisa sin cambiar horas; jefe ajeno, supervisor y pendiente no escalan',async()=>{
 await assert.rejects(review(otherChief,planned[0],'aprobado'),/no autorizado/);
 await assert.rejects(review(supervisor,planned[0],'aprobado'),/revisor/);
 await assert.rejects(save(id(4),[newRecord(213)]),/no autorizada/);
 await assert.rejects(user(db,chief,"update public.work_records set execution_end=execution_end+interval '1 minute' where id=$1",[planned[0].id]),/RPC/);
 const approved=await review(chief,planned[0],'aprobado');assert.equal(approved.status,'aprobado');
 await assert.rejects(save(supervisor,[edit(approved,{comments:'Intento de corrección'})]),/aprobado/);
 const observed=await review(chief,approved,'observado');assert.equal(observed.status,'observado');
 const corrected=(await save(supervisor,[edit(observed,{status:'enviado',comments:'Corrección solicitada'})]))[0];assert.equal(corrected.status,'enviado');
 assert.ok((await user(db,chief,'select id from public.record_audit where record_id=$1',[corrected.id])).rows.length>=5);
 assert.equal((await user(db,otherChief,'select id from public.record_audit where record_id=$1',[corrected.id])).rows.length,0);
});
test('la exclusión PostgreSQL sigue activa incluso con cambios directos de clientes antiguos',async()=>{
 await assert.rejects(user(db,supervisor,"insert into public.work_records(owner_id,department_id,kind,work_date,start_time,end_time,task_detail) values($1,$2,'tareo','2025-03-02','02:30','04:00','Entrada antigua')",[supervisor,dept]),/Cruce/);
 assert.equal((await owner(db,"select count(*)::int n from pg_constraint where conrelid='tareo360_execution.reservations'::regclass and contype='x'")).rows[0].n,1);
});
test('reintento con contenido diferente se rechaza y no suplanta propietario ni revisión',async()=>{
 const original=newRecord(214,'2032-02-01');const [stored]=await save(supervisor,[{...original,owner_id:other,department_id:id(999),record_revision:999}]);
 assert.equal(stored.owner_id,supervisor);assert.equal(stored.department_id,dept);assert.equal(stored.record_revision,0);
 await assert.rejects(save(supervisor,[{...original,execution_start:'2032-02-01T04:00:00-05:00'}]),/datos diferentes/);
 await assert.rejects(user(db,id(4),'select public.save_tareo_activities($1)',[JSON.stringify([newRecord(215)])],'anon'),{code:'42501'});
});
test('borrador incompleto conserva horas nulas y luego admite completar y auditar correcciones',async()=>{
 const [draft]=await save(supervisor,[{...newRecord(215,'2025-06-10'),task_detail:''}]);
 assert.equal(draft.task_detail,'');assert.equal(draft.execution_start,null);assert.equal(draft.execution_end,null);
 await assert.rejects(save(supervisor,[edit(draft,{status:'enviado'})]),/detalle/);
 const [submitted]=await save(supervisor,[edit(draft,{task_detail:'Inspección retrospectiva',execution_start:'2025-06-10T08:00:00-05:00',execution_end:'2025-06-10T09:00:00-05:00',status:'enviado'})]);
 assert.equal(submitted.created_at,draft.created_at);assert.ok(Date.parse(submitted.updated_at)>=Date.parse(draft.updated_at));
 const [corrected]=await save(supervisor,[edit(submitted,{execution_end:'2025-06-10T09:30:00-05:00',status:'borrador',comments:'Corrección de media hora'})]);
 assert.equal(corrected.duration_minutes,90);assert.equal(corrected.created_at,draft.created_at);
 const changes=(await owner(db,'select previous_data,new_data from public.record_audit where record_id=$1 order by changed_at',[draft.id])).rows;
 assert.ok(changes.some(a=>a.previous_data?.execution_end===submitted.execution_end&&a.new_data?.execution_end===corrected.execution_end));
 assert.ok(Date.parse(draft.created_at)>Date.parse('2025-06-10T09:30:00-05:00'));
});
test('cierre mensual exige calendario validado y respeta excepción aprobada',async()=>{
 await owner(db,"update tareo360_execution.closing_policy set mode='enforced',working_days=2,calendar_version='v-prueba'");
 await assert.rejects(save(supervisor,[newRecord(216,'2025-03-04')]),/Calendario/);
 await owner(db,"insert into tareo360_execution.closing_calendar(work_day,is_working,source,calendar_version) values ('2025-04-01',true,'Calendario de prueba','v-prueba'),('2025-04-02',true,'Calendario de prueba','v-prueba')");
 await assert.rejects(save(supervisor,[newRecord(216,'2025-03-04')]),/Mes cerrado/);
 await assert.rejects(user(db,supervisor,'select * from tareo360_execution.closing_exceptions'),{code:'42501'});
 await assert.rejects(owner(db,"insert into tareo360_execution.closing_exceptions(owner_id,work_month,allowed_until,approved_by,reason) values($1,'2025-03-01',now()+interval '1 day',$2,'Corrección retroactiva aprobada')",[supervisor,other]),/jefe o administrador/);
 await owner(db,"insert into tareo360_execution.closing_exceptions(owner_id,work_month,allowed_until,approved_by,reason) values($1,'2025-03-01',now()+interval '1 day',$2,'Corrección retroactiva aprobada')",[supervisor,chief]);
 const [saved]=await save(supervisor,[newRecord(216,'2025-03-04')]);assert.equal(saved.work_date,'2025-03-04');
 await owner(db,"update tareo360_execution.closing_policy set mode='disabled'");
 const [unrestricted]=await save(supervisor,[newRecord(218,'2025-03-05')]);assert.equal(unrestricted.work_date,'2025-03-05');
});
