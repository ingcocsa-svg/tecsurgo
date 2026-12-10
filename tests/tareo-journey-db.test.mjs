import {test,beforeEach,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist';
import {createReviewFixture,reviewId as id,reviewOwner as owner,reviewUser as user} from './fixtures/migration-review-db.mjs';

const admin=id(1),supervisor=id(3),chief=id(5),otherChief=id(6),assistant=id(7),supervisorB=id(8),dept=id(101),date='2025-03-01',OLD_BUILD=20261204170000,BUILD=20261204230000;
let db,recordB;
const at=(time)=>date+'T'+time+':00-05:00';
const record=(n,start,end,status='borrador')=>({
 client_request_id:id(n),work_date:date,jornada_date:date,status,task_detail:'Actividad '+n,
 execution_start:at(start),execution_end:at(end),unit_name:null,service_name:null,sst:null,
 parameter:'A',comments:null
});
const save=(who,rows=[],deleted=[],comment='')=>user(db,who,
 'select public.save_tareo_journey($1,$2,$3::jsonb,$4::jsonb,$5,$6) result',
 [who,date,JSON.stringify(rows),JSON.stringify(deleted),comment,BUILD]).then(r=>r.rows[0].result);
const review=(who,ownerId,status,comment,rows)=>user(db,who,
 'select public.review_tareo_journey($1,$2,$3,$4,$5::jsonb,$6) result',
 [ownerId,date,status,comment,JSON.stringify(rows.map(row=>({id:row.id,record_revision:row.record_revision}))),BUILD]).then(r=>r.rows[0].result);
const current=()=>owner(db,"select * from public.work_records where owner_id=$1 and kind='tareo' and jornada_date=$2 order by execution_start",[supervisor,date]).then(r=>r.rows);
const patchStatus=(rows,status)=>rows.map(row=>({
 id:row.id,client_request_id:row.client_request_id,expected_revision:row.record_revision,
 work_date:row.work_date,jornada_date:row.jornada_date,status,
 execution_start:row.execution_start,execution_end:row.execution_end,
 unit_name:row.unit_name,service_name:row.service_name,sst:row.sst,
 task_detail:row.task_detail,parameter:row.parameter,comments:row.comments
}));
beforeEach(async()=>{
 db=await createReviewFixture({pgliteOptions:{extensions:{btree_gist}}});
  // Match production: the legacy write guard lives in tareo_private and the production record schema includes displacements.
  await owner(db,'alter function public.prevent_unauthorized_record_change() set schema tareo_private');
  await owner(db,'alter table public.work_records add column displacements jsonb');
 await owner(db,"alter table auth.identities add column identity_data jsonb not null default '{}'::jsonb");
 for(const n of [5,6,7,8]){
  await owner(db,'insert into auth.users values($1,$2,$3,now(),now())',[id(n),`journey${n}@example.invalid`,{full_name:`Jefe ${n}`}]);
  await owner(db,"insert into auth.identities(user_id,provider,identity_data) values($1,'google',jsonb_build_object('email',$2::text,'email_verified',true))",[id(n),`journey${n}@example.invalid`]);
 }
 // Apply migrations before touching approval_status, which they introduce.
 for(const file of ['20261112214849_user_administration.sql','20261113162103_personnel_directory.sql'])
  await db.exec(await fs.readFile(new URL('../supabase/migrations/'+file,import.meta.url),'utf8'));
 await owner(db,`insert into public.personnel_directory
  (personnel_code,given_names,paternal_surname,job_title,authorized_role,department_id,authorized_email,employment_status,link_status,auth_user_id)
  values
  ('SUP-3','Persona sintética','3','Supervisor de prueba','supervisor',$1,'fixture3@example.invalid','active','linked',$2),
  ('JEF-5','Jefe','5','Jefe de prueba','jefe',$1,'journey5@example.invalid','active','linked',$3),
  ('JEF-6','Jefe','6','Jefe de prueba','jefe',$1,'journey6@example.invalid','active','linked',$4),
  ('SUP-8','Persona sintética','8','Supervisor de prueba','supervisor',$1,'fixture8@example.invalid','active','linked',$5)`,
  [dept,supervisor,chief,otherChief,supervisorB]);
 for(const [userId,name,role] of [[chief,'Jefe 5','jefe'],[otherChief,'Jefe 6','jefe'],[supervisor,'Persona sintética 3','supervisor'],[supervisorB,'Persona sintética 8','supervisor']])
  await owner(db,"update public.profiles set full_name=$2,role=$3,active=true,approval_status='approved',department_id=$4 where id=$1",[userId,name,role,dept]);
 await db.exec(await fs.readFile(new URL('../supabase/migrations/20261115194124_user_registration_requests.sql',import.meta.url),'utf8'));
 await db.exec(await fs.readFile(new URL('../supabase/migrations/20261115211925_simplified_atomic_user_approval.sql',import.meta.url),'utf8'));
 await owner(db,"select set_config('tareo360.review_mode','isolated',false)");
 await db.exec(await fs.readFile(new URL('../supabase/review/team_scope_prototype.sql',import.meta.url),'utf8'));
 await db.exec("create schema tareo360_team; create function tareo360_team.can_access_record(uuid,uuid,date,boolean) returns boolean language sql stable as $stub$ select tareo360_team_review.can_access_record($1,$2,$3,$4) $stub$");
 await owner(db,
  "insert into public.team_assignments(supervisor_id,chief_id,department_id,valid_from,verified_by,reason) values($1,$2,$3,'2000-01-01',$4,'Asignación sintética de jornada')",
  [supervisor,chief,dept,admin]);
 await owner(db,"insert into public.team_assignments(supervisor_id,chief_id,department_id,valid_from,verified_by,reason) values($1,$2,$3,'2000-01-01',$4,'Asignación sintética sección B')",[supervisorB,otherChief,dept,admin]);
 await db.exec(await fs.readFile(new URL('../supabase/review/tareo_execution_local_prototype.sql',import.meta.url),'utf8'));
 // The isolated fixture does not load the production monthly-closing policy.
 await owner(db,"create function tareo360_execution.assert_month_open(uuid,date) returns void language plpgsql as $stub$ begin return; end $stub$");
 await db.exec(await fs.readFile(new URL('../supabase/migrations/20261204170000_require_current_tareo_client_build.sql',import.meta.url),'utf8'));
 await db.exec(await fs.readFile(new URL('../supabase/migrations/20261204230000_tareo_journey_atomic_review.sql',import.meta.url),'utf8'));
 await db.exec(await fs.readFile(new URL('../supabase/migrations/20261204235900_organizational_sections_registration.sql',import.meta.url),'utf8'));
 await db.exec(await fs.readFile(new URL('../supabase/migrations/20261208180000_assistant_operational_read_only.sql',import.meta.url),'utf8'));
 await db.exec(await fs.readFile(new URL('../supabase/migrations/20261210155426_section_head_read_scope.sql',import.meta.url),'utf8'));
 await db.exec(await fs.readFile(new URL('../supabase/migrations/20261210184500_allow_section_heads_review_historical_reports.sql',import.meta.url),'utf8'));
 const sectionA=(await owner(db,"insert into public.organizational_sections(department_id,name) values($1,'SECCIÓN A') returning id",[dept])).rows[0].id;
 const sectionB=(await owner(db,"insert into public.organizational_sections(department_id,name) values($1,'SECCIÓN B') returning id",[dept])).rows[0].id;
 await owner(db,'update public.personnel_directory set section_id=$1 where auth_user_id=$2',[sectionA,chief]);
 await owner(db,'update public.personnel_directory set section_id=$1 where auth_user_id=$2',[sectionA,supervisor]);
 await owner(db,'update public.personnel_directory set section_id=$1 where auth_user_id=$2',[sectionB,otherChief]);
 await owner(db,'update public.personnel_directory set section_id=$1 where auth_user_id=$2',[sectionB,supervisorB]);
 await owner(db,"insert into public.personnel_directory(personnel_code,given_names,paternal_surname,job_title,authorized_role,department_id,authorized_email,employment_status,link_status,auth_user_id) values('AST-7','Asistente','Operativo','Asistente operativo','asistente_operativo',$1,'journey7@example.invalid','active','linked',$2)",[dept,assistant]);
 await owner(db,"update public.profiles set full_name='Asistente Operativo',role='asistente_operativo',active=true,approval_status='approved',department_id=$2 where id=$1",[assistant,dept]);
 recordB=(await user(db,supervisorB,"insert into public.work_records(owner_id,department_id,kind,work_date,task_detail,contractor,sst) values($1,$2,'salida',$3,'Registro de sección B','Contratista de prueba','SST-001') returning id",[supervisorB,dept,date])).rows[0].id;

});
afterEach(async()=>{await db?.close();db=undefined});


test('los clientes anteriores mantienen compatibilidad sin permitir estados ni revisiones parciales',async()=>{
 const inserted=await save(supervisor,[record(300,'04:00','05:00'),record(301,'05:00','06:00')]);
 await assert.rejects(user(db,supervisor,
  'select public.save_tareo_activities($1::jsonb,$2::bigint)',
  [JSON.stringify(patchStatus([inserted[0]],'enviado')),OLD_BUILD]),/Todas las actividades de una jornada/);
 assert.ok((await current()).every(row=>row.status==='borrador'));
 const sent=await save(supervisor,patchStatus(inserted,'enviado'));
 const legacyReview=await user(db,chief,
  'select public.review_tareo_activity($1,$2,$3,$4) result',
  [sent[0].id,'aprobado',sent[0].record_revision,OLD_BUILD]);
 assert.equal(legacyReview.rows[0].result.status,'aprobado');
 assert.ok((await current()).every(row=>row.status==='aprobado'));
});
test('el corte final bloquea clientes antiguos y RPC directos por actividad',async()=>{
 await owner(db,'select 1');
 await db.exec(await fs.readFile(new URL('../supabase/migrations/20261204230100_tareo_journey_cutover.sql',import.meta.url),'utf8'));
 await assert.rejects(user(db,supervisor,
  'select public.save_tareo_journey($1,$2,$3::jsonb,$4::jsonb,$5,$6)',
  [supervisor,date,'[]','[]','',OLD_BUILD]));
 await assert.rejects(user(db,supervisor,
  'select public.save_tareo_activities($1::jsonb,$2::bigint)',
  [JSON.stringify([record(399,'06:00','07:00')]),BUILD]),/guardado atómico de la jornada/);
 await assert.rejects(user(db,chief,
  'select public.review_tareo_activity($1,$2,$3,$4)',
  [id(999),'aprobado',0,BUILD]),/jornada completa/);
});

test('una jornada guarda varias actividades y elimina una con auditoría y liberación de reserva',async()=>{
 const inserted=await save(supervisor,[record(301,'08:00','09:00'),record(302,'09:00','10:00'),record(303,'10:00','11:00')],[],'Comentario general');
 assert.equal(inserted.length,3);
 assert.ok(inserted.every(row=>row.journey_comment==='Comentario general'));
 const remove=inserted[1];
 const remaining=await save(supervisor,[],[{id:remove.id,expected_revision:remove.record_revision}],'Comentario general');
 assert.equal(remaining.length,2);
 assert.ok(!remaining.some(row=>row.id===remove.id));
 assert.equal((await owner(db,'select count(*)::int n from public.record_audit where record_id=$1 and action=\'DELETE\'',[remove.id])).rows[0].n,1);
 assert.equal((await owner(db,'select count(*)::int n from tareo360_execution.reservations where record_id=$1',[remove.id])).rows[0].n,0);
});

test('el borrado directo queda bloqueado y solo se permite dentro del guardado atómico',async()=>{
 const [row,keep]=await save(supervisor,[record(298,'07:00','08:00'),record(299,'08:00','09:00')]);
 const direct=await user(db,supervisor,'delete from public.work_records where id=$1 returning id',[row.id]).catch(error=>({rows:[],error}));
 assert.ok(direct.error||direct.rows.length===0,'El DELETE directo no debe quitar filas');
 assert.equal((await current()).length,2);
 const remaining=await save(supervisor,[],[{id:row.id,expected_revision:row.record_revision}]);
 assert.equal(remaining.length,1);assert.equal(remaining[0].id,keep.id);
});
test('la jornada nunca queda vacía y una actividad enviada no se puede eliminar',async()=>{
 const inserted=await save(supervisor,[record(304,'12:00','13:00'),record(305,'13:00','14:00')]);
 await assert.rejects(save(supervisor,[],inserted.map(row=>({id:row.id,expected_revision:row.record_revision}))),/conservar al menos una actividad/);
 assert.equal((await current()).length,2);
 const sent=await save(supervisor,patchStatus(inserted,'enviado'));
 await assert.rejects(save(supervisor,[],[{id:sent[0].id,expected_revision:sent[0].record_revision}]),/Solo puedes corregir jornadas en borrador u observadas/);
 assert.equal((await current()).filter(row=>row.status==='enviado').length,2);
});

test('el jefe observa y aprueba la jornada completa en una sola transacción',async()=>{
 const inserted=await save(supervisor,[record(306,'15:00','16:00'),record(307,'16:00','17:00')],[],'Resumen');
 const sent=await save(supervisor,patchStatus(inserted,'enviado'),[],'Resumen');
 assert.equal(sent.length,2);
 const observed=await review(chief,supervisor,'observado','Completar el detalle de la segunda actividad',sent);
 assert.equal(observed.length,2);
 assert.ok(observed.every(row=>row.status==='observado'&&row.review_comment==='Completar el detalle de la segunda actividad'));
 const expanded=await save(supervisor,[record(311,'17:00','18:00','observado')],[],'Resumen');
 assert.equal(expanded.length,3);
 assert.ok(expanded.every(row=>row.status==='observado'&&row.review_comment==='Completar el detalle de la segunda actividad'));
 const corrected=await save(supervisor,patchStatus(expanded,'enviado'),[],'Resumen corregido');
 assert.ok(corrected.every(row=>row.status==='enviado'&&row.review_comment===null));
 const approved=await review(chief,supervisor,'aprobado','',corrected);
 assert.ok(approved.every(row=>row.status==='aprobado'&&row.review_comment===null));
 assert.ok((await owner(db,'select count(*)::int n from public.record_audit where record_id=any($1::uuid[])',[approved.map(row=>row.id)])).rows[0].n>=6);
});

test('la revisión fuera de la asignación y las revisiones obsoletas se rechazan',async()=>{
 const inserted=await save(supervisor,[record(308,'18:00','19:00')]);
 const sent=await save(supervisor,patchStatus(inserted,'enviado'));
 await assert.rejects(review(otherChief,supervisor,'aprobado','',sent));
 await user(db,supervisor,`with context as materialized (select set_config('tareo360.client_build',$2,true),set_config('tareo360.execution_rpc','authorized',true)) update public.work_records set record_revision=record_revision+1 from context where id=$1`,[sent[0].id,String(BUILD)]);
 await assert.rejects(review(chief,supervisor,'aprobado','',sent),{code:'40001'});
 assert.equal((await current())[0].status,'enviado');
});

test('una jornada histórica con estados mixtos se conserva y no se normaliza automáticamente',async()=>{
 const inserted=await save(supervisor,[record(309,'20:00','21:00'),record(310,'21:00','22:00')]);
 await user(db,supervisor,"select set_config('tareo360.client_build',$1,false),set_config('tareo360.execution_rpc','authorized',false)",[String(BUILD)]);
 await user(db,supervisor,"update public.work_records set status='enviado' where id=$1",[inserted[1].id]);
 await assert.rejects(save(supervisor,[],[],'No sobrescribir'),/estados históricos mixtos/);
 const rows=await current();
 assert.deepEqual(rows.map(row=>row.status).sort(),['borrador','enviado']);
});


test('el jefe actual puede observar reportes históricos de un supervisor asignado hoy',async()=>{
 const inserted=await save(supervisor,[record(312,'22:00','23:00')]);
 const sent=await save(supervisor,patchStatus(inserted,'enviado'));
 const assignment=(await owner(db,"select id,revision from public.team_assignments where chief_id=$1 and supervisor_id=$2 and valid_until is null",[chief,supervisor])).rows[0];
 const today=(await owner(db,"select (current_timestamp at time zone 'America/Lima')::date::text today")).rows[0].today;
 await user(db,admin,"select public.admin_close_team_assignment($1,$2,$3::date,$4)",[assignment.id,assignment.revision,today,'Renovar vigencia para validar revisión histórica']);
 await user(db,admin,"select public.admin_create_team_assignment($1,$2,$3::date,$4)",[supervisor,chief,today,'Asignación actual para revisar reportes históricos']);
 const access=await user(db,chief,"select tareo360_team.can_access_record($1,$2,$3,true) allowed",[supervisor,dept,date]);
 assert.equal(access.rows[0].allowed,true);
 const observed=await review(chief,supervisor,'observado','Completar el detalle pendiente del reporte',sent);
 assert.ok(observed.every(row=>row.status==='observado'));
});

test('una Salida enviada queda bloqueada al supervisor hasta que el jefe la observe',async()=>{
 const displacement=[{scheduled_time:'07:00',start_time:'07:05',end_time:'08:00',incidents:'',comments:'',contractor:'Contratista de prueba',foreman:'Capataz de prueba',activity:'Actividad de prueba',activity_catalog_id:null,activity_department_id:null,sst:'SST-001',status:'REALIZADA',start_next_day:false,arrival_next_day:false}];
 await user(db,supervisorB,"update public.work_records set status='enviado',displacements=$2::jsonb where id=$1 returning id",[recordB,JSON.stringify(displacement)]);
 await assert.rejects(user(db,supervisorB,"update public.work_records set task_detail='Edición antes de observación' where id=$1",[recordB]),/espera que el jefe de sección lo observe/i);
 const observed=await user(db,otherChief,"update public.work_records set status='observado',review_comment='Completar la actividad operativa del desplazamiento' where id=$1 returning status",[recordB]);
 assert.equal(observed.rows[0].status,'observado');
 const corrected=await user(db,supervisorB,"update public.work_records set task_detail='Actividad completada por el supervisor' where id=$1 returning status,task_detail",[recordB]);
 assert.equal(corrected.rows[0].status,'observado');
 assert.equal(corrected.rows[0].task_detail,'Actividad completada por el supervisor');
});

test('el jefe solo consulta su sección y el asistente consulta el departamento',async()=>{
 assert.equal((await user(db,chief,'select id from public.work_records where id=$1',[recordB])).rows.length,0);
 assert.equal((await user(db,otherChief,'select id from public.work_records where id=$1',[recordB])).rows.length,1);
 assert.equal((await user(db,assistant,'select id from public.work_records where id=$1',[recordB])).rows.length,1);
 const originalSalida=(await user(db,assistant,'select task_detail from public.work_records where id=$1',[recordB])).rows[0].task_detail;
 const blockedSalida=await user(db,assistant,'update public.work_records set task_detail=$2 where id=$1 returning id',[recordB,'No editar salida']);
 assert.equal(blockedSalida.rows.length,0);
 assert.equal((await user(db,assistant,'select task_detail from public.work_records where id=$1',[recordB])).rows[0].task_detail,originalSalida);
 const own=await save(supervisor,[record(810,'07:00','08:00')]);
 const sent=await save(supervisor,patchStatus(own,'enviado'));
 assert.equal((await user(db,assistant,'select id from public.work_records where id=$1',[sent[0].id])).rows.length,1);
 await assert.rejects(review(assistant,supervisor,'observado','Revisar sustento y completar evidencia operativa',sent),/solo lectura|permiso|autoriz/i);
 await assert.rejects(review(assistant,supervisor,'aprobado','',sent),/asistente|observ|autoriz|permiso/i);
 const blockedObservation=await user(db,assistant,"update public.work_records set status='observado',review_comment='No permitido por el asistente' where id=$1 returning id",[sent[0].id]);
 assert.equal(blockedObservation.rows.length,0);
 const blockedTask=await user(db,assistant,'update public.work_records set task_detail=$2 where id=$1 returning id',[sent[0].id,'Cambio no autorizado']);
 assert.equal(blockedTask.rows.length,0);
 const blockedApproval=await user(db,assistant,'update public.work_records set status=$2 where id=$1 returning id',[sent[0].id,'aprobado']);
 assert.equal(blockedApproval.rows.length,0);
 const unchanged=(await user(db,assistant,'select status,task_detail from public.work_records where id=$1',[sent[0].id])).rows[0];
 assert.equal(unchanged.status,'enviado');
 assert.equal(unchanged.task_detail,sent[0].task_detail);
 await assert.rejects(user(db,assistant,"insert into public.work_records(owner_id,department_id,kind,work_date,task_detail,contractor,sst) values($1,$2,'salida',$3,'No permitido','Contratista de prueba','SST-001')",[assistant,dept,date]),/policy|row-level|permiso|insert|solo lectura/i);
});

test('el corte V9 conserva datos históricos y exige las reglas nuevas en registros nuevos',async()=>{
 await owner(db,'select 1');
 await db.exec(await fs.readFile(new URL('../supabase/migrations/20261204230100_tareo_journey_cutover.sql',import.meta.url),'utf8'));
 const saveAt=(jornada,rows)=>user(db,supervisor,
  'select public.save_tareo_journey($1,$2,$3::jsonb,$4::jsonb,$5,$6) result',
  [supervisor,jornada,JSON.stringify(rows),'[]','',BUILD]).then(r=>r.rows[0].result);
 const atDate=(n,jornada,patch={})=>({...record(n,'08:00','09:00'),work_date:jornada,jornada_date:jornada,execution_start:jornada+'T08:00:00-05:00',execution_end:jornada+'T09:00:00-05:00',...patch});
 const editable=(row,patch={})=>({id:row.id,client_request_id:row.client_request_id,expected_revision:row.record_revision,work_date:row.work_date,jornada_date:row.jornada_date,status:row.status,execution_start:row.execution_start,execution_end:row.execution_end,unit_name:row.unit_name,service_name:row.service_name,sst:row.sst,task_detail:row.task_detail,parameter:row.parameter,comments:row.comments,...patch});

 // Simulate records saved before the V9 database guard existed.
 const legacySent=await saveAt(date,[
  atDate(910,date,{execution_start:date+'T08:00:00-05:00',execution_end:date+'T09:00:00-05:00',status:'enviado',parameter:'A',service_name:null,task_detail:'Supervisión histórica A'}),
  atDate(911,date,{execution_start:date+'T09:00:00-05:00',execution_end:date+'T10:00:00-05:00',status:'enviado',parameter:'F',task_detail:'Almuerzo',service_name:'Actividad histórica',sst:'5040887'})
 ]);
 const draftDate='2025-03-02';
 const legacyDraft=await saveAt(draftDate,[
  atDate(912,draftDate,{execution_start:draftDate+'T08:00:00-05:00',execution_end:draftDate+'T09:00:00-05:00',status:'borrador',parameter:'F',task_detail:'Almuerzo',service_name:'Actividad histórica',sst:'5040887'}),
  atDate(913,draftDate,{execution_start:draftDate+'T09:00:00-05:00',execution_end:draftDate+'T10:00:00-05:00',status:'borrador',parameter:'F',task_detail:'Descanso'})
 ]);

 await owner(db,'select 1');
 await db.exec(await fs.readFile(new URL('../supabase/migrations/20261205230000_enforce_tareo_v9_business_rules.sql',import.meta.url),'utf8'));

 // Existing submitted rows remain reviewable with their original values and IDs.
 const approved=await review(chief,supervisor,'aprobado','',legacySent);
 assert.deepEqual(approved.map(row=>row.id),legacySent.map(row=>row.id));
 assert.equal(approved[0].service_name,null);
 assert.equal(approved[1].service_name,'Actividad histórica');
 assert.equal(approved[1].sst,'5040887');
 assert.ok(approved.every(row=>row.status==='aprobado'));

 // Legacy F drafts remain editable without silently erasing their old values.
 const edited=await saveAt(draftDate,legacyDraft.map(row=>editable(row,{comments:'Corrección compatible'})));
 assert.equal(edited[0].service_name,'Actividad histórica');
 assert.equal(edited[0].sst,'5040887');
 assert.equal(edited[1].task_detail,'Descanso');

 // Each legacy field can be corrected incrementally; untouched legacy values survive.
 const serviceFixed=await saveAt(draftDate,[editable(edited[0],{service_name:null})]);
 assert.equal(serviceFixed.find(row=>row.id===edited[0].id)?.sst,'5040887');
 const sstFixed=await saveAt(draftDate,[editable(serviceFixed.find(row=>row.id===edited[0].id),{sst:null})]);
 assert.equal(sstFixed.find(row=>row.id===edited[0].id)?.service_name,null);
 assert.equal(sstFixed.find(row=>row.id===edited[0].id)?.sst,null);
 const detailFixed=await saveAt(draftDate,[editable(edited[1],{task_detail:'Almuerzo'})]);
 assert.equal(detailFixed.find(row=>row.id===edited[1].id)?.task_detail,'Almuerzo');

 // New rows remain strict: F cannot carry operational data and A needs service when submitted.
 await assert.rejects(saveAt('2025-03-03',[atDate(914,'2025-03-03',{parameter:'F',task_detail:'Almuerzo',service_name:'Actividad no permitida'})]),/no admite actividad operativa ni SST\/INC/i);
 await assert.rejects(saveAt('2025-03-04',[atDate(915,'2025-03-04',{parameter:'F',task_detail:'Almuerzo',sst:'5040887'})]),/no admite actividad operativa ni SST\/INC/i);
 await assert.rejects(saveAt('2025-03-05',[atDate(916,'2025-03-05',{parameter:'F',task_detail:'Descanso'})]),/detalle debe ser Almuerzo/i);
 await assert.rejects(saveAt('2025-03-06',[atDate(917,'2025-03-06',{status:'enviado'})]),/actividad operativa del bloque A/i);

 const lunch=await saveAt('2025-03-07',[atDate(918,'2025-03-07',{parameter:'F',task_detail:'Almuerzo'})]);
 assert.equal(lunch[0].task_detail,'Almuerzo');
 const submitted=await saveAt('2025-03-08',[atDate(919,'2025-03-08',{status:'enviado',service_name:'Supervisión efectiva en campo'})]);
 assert.equal(submitted[0].status,'enviado');

 const future=(await owner(db,"select ((now() at time zone 'America/Lima')::date+1)::text as future_date")).rows[0].future_date;
 await assert.rejects(saveAt(future,[atDate(920,future,{execution_start:null,execution_end:null,task_detail:''})]),/fecha de inicio del Tareo no puede ser futura/i);
});
