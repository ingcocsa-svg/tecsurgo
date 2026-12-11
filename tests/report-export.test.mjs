import {test,before} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';

let api;
before(async()=>{
 const result=await build({
  entryPoints:['src/reportExport.ts'],bundle:true,write:false,format:'cjs',platform:'node',target:'node22'
 });
 const module={exports:{}};
 new Function('require','module','exports',result.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);
 api=module.exports;
});

const baseRecord=(id,kind,created_at,overrides={})=>({
 id,owner_id:'user-1',department_id:'department-1',kind,work_date:'2026-12-11',
 status:'enviado',shift:null,unit_name:null,service_name:null,sst:null,contractor:null,
 foreman:null,task_detail:null,parameter:null,start_time:null,end_time:null,duration_minutes:null,
 comments:null,crew:null,updated_at:created_at,created_at,...overrides
});
const users=[{id:'user-1',full_name:'Ana Supervisora',email:'ana@example.invalid',dni:null,department_id:'department-1',
 role:'supervisor',active:true,section_id:'section-1',section_name:'Redes aéreas'}];
const departments=[{id:'department-1',name:'MANTENIMIENTO BT',active:true}];

test('crea únicamente las tres pestañas y conserva los encabezados del Excel modelo',async()=>{
 const workbook=await api.buildReportWorkbook([],users,departments);
 assert.deepEqual(workbook.worksheets.map(sheet=>sheet.name),['TAREO','REPORTES DE SALIDA','ACOMPAÑAMIENTO DE CUADRILLA']);
 assert.deepEqual(workbook.getWorksheet('TAREO').getRow(1).values.slice(1),[...api.TAREO_HEADERS]);
 assert.deepEqual(workbook.getWorksheet('REPORTES DE SALIDA').getRow(1).values.slice(1),[...api.SALIDA_HEADERS]);
 assert.deepEqual(workbook.getWorksheet('ACOMPAÑAMIENTO DE CUADRILLA').getRow(1).values.slice(1),[...api.ACOMPANAMIENTO_HEADERS]);
});

test('ordena Tareo por fecha de creación descendente y exporta los campos de su plantilla',async()=>{
 const older=baseRecord('tareo-old','tareo','2026-12-10T15:00:00.000Z',{
  service_name:'Inspección antigua',parameter:'B',task_detail:'Traslado de cuadrilla',
  start_time:'07:00:00',end_time:'08:00:00',duration_minutes:60,sst:'400100'
 });
 const newest=baseRecord('tareo-new','tareo','2026-12-11T15:00:00.000Z',{
  jornada_date:'2026-12-11',service_name:'Instalación de redes aéreas',parameter:'A',
  task_detail:'Supervisión de trabajos en altura',start_time:'08:00:00',end_time:'09:30:00',
  duration_minutes:90,sst:'400200',comments:'Se verificó el EPP',journey_comment:'Sin incidencias generales'
 });
 const workbook=await api.buildReportWorkbook([older,newest],users,departments);
 const sheet=workbook.getWorksheet('TAREO');
 assert.equal(sheet.getRow(2).getCell(1).value,'2026-12-11');
 assert.equal(sheet.getRow(2).getCell(2).value,'Ana Supervisora');
 assert.equal(sheet.getRow(2).getCell(3).value,'Redes aéreas');
 assert.equal(sheet.getRow(2).getCell(4).value,'Instalación de redes aéreas');
 assert.equal(sheet.getRow(2).getCell(6).value,'A');
 assert.equal(sheet.getRow(2).getCell(7).value,'Supervisión de trabajos en altura');
 assert.equal(sheet.getRow(2).getCell(10).value,'1 h 30 min');
 assert.match(String(sheet.getRow(2).getCell(11).value),/400200/);
 assert.match(String(sheet.getRow(2).getCell(12).value),/Se verificó el EPP/);
 assert.equal(sheet.getRow(3).getCell(4).value,'Inspección antigua');
});

