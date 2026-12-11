import {test,before} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';

let api;
before(async()=>{
 const result=await build({entryPoints:['src/salidaJourney.ts'],bundle:true,write:false,format:'cjs',platform:'node',target:'node22'});
 const module={exports:{}};
 new Function('require','module','exports',result.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);
 api=module.exports;
});
const record=(id,created_at,displacements,overrides={})=>({
 id,owner_id:'supervisor-1',department_id:'department-1',kind:'salida',work_date:'2026-12-11',
 status:'enviado',shift:null,unit_name:null,service_name:null,sst:null,contractor:null,foreman:null,
 task_detail:null,parameter:null,start_time:null,end_time:null,duration_minutes:null,comments:null,crew:null,
 displacements,updated_at:created_at,created_at,...overrides
});
const displacement=(activity,start,end,sst,extra={})=>({
 scheduled_time:start,start_time:start,end_time:end,incidents:'',comments:'',contractor:'Contratista A',
 foreman:'Capataz A',activity,activity_catalog_id:null,activity_department_id:'department-1',sst,
 status:'REALIZADA',status_reason:'',delay_reason:'',reschedule_at:'',start_next_day:false,arrival_next_day:false,...extra
});

test('agrupa las salidas del mismo supervisor, departamento y fecha en una sola jornada',()=>{
 const older=record('salida-1','2026-12-11T08:00:00.000Z',[displacement('Instalación','07:20','08:20','SST-001')]);
 const newer=record('salida-2','2026-12-11T10:00:00.000Z',[displacement('Inspección','09:30','10:15','SST-002')]);
 const latest=record('salida-3','2026-12-11T12:00:00.000Z',[displacement('Reparación','11:00','12:00','SST-001')]);
 const groups=api.groupSalidaJourneys([newer,latest,older]);
 assert.equal(groups.length,1);
 const [journey]=groups;
 assert.equal(journey.id,'salida-1');
 assert.deepEqual(journey.salida_record_ids,['salida-1','salida-2','salida-3']);
 assert.equal(journey.journey_activity_count,3);
 assert.equal(journey.task_detail,'Instalación · Inspección +1 más');
 assert.equal(journey.start_time,'07:20');
 assert.equal(journey.end_time,'12:00');
 assert.equal(journey.sst,'SST-001, SST-002');
 assert.deepEqual(journey.displacements.map(item=>item.activity),['Instalación','Inspección','Reparación']);
 assert.deepEqual(journey.displacements.map(item=>item.source_record_id),['salida-1','salida-2','salida-3']);
});

test('mantiene separados supervisores, departamentos y fechas diferentes',()=>{
 const rows=[
  record('a','2026-12-11T08:00:00.000Z',[displacement('A','07:00','08:00','SST-1')]),
  record('b','2026-12-11T09:00:00.000Z',[displacement('B','08:00','09:00','SST-2')],{owner_id:'supervisor-2'}),
  record('c','2026-12-11T10:00:00.000Z',[displacement('C','09:00','10:00','SST-3')],{department_id:'department-2'}),
  record('d','2026-12-10T11:00:00.000Z',[displacement('D','10:00','11:00','SST-4')],{work_date:'2026-12-10'})
 ];
 assert.equal(api.groupSalidaJourneys(rows).length,4);
});

test('conserva el estado mixto cuando los registros históricos tienen revisiones diferentes',()=>{
 const sent=record('sent','2026-12-11T08:00:00.000Z',[displacement('Instalación','07:00','08:00','SST-1')],{status:'enviado'});
 const approved=record('approved','2026-12-11T09:00:00.000Z',[displacement('Inspección','08:00','09:00','SST-2')],{status:'aprobado'});
 const [journey]=api.groupSalidaJourneys([sent,approved]);
 assert.equal(journey.journey_status_mixed,true);
 assert.equal(journey.status,'enviado');
});

test('ignora filas vacías usadas como archivo de un desplazamiento retirado',()=>{
 const active=record('active','2026-12-11T08:00:00.000Z',[displacement('Instalación','07:00','08:00','SST-1')]);
 const empty=record('empty','2026-12-11T09:00:00.000Z',[{scheduled_time:'',start_time:'',end_time:'',incidents:'',comments:'',contractor:'',foreman:'',activity:'',sst:'',status:'REALIZADA'}],{status:'borrador'});
 const [journey]=api.groupSalidaJourneys([active,empty]);
 assert.equal(api.groupSalidaJourneys([active,empty]).length,1);
 assert.deepEqual(journey.salida_record_ids,['active']);
 assert.equal(journey.journey_activity_count,1);
 assert.deepEqual(api.meaningfulSalidaDisplacements(empty),[]);
});

test('un reporte que ya contiene varios desplazamientos conserva sus tarjetas como una sola salida',()=>{
 const source=record('multi','2026-12-11T08:00:00.000Z',[
  displacement('Actividad uno','07:00','08:00','SST-1'),
  displacement('Actividad dos','08:30','09:30','SST-2')
 ]);
 const [journey]=api.groupSalidaJourneys([source]);
 assert.equal(journey.journey_activity_count,2);
 assert.equal(journey.salida_record_ids.length,1);
 assert.deepEqual(journey.displacements.map(item=>item.activity),['Actividad uno','Actividad dos']);
});
