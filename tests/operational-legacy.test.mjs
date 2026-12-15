import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import {PGlite} from '@electric-sql/pglite';
import {installTareoPrivateSchema} from './fixtures/tareo-private-schema.mjs';
import {reviewId as id,reviewUser as user,reviewOwner as owner} from './fixtures/migration-review-db.mjs';

const module={exports:{}};
new Function('exports','module',ts.transpileModule(fs.readFileSync(new URL('../src/operationalRecords.ts',import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText)(module.exports,module);
const {saveOperationalRecord,validateOperationalRecord,operationalDetailsEditable,operationalReviewAllowed}=module.exports;
const admin=id(1),supervisor=id(2),other=id(3),pending=id(4),A=id(101),B=id(102);
const db=new PGlite();let historical,teamRecord,authorizationSourceBefore;
const actor=(who,role='supervisor',department=A)=>({id:who,role,department_id:department,active:true});
const draft=(who,department=A)=>({owner_id:who,department_id:department,kind:'tareo',work_date:'2026-11-12',status:'borrador',task_detail:'Validación sintética local',shift:'',start_time:'',end_time:'',duration_minutes:null,crew:null});
test('tareo v1 valida ejecución real y conserva la validación horaria antigua',()=>{
 const current={...draft(supervisor),execution_version:1,execution_start:null,execution_end:null};
 assert.equal(validateOperationalRecord(current,actor(supervisor)),null);
 assert.equal(validateOperationalRecord({...current,execution_start:'2026-11-12T09:00:00.000Z'},actor(supervisor)),null);
 assert.match(validateOperationalRecord({...current,status:'enviado'},actor(supervisor)),/Completa el horario real/);
 assert.equal(validateOperationalRecord({...current,status:'enviado',execution_start:'2026-11-12T09:00:00.000Z',execution_end:'2026-11-12T10:00:00.000Z'},actor(supervisor)),null);
 assert.match(validateOperationalRecord({...current,execution_start:'fecha-inválida'},actor(supervisor)),/correctamente/);
 assert.match(validateOperationalRecord({...current,execution_start:'2026-11-12T10:00:00.000Z',execution_end:'2026-11-12T09:00:00.000Z'},actor(supervisor)),/posterior/);
 assert.match(validateOperationalRecord({...draft(supervisor),start_time:'09:00'},actor(supervisor)),/Completa inicio y fin/);
});
const acompCatalog=[{id:'activity-1',kind:'actividad',name:'Supervisión de campo',department_id:A,active:true},{id:'contractor-1',kind:'contratista',name:'Contratista A',department_id:A,active:true}];
const validAcomp={...draft(supervisor,A),kind:'acompanamiento',status:'enviado',contractor:'Contratista A',foreman:'Capataz A',task_detail:'Supervisión de campo',sst:'SST-001',start_time:'08:00',end_time:'12:00',duration_minutes:210,crew:{capataz:1,operario:2,conductor:0,empalmador:0,conductor_grua:0,tecnico:0,ayudante:0,otro:0},accompaniment_data:{base:'Base A',work:'Zona 1',activity:'Supervisión de campo',activity_catalog_id:'activity-1',activity_department_id:A,ssts:['SST-001'],details:[{type:'TRABAJO OPERATIVO',start_time:'08:00',end_time:'10:00',start_next_day:false,end_next_day:false,description:'Supervisión de cuadrilla',incident:''},{type:'VERIFICACIÓN',start_time:'10:30',end_time:'12:00',start_next_day:false,end_next_day:false,description:'Verificación de trabajo',incident:'Sin hallazgos'}],incidents:[]}};
test('Acompañamiento V9 valida cabecera, cuadrilla y varios intervalos',()=>{
 assert.equal(validateOperationalRecord(validAcomp,actor(supervisor),acompCatalog),null);
 assert.match(validateOperationalRecord({...validAcomp,accompaniment_data:{...validAcomp.accompaniment_data,details:[validAcomp.accompaniment_data.details[0],{...validAcomp.accompaniment_data.details[1],start_time:'09:30'}]}},actor(supervisor),acompCatalog),/superponen/);
 assert.match(validateOperationalRecord({...validAcomp,accompaniment_data:{...validAcomp.accompaniment_data,activity_catalog_id:null}},actor(supervisor),acompCatalog),/catálogo/);
 assert.equal(validateOperationalRecord({...validAcomp,accompaniment_data:{...validAcomp.accompaniment_data,activity:'Actividad de campo manual',activity_catalog_id:null,activity_department_id:null}},actor(supervisor),acompCatalog),null);
 assert.match(validateOperationalRecord({...validAcomp,accompaniment_data:{...validAcomp.accompaniment_data,activity:' ',activity_catalog_id:null,activity_department_id:null}},actor(supervisor),acompCatalog),/actividad operativa/);
 assert.match(validateOperationalRecord({...validAcomp,accompaniment_data:{...validAcomp.accompaniment_data,activity_catalog_id:'inexistente'}},actor(supervisor),acompCatalog),/no está activa/);
 assert.match(validateOperationalRecord({...validAcomp,crew:{capataz:0,operario:0}},actor(supervisor),acompCatalog),/composición/);
 assert.match(validateOperationalRecord({...validAcomp,task_detail:'',accompaniment_data:{...validAcomp.accompaniment_data,activity:''}},actor(supervisor),acompCatalog),/Selecciona o escribe una actividad operativa/);
 assert.match(validateOperationalRecord({...validAcomp,accompaniment_data:{...validAcomp.accompaniment_data,details:[{...validAcomp.accompaniment_data.details[0],start_time:'00:00',end_time:'23:59',start_next_day:false,end_next_day:false},{...validAcomp.accompaniment_data.details[1],start_time:'00:00',end_time:'00:01',start_next_day:true,end_next_day:true}]}},actor(supervisor),acompCatalog),/superponen|duración acumulada/);
});
test('Acompañamiento permite guardar borradores incompletos',()=>{
 const incomplete={...draft(supervisor,A),kind:'acompanamiento',status:'borrador',task_detail:'',contractor:'',foreman:'',accompaniment_data:{base:'',work:'',activity:'',activity_catalog_id:null,activity_department_id:null,ssts:[],details:[]}};
 assert.equal(validateOperationalRecord(incomplete,actor(supervisor),acompCatalog),null);
});

function clientFor(who,{denyRead=false}={}){
 const calls=[];return {calls,from(table){assert.equal(table,'work_records');let method='read',payload=null,target=null;
  const q={insert(value){method='insert';payload=value;return q},update(value){method='update';payload=value;return q},eq(column,value){assert.equal(column,'id');target=value;return q},select(){return q},async single(){
   calls.push(method);try{
    if(method==='read'&&denyRead)return {data:null,error:{code:'42501',message:'Lectura denegada'}};
    let result;
    if(method==='read')result=await user(db,who,'select * from public.work_records where id=$1',[target]);
    else{const columns=Object.keys(payload);assert.ok(columns.every(c=>/^[a-z_]+$/.test(c)));const values=Object.values(payload);
     result=method==='insert'?await user(db,who,`insert into public.work_records(${columns.join(',')}) values(${columns.map((_,i)=>'$'+(i+1)).join(',')}) returning id`,values):await user(db,who,`update public.work_records set ${columns.map((c,i)=>c+'=$'+(i+1)).join(',')} where id=$${values.length+1} returning id`,[...values,target]);
    }
    // PGlite exposes date as Date; the real PostgREST response is YYYY-MM-DD.
    const data=result.rows[0];if(data?.work_date instanceof Date)data.work_date=data.work_date.toISOString().slice(0,10);
    return result.rows.length===1?{data,error:null}:{data:null,error:{code:'PGRST116',message:'No se encontró una fila autorizada'}};
   }catch(e){return {data:null,error:{code:e.code,message:e.message}}}
  }};return q;
 }};
}
before(async()=>{
 await db.exec(`create role anon;create role authenticated;create schema auth;grant usage on schema auth to anon,authenticated;
  create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;`);
 await installTareoPrivateSchema(db);
 // Reconstruct the 12 actual policy expressions supplied by the user's
 // independent connection on 2026-11-12, solely in this in-memory database.
 const policies=JSON.parse(fs.readFileSync(new URL('./fixtures/remote-policy-snapshot.json',import.meta.url),'utf8'));
 assert.equal(policies.length,12);
 for(const policy of policies){
  assert.ok(['catalog_items','departments','profiles','record_audit','work_records'].includes(policy.tablename));
  assert.match(policy.policyname,/^[a-z_]+$/);assert.equal(policy.permissive,'PERMISSIVE');assert.equal(policy.roles,'{authenticated}');
  const actual=(await db.query('select polcmd,polpermissive from pg_policy where polrelid=to_regclass($1) and polname=$2',['public.'+policy.tablename,policy.policyname])).rows[0];
  assert.equal(actual.polcmd,{SELECT:'r',INSERT:'a',UPDATE:'w'}[policy.cmd]);assert.equal(actual.polpermissive,true);
  await db.exec(`alter policy ${policy.policyname} on public.${policy.tablename} to authenticated${policy.qual?' using ('+policy.qual+')':''}${policy.with_check?' with check ('+policy.with_check+')':''}`);
 }
 await db.exec('alter function public.prevent_unauthorized_record_change() set schema tareo_private');
 authorizationSourceBefore=(await owner(db,"select prosrc from pg_proc where oid='tareo_private.prevent_unauthorized_record_change()'::regprocedure")).rows[0].prosrc;
 await db.exec(fs.readFileSync(new URL('../supabase/migrations/20261202110000_work_records_salidas_displacements.sql',import.meta.url),'utf8'));
 await db.exec(fs.readFileSync(new URL('../supabase/migrations/20261207023459_allow_incomplete_salida_drafts.sql',import.meta.url),'utf8'));
 await db.exec(fs.readFileSync(new URL('../supabase/migrations/20261207050000_work_records_accompaniment_v9.sql',import.meta.url),'utf8'));
 const authorizationSourceAfter=(await owner(db,"select prosrc from pg_proc where oid='tareo_private.prevent_unauthorized_record_change()'::regprocedure")).rows[0].prosrc;
 assert.match(authorizationSourceAfter,/new\.accompaniment_data/);
 assert.match(authorizationSourceAfter,/old\.accompaniment_data/);

 await db.exec('grant select,insert,update on all tables in schema public to authenticated');
 await owner(db,"insert into public.departments(id,name) values($1,'Área A local'),($2,'Área B local')",[A,B]);
 for(const n of [1,2,3,4])await owner(db,'insert into auth.users values($1,$2,$3)',[id(n),`legado${n}@example.invalid`,{full_name:'Prueba de compatibilidad local'}]);
 await owner(db,"update public.profiles set active=true,role=case when id=$1 then 'admin' else 'supervisor' end,department_id=case when id=$1 then null when id=$2 then $4::uuid else $3::uuid end where id<>$5",[admin,other,A,B,pending]);
});
after(async()=>{await db.close()});

test('Acompañamiento V9 guarda y confirma los detalles JSON en work_records',async()=>{
 const client=clientFor(supervisor);
 const saved=await saveOperationalRecord(client,validAcomp,actor(supervisor),acompCatalog);
 assert.deepEqual(saved.accompaniment_data,validAcomp.accompaniment_data);
 assert.deepEqual(client.calls,['insert','read']);
});


test('Acompañamiento V9 envía actividad manual y conserva todos sus intervalos',async()=>{
 const activity='CONEXION TIPO IV';
 const details=Array.from({length:17},(_,i)=>({type:'TRASLADO',start_time:`${String(7+Math.floor(i/2)).padStart(2,'0')}:${i%2?'30':'00'}`,end_time:`${String(7+Math.floor((i+1)/2)).padStart(2,'0')}:${(i+1)%2?'30':'00'}`,start_next_day:false,end_next_day:false,description:`Actividad ${i+1}`,incident:''}));
 const custom={...validAcomp,work_date:'2026-11-10',task_detail:activity,start_time:'07:00',end_time:'15:30',duration_minutes:510,accompaniment_data:{...validAcomp.accompaniment_data,activity,activity_catalog_id:null,activity_department_id:null,details}};
 const saved=await saveOperationalRecord(clientFor(supervisor),custom,actor(supervisor),acompCatalog);
 assert.equal(saved.status,'enviado');assert.equal(saved.task_detail,activity);assert.deepEqual(saved.accompaniment_data,custom.accompaniment_data);
});

test('Acompañamiento V9 permite escribir y guardar una contratista fuera del catálogo',async()=>{
 const contractor='CONTRATISTA NUEVA S.A.C.';
 const custom={...validAcomp,contractor};
 assert.equal(validateOperationalRecord(custom,actor(supervisor),acompCatalog),null);
 const saved=await saveOperationalRecord(clientFor(supervisor),custom,actor(supervisor),acompCatalog);
 assert.equal(saved.contractor,contractor);
});

test('Supabase admite borradores incompletos de Acompañamiento V9',async()=>{
 const incomplete={...draft(supervisor,A),kind:'acompanamiento',status:'borrador',task_detail:'',contractor:'',foreman:'',crew:{capataz:0,operario:0},accompaniment_data:{base:'',work:'',activity:'',activity_catalog_id:null,activity_department_id:null,ssts:[],details:[],incidents:[]}};
 const client=clientFor(supervisor);
 const saved=await saveOperationalRecord(client,incomplete,actor(supervisor),acompCatalog);
 assert.equal(saved.status,'borrador');
 assert.equal(saved.contractor,null);
 assert.deepEqual(saved.accompaniment_data,incomplete.accompaniment_data);
});
test('el esquema original permite crear y releer un tareo de administrador sin departamento ni RPC',async()=>{
 assert.equal((await owner(db,"select exists(select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='revision') present")).rows[0].present,false);
 assert.equal((await owner(db,"select to_regprocedure('public.admin_manage_user(uuid,text,text,uuid,text,bigint,text,text)') is null absent")).rows[0].absent,true);
 const client=clientFor(admin);const saved=await saveOperationalRecord(client,draft(admin,null),actor(admin,'admin',null));
 assert.deepEqual(client.calls,['insert','read']);assert.equal(saved.department_id,null);assert.equal(saved.owner_id,admin);assert.equal(saved.work_date,'2026-11-12');assert.equal(saved.start_time,null);assert.equal(saved.end_time,null);
 assert.equal((await user(db,admin,'select * from public.work_records where id=$1',[saved.id])).rows[0].task_detail,'Validación sintética local');
});

test('UPDATE permite al administrador editar un registro ajeno sin ejecutar la ruta INSERT',async()=>{
 historical=await saveOperationalRecord(clientFor(supervisor),draft(supervisor),actor(supervisor));
 const client=clientFor(admin);const saved=await saveOperationalRecord(client,{...historical,task_detail:'Revisión administrativa local'},actor(admin,'admin',null));
 assert.deepEqual(client.calls,['update','read']);assert.equal(saved.id,historical.id);assert.equal(saved.owner_id,supervisor);assert.equal(saved.department_id,A);assert.equal(saved.task_detail,'Revisión administrativa local');
});

test('fecha inválida, propietario ajeno, departamento cruzado y horario incompleto se rechazan antes de escribir',async()=>{
 const client=clientFor(supervisor);for(const record of [
  {...draft(supervisor),work_date:'2026-02-30'}, {...draft(other)}, {...draft(supervisor,B)}, {...draft(supervisor),start_time:'09:00'}, {...draft(supervisor),start_time:'25:00',end_time:'26:00'}, {...draft(supervisor),task_detail:'',status:'enviado'},
 ])await assert.rejects(saveOperationalRecord(client,record,actor(supervisor)));
 assert.equal(client.calls.length,0);
});

test('denegación RLS real de una cuenta pendiente no se presenta como persistencia exitosa',async()=>{
 const client=clientFor(pending);await assert.rejects(saveOperationalRecord(client,draft(pending),actor(pending)));
 assert.deepEqual(client.calls,['insert']);assert.equal((await owner(db,'select count(*)::int n from public.work_records where owner_id=$1',[pending])).rows[0].n,0);
});

test('un fallo de lectura posterior informa del ID aceptado y no declara éxito',async()=>{
 const client=clientFor(supervisor,{denyRead:true});await assert.rejects(saveOperationalRecord(client,draft(supervisor),actor(supervisor)),/Supabase aceptó el registro .*Actualiza la consulta/);
 assert.deepEqual(client.calls,['insert','read']);
});

test('catálogos del esquema original son globales para activos y no admiten escritura del supervisor',async()=>{
 await owner(db,"insert into public.catalog_items(kind,name,department_id) values('unidad','Catálogo de B',$1)",[B]);
 assert.equal((await user(db,supervisor,'select * from public.catalog_items')).rows.length,1);
 await assert.rejects(user(db,supervisor,"insert into public.catalog_items(kind,name) values('unidad','No autorizado')"),{code:'42501'});
});

test('diagnóstico: las políticas remotas comunicadas conservan lectura, edición y auditoría por propietario tras un traslado',async()=>{
 await owner(db,'update public.profiles set department_id=$1 where id=$2',[B,supervisor]);
 assert.equal((await user(db,supervisor,'select * from public.work_records where id=$1',[historical.id])).rows.length,1,'Reproduce el acceso por propietario fuera del departamento actual');
 assert.equal((await user(db,supervisor,"update public.work_records set comments='Edición después del traslado' where id=$1 returning id",[historical.id])).rows.length,1);
 assert.ok((await user(db,supervisor,'select * from public.record_audit where record_id=$1',[historical.id])).rows.length>0);
 assert.equal((await user(db,other,'select * from public.work_records where id=$1',[historical.id])).rows.length,0);
 teamRecord=await saveOperationalRecord(clientFor(other),draft(other,B),actor(other,'supervisor',B));
 assert.equal((await user(db,supervisor,'select * from public.work_records where id=$1',[teamRecord.id])).rows.length,0,'El supervisor tampoco ve el equipo de su departamento actual');
 await owner(db,'update public.profiles set active=false where id=$1',[supervisor]);
 assert.equal((await user(db,supervisor,'select * from public.work_records')).rows.length,0);
 assert.equal((await user(db,supervisor,'select * from public.record_audit')).rows.length,0,'La política remota ya exige actividad, sin rama changed_by');
 await owner(db,'update public.profiles set active=true where id=$1',[supervisor]);
});

test('el parche RLS operativo independiente cierra el traslado sin columnas ni RPC administrativas',async()=>{
 const before=(await owner(db,"select p.oid,pg_get_functiondef(p.oid) body,p.proacl::text from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='tareo_private' order by p.oid")).rows;
 // The synthetic default owner plays postgres, as independently reported.
 assert.equal((await owner(db,'select current_user')).rows[0].current_user,'postgres');
 await owner(db,'select 1');await db.exec(fs.readFileSync(new URL('../supabase/review/operational_rls_patch.sql',import.meta.url),'utf8'));
 assert.equal((await user(db,supervisor,'select * from public.work_records where id=$1',[historical.id])).rows.length,0);
 assert.equal((await user(db,supervisor,"update public.work_records set comments='Área anterior' where id=$1 returning id",[historical.id])).rows.length,0);
 assert.equal((await user(db,supervisor,'select * from public.record_audit where record_id=$1',[historical.id])).rows.length,0);
 assert.equal((await user(db,admin,'select * from public.work_records where id=$1',[historical.id])).rows.length,1);
 assert.equal((await user(db,supervisor,'select * from public.work_records where id=$1',[teamRecord.id])).rows.length,1);
 assert.equal((await user(db,supervisor,'select * from public.record_audit where record_id=$1',[teamRecord.id])).rows.length,1);
 const fresh=await saveOperationalRecord(clientFor(other),draft(other,B),actor(other,'supervisor',B));
 assert.equal((await user(db,supervisor,'select * from public.work_records where id=$1',[fresh.id])).rows.length,1);
 assert.equal((await user(db,supervisor,"update public.work_records set task_detail='Otro propietario' where id=$1 returning id",[fresh.id])).rows.length,0);
 assert.deepEqual((await owner(db,"select p.oid,pg_get_functiondef(p.oid) body,p.proacl::text from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='tareo_private' order by p.oid")).rows,before);
 assert.equal((await user(db,supervisor,'select * from public.catalog_items')).rows.length,1);
});

test('el inventario operativo de solo lectura funciona sin instalar administración',async()=>{
 await owner(db,'select 1');const result=await db.exec(fs.readFileSync(new URL('../supabase/review/operational_readiness.sql',import.meta.url),'utf8'));
 const state=result.find(r=>r.fields.some(f=>f.name==='administration_rpc_installed')).rows[0];
 assert.equal(state.administration_rpc_installed,false);assert.equal(state.administration_columns_installed,false);
 assert.equal((await owner(db,'select 1 as ok')).rows[0].ok,1);
});

test('Salidas V9 valida estados, catálogo y departamento por desplazamiento',()=>{
 const activityCatalog=[{id:'activity-1',kind:'actividad',name:'Actividad de prueba',department_id:A,active:true}];
 const base={...draft(supervisor),kind:'salida',status:'enviado',contractor:'Contratista A',sst:'SST-001',task_detail:'',displacements:[{scheduled_time:'07:30',start_time:'07:35',end_time:'08:10',incidents:'',comments:'',contractor:'Contratista A',foreman:'Capataz A',activity:'Actividad de prueba',activity_catalog_id:'activity-1',activity_department_id:A,sst:'SST-001',status:'REALIZADA',start_next_day:false,arrival_next_day:false}]};
 assert.equal(validateOperationalRecord(base,actor(supervisor),activityCatalog),null);
 assert.equal(validateOperationalRecord({...base,displacements:[{...base.displacements[0],activity:'CONEXION TIPO IV',activity_catalog_id:null,activity_department_id:null}]},actor(supervisor),activityCatalog),null);
 assert.match(validateOperationalRecord({...base,displacements:[{...base.displacements[0],activity_catalog_id:null}]},actor(supervisor),activityCatalog),/Vuelve a seleccionar/);
 assert.match(validateOperationalRecord({...base,displacements:[{...base.displacements[0],activity:'Otra actividad'}]},actor(supervisor),activityCatalog),/no coincide con la opción/);
 assert.match(validateOperationalRecord({...base,displacements:[{...base.displacements[0],activity_department_id:B}]},actor(supervisor),activityCatalog),/Actualiza la actividad/);
 assert.match(validateOperationalRecord({...base,displacements:[{...base.displacements[0],foreman:''}]},actor(supervisor)),/capataz o responsable/);
 assert.match(validateOperationalRecord({...base,displacements:[{...base.displacements[0],status:'CANCELADA',start_time:'',end_time:'',status_reason:''}]},actor(supervisor)),/motivo del estado/);
 assert.match(validateOperationalRecord({...base,displacements:[{...base.displacements[0],status:'REPROGRAMADA',start_time:'',end_time:'',status_reason:'Equipo no disponible',reschedule_at:''}]},actor(supervisor)),/nueva fecha y hora/);
 assert.match(validateOperationalRecord({...base,displacements:[{...base.displacements[0],start_time:'23:50',end_time:'00:10',start_next_day:false,arrival_next_day:false}]},actor(supervisor)),/Día siguiente/);
 assert.equal(validateOperationalRecord({...base,displacements:[{...base.displacements[0],start_time:'23:50',end_time:'00:10',start_next_day:false,arrival_next_day:true}]},actor(supervisor)),null);
});

test('Salidas permite guardar borrador incompleto y conserva texto opcional vacío',async()=>{
 const draftSalida={...draft(other,B),kind:'salida',status:'borrador',contractor:'',sst:'',task_detail:'',displacements:[{scheduled_time:'',start_time:'08:00',end_time:'',incidents:'',contractor:'',foreman:'',activity:'',sst:'',status:'REALIZADA'}]};
 const saved=await saveOperationalRecord(clientFor(other),draftSalida,actor(other,'supervisor',B));
 assert.equal(saved.status,'borrador');
 assert.equal(saved.contractor,null);
 assert.equal(saved.sst,null);
 assert.equal(saved.task_detail,'');
 assert.equal(saved.displacements[0].start_time,'08:00');
 assert.match(validateOperationalRecord({...draftSalida,status:'enviado'},actor(other,'supervisor',B)),/contratista y un SST/);
 await assert.rejects(user(db,other,"insert into public.work_records(owner_id,department_id,kind,work_date,status,task_detail,contractor,sst) values($1,$2,'salida',$3,'enviado','',null,null)",[other,B,'2026-11-12']),/required_salida_fields/);
});

test('Salidas permite enviar sin actividad y guarda task_detail como texto vacío',async()=>{
 const salida={...draft(other,B),kind:'salida',status:'enviado',contractor:'Contratista A',sst:'SST-001',task_detail:'',displacements:[{scheduled_time:'07:30',start_time:'07:35',end_time:'08:10',incidents:'',comments:'',contractor:'Contratista A',foreman:'Capataz A',activity:'',activity_catalog_id:null,activity_department_id:null,sst:'SST-001',status:'REALIZADA',start_next_day:false,arrival_next_day:false}]};
 const saved=await saveOperationalRecord(clientFor(other),salida,actor(other,'supervisor',B));
 assert.equal(saved.task_detail,'');
 assert.equal(saved.displacements[0].activity,'');
});

test('Salidas guarda y recupera actividad escrita sin catálogo',async()=>{
 const salida={...draft(other,B),kind:'salida',status:'enviado',contractor:'Contratista A',sst:'SST-001',task_detail:'',displacements:[{scheduled_time:'07:30',start_time:'07:35',end_time:'08:10',incidents:'',comments:'',contractor:'Contratista A',foreman:'Capataz A',activity:'CONEXION TIPO IV',activity_catalog_id:null,activity_department_id:null,sst:'SST-001',status:'REALIZADA',start_next_day:false,arrival_next_day:false}]};
 const saved=await saveOperationalRecord(clientFor(other),salida,actor(other,'supervisor',B),[]);
 assert.equal(saved.task_detail,'CONEXION TIPO IV');
 assert.equal(saved.displacements[0].activity,'CONEXION TIPO IV');
 assert.equal(saved.displacements[0].activity_catalog_id,null);
 assert.equal(saved.displacements[0].activity_department_id,null);
});

test('Salidas V9 persiste estado, horarios y comentarios independientes por desplazamiento',async()=>{
 const salida={...draft(other,B),kind:'salida',status:'enviado',contractor:'Contratista A',sst:'SST-001',task_detail:'',journey_comment:'Observación general del reporte',displacements:[
  {scheduled_time:'07:30',start_time:'07:35',end_time:'08:10',incidents:'',comments:'Incidencia del primer frente',contractor:'Contratista A',foreman:'Capataz A',activity:'Instalación',source_record_id:'temporary-source-id',activity_catalog_id:'activity-1',activity_department_id:B,sst:'SST-001',status:'REALIZADA',start_next_day:false,arrival_next_day:false},
  {scheduled_time:'09:00',start_time:'',end_time:'',incidents:'',comments:'',contractor:'Contratista B',foreman:'Capataz B',activity:'Inspección',activity_catalog_id:'activity-2',activity_department_id:B,sst:'',status:'CANCELADA',status_reason:'Sin acceso al frente',start_next_day:false,arrival_next_day:false}
 ]};
 const activityCatalog=[{id:'activity-1',kind:'actividad',name:'Instalación',department_id:B,active:true},{id:'activity-2',kind:'servicio',name:'Inspección',department_id:B,active:true}];
 const saved=await saveOperationalRecord(clientFor(other),salida,actor(other,'supervisor',B),activityCatalog);
 assert.equal(saved.comments,'Observación general del reporte');
 assert.equal(saved.displacements[0].status,'REALIZADA');
 assert.equal(saved.displacements[0].comments,'Incidencia del primer frente');
 assert.equal(saved.displacements[0].source_record_id,undefined,'El identificador temporal de origen no se persiste en Supabase.');
 assert.equal(saved.displacements[1].status,'CANCELADA');
 assert.equal(saved.displacements[1].status_reason,'Sin acceso al frente');
 assert.equal(saved.displacements[1].contractor,'Contratista B');
});

test('salida guarda, recupera, edita y elimina desplazamientos sin permitir que un jefe altere los ajenos',async()=>{
 const authorization=(await owner(db,"select n.nspname,p.prosrc from pg_trigger t join pg_proc p on p.oid=t.tgfoid join pg_namespace n on n.oid=p.pronamespace where t.tgrelid='public.work_records'::regclass and t.tgname='record_write_authorization'")).rows[0];
 assert.equal(authorization.nspname,'tareo_private');
 assert.equal(authorization.prosrc.replaceAll(',new.displacements,new.accompaniment_data','').replaceAll(',old.displacements,old.accompaniment_data',''),authorizationSourceBefore);
 assert.equal((await owner(db,"select count(*)::int n from pg_constraint where conrelid='public.work_records'::regclass and conname='work_records_displacements_array'")).rows[0].n,1);
 const movements=[
  {scheduled_time:'07:30',start_time:'07:35',end_time:'08:10',incidents:'Tráfico ligero'},
  {scheduled_time:'10:00',start_time:'10:00',end_time:'10:45',incidents:''},
  {scheduled_time:'13:15',start_time:'13:25',end_time:'14:05',incidents:'Acceso reprogramado'},
 ];
 const salida={...draft(other,B),kind:'salida',contractor:'Contratista local',sst:'SST-LOCAL',task_detail:'Tres frentes operativos',journey_comment:'Observación general del reporte',displacements:movements};
 const saved=await saveOperationalRecord(clientFor(other),salida,actor(other,'supervisor',B));
 assert.deepEqual(saved.displacements,movements);
 assert.equal(saved.journey_comment??null,null);
 assert.equal(saved.comments,'Observación general del reporte');
 assert.equal(saved.displacements[0].incidents,'Tráfico ligero');
 assert.equal(saved.start_time,'07:35:00');assert.equal(saved.end_time,'08:10:00');
 assert.deepEqual((await owner(db,"select new_data->'displacements' displacements from public.record_audit where record_id=$1 and action='INSERT'",[saved.id])).rows[0].displacements,movements);
 const reopened=(await user(db,other,'select * from public.work_records where id=$1',[saved.id])).rows[0];
 assert.deepEqual(reopened.displacements,movements);
 reopened.work_date=reopened.work_date instanceof Date?reopened.work_date.toISOString().slice(0,10):reopened.work_date;
 const edited=[{...movements[0],incidents:'Tráfico intenso'},movements[2]];
 const revised=await saveOperationalRecord(clientFor(other),{...reopened,displacements:edited},actor(other,'supervisor',B));
 assert.equal(revised.displacements.length,2);assert.equal(revised.displacements[0].incidents,'Tráfico intenso');assert.deepEqual(revised.displacements[1],movements[2]);
 await owner(db,"update public.profiles set role='jefe',department_id=$1,active=true where id=$2",[B,supervisor]);
 await assert.rejects(user(db,supervisor,"update public.work_records set displacements='[]'::jsonb where id=$1",[saved.id]),/solo puede revisar el estado/i);
 assert.deepEqual((await owner(db,'select displacements from public.work_records where id=$1',[saved.id])).rows[0].displacements,edited);
});

test('Salidas y Acompañamiento: solo el propietario edita borradores u observados; los revisores no se autoaprueban',()=>{
 for(const kind of ['salida','acompanamiento']){
  for(const role of ['supervisor','admin','jefe']){
   const me=actor(supervisor,role);
   const own={...draft(supervisor),kind,id:id(999)};
   assert.equal(operationalDetailsEditable(own,me),true);
   assert.equal(operationalDetailsEditable({...own,status:'observado'},me),true);
   assert.equal(operationalDetailsEditable({...own,status:'enviado'},me),false);
   assert.equal(operationalDetailsEditable({...own,status:'aprobado'},me),false);
   assert.equal(operationalDetailsEditable({...own,owner_id:other},me),false);
   assert.equal(operationalDetailsEditable({...own,journey_status_mixed:true},me),false);
   assert.equal(operationalDetailsEditable({...own,department_id:B},me),false);
   assert.equal(operationalReviewAllowed({...own,status:'enviado'},me),false);
  }
  const sent={...draft(supervisor),kind,id:id(999),status:'enviado'};
  assert.equal(operationalReviewAllowed(sent,actor(admin,'admin',null)),true);
  assert.equal(operationalReviewAllowed(sent,actor(other,'jefe')),true);
  assert.equal(operationalReviewAllowed(sent,actor(other,'jefe',B)),false);
  assert.equal(operationalReviewAllowed(sent,actor(other)),false);
  assert.equal(operationalReviewAllowed({...sent,status:'borrador'},actor(admin,'admin',null)),false);
  assert.equal(operationalReviewAllowed({...sent,status:'aprobado'},actor(admin,'admin',null)),false);
  assert.equal(operationalReviewAllowed({...sent,status:'observado'},actor(admin,'admin',null)),true);
  assert.equal(operationalDetailsEditable({...sent,status:'borrador'},actor(supervisor,'asistente_operativo')),false);
 }
});
test('El servicio rechaza guardados ajenos de Salidas y Acompañamiento antes de llamar a Supabase',async()=>{
 for(const kind of ['salida','acompanamiento']){
  const record={...draft(supervisor),kind,id:id(998)};
  for(const me of [actor(admin,'admin',null),actor(other,'jefe'),actor(other)]){
   const client={from(){throw new Error('No se debe llamar a Supabase');}};
   await assert.rejects(saveOperationalRecord(client,record,me),/Solo el propietario/);
  }
 }
});