test('exporta cada desplazamiento de Salidas como una fila con sus horas y contratista',async()=>{
 const salida=baseRecord('salida-1','salida','2026-12-11T18:00:00.000Z',{
  contractor:'Contratista principal',foreman:'Luis Capataz',task_detail:'Actividad heredada',
  journey_comment:'Observación general',
  displacements:[
   {scheduled_time:'07:00',start_time:'07:10',end_time:'08:00',incidents:'Demora de salida',comments:'Demora de salida',
    contractor:'Contratista A',foreman:'Luis Capataz',activity:'Instalación de redes',sst:'400300',status:'REALIZADA'},
   {scheduled_time:'09:00',start_time:'09:15',end_time:'10:00',incidents:'',comments:'',
    contractor:'Contratista B',foreman:'María Capataz',activity:'Revisión de acometida',sst:'400301',status:'REALIZADA'}
  ]
 });
 const workbook=await api.buildReportWorkbook([salida],users,departments);
 const sheet=workbook.getWorksheet('REPORTES DE SALIDA');
 assert.equal(sheet.rowCount,3);
 assert.equal(sheet.getRow(2).getCell(4).value,'Instalación de redes');
 assert.equal(sheet.getRow(2).getCell(6).value,'Luis Capataz');
 assert.equal(sheet.getRow(2).getCell(7).value,'07:10');
 assert.equal(sheet.getRow(2).getCell(8).value,'08:00');
 assert.equal(sheet.getRow(2).getCell(9).value,'Contratista A');
 assert.match(String(sheet.getRow(2).getCell(10).value),/Demora de salida/);
 assert.equal(sheet.getRow(3).getCell(4).value,'Revisión de acometida');
 assert.equal(sheet.getRow(3).getCell(9).value,'Contratista B');
});

test('exporta cada intervalo de Acompañamiento y calcula composición y cantidad de personas',async()=>{
 const acomp=baseRecord('acomp-1','acompanamiento','2026-12-11T17:00:00.000Z',{
  foreman:'Pedro Capataz',contractor:'Contratista C',crew:{capataz:1,operario:2,conductor:1,empalmador:0,conductor_grua:0,tecnico:0,ayudante:0,otro:0},
  accompaniment_data:{
   base:'Base Sur',work:'Zona 4',activity:'Mantenimiento preventivo',activity_catalog_id:null,activity_department_id:null,
   ssts:['400400','400401'],incidents:['Observación general'],
   details:[
    {type:'TRABAJO OPERATIVO',start_time:'08:00',end_time:'09:00',start_next_day:false,end_next_day:false,description:'Inspección de red',incident:'Sin incidentes'},
    {type:'VERIFICACIÓN',start_time:'09:00',end_time:'09:30',start_next_day:false,end_next_day:false,description:'Verificación final',incident:'Equipo conforme'}
   ]
  }
 });
 const workbook=await api.buildReportWorkbook([acomp],users,departments);
 const sheet=workbook.getWorksheet('ACOMPAÑAMIENTO DE CUADRILLA');
 assert.equal(sheet.rowCount,3);
 assert.equal(sheet.getRow(2).getCell(4).value,'Pedro Capataz');
 assert.equal(sheet.getRow(2).getCell(5).value,'CAPATAZ: 1, OPERARIO: 2, CONDUCTOR: 1');
 assert.equal(sheet.getRow(2).getCell(6).value,4);
 assert.equal(sheet.getRow(2).getCell(7).value,'Mantenimiento preventivo');
 assert.equal(sheet.getRow(2).getCell(8).value,'Contratista C');
 assert.equal(sheet.getRow(2).getCell(9).value,'Base Sur');
 assert.equal(sheet.getRow(2).getCell(10).value,'400400, 400401');
 assert.equal(sheet.getRow(2).getCell(11).value,'Inspección de red');
 assert.equal(sheet.getRow(2).getCell(12).value,'08:00');
 assert.equal(sheet.getRow(3).getCell(11).value,'Verificación final');
 assert.match(String(sheet.getRow(3).getCell(14).value),/Observación general/);
});

test('sortNewestRecords no modifica el arreglo original',()=>{
 const old=baseRecord('old','tareo','2026-12-10T10:00:00.000Z');
 const recent=baseRecord('recent','tareo','2026-12-11T10:00:00.000Z');
 const input=[old,recent];
 assert.deepEqual(api.sortNewestRecords(input).map(record=>record.id),['recent','old']);
 assert.deepEqual(input.map(record=>record.id),['old','recent']);
});
