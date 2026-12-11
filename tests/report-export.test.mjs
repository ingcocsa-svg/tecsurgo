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
const value=(sheet,row,header)=>{
 const headers=sheet.getRow(1).values;
 const column=headers.indexOf(header);
 assert.ok(column>0,'No existe la columna '+header);
 return sheet.getRow(row).getCell(column).value;
};
const infoValue=(sheet,key)=>{
 for(let row=2;row<=sheet.rowCount;row++)if(sheet.getRow(row).getCell(1).value===key)return sheet.getRow(row).getCell(2).value;
 return undefined;
};

test('crea resumen, hojas de detalle por módulo y hoja de registros completos',async()=>{
 const workbook=await api.buildReportWorkbook([],users,departments);
 assert.deepEqual(workbook.worksheets.map(sheet=>sheet.name),[
  'LEEME','RESUMEN','TAREO - ACTIVIDADES','SALIDA - DESPLAZAMIENTOS','ACOMP - INTERVALOS','REGISTROS COMPLETOS'
 ]);
 assert.deepEqual(workbook.getWorksheet('TAREO - ACTIVIDADES').getRow(1).values.slice(1),[...api.TAREO_HEADERS]);
 assert.deepEqual(workbook.getWorksheet('SALIDA - DESPLAZAMIENTOS').getRow(1).values.slice(1),[...api.SALIDA_HEADERS]);
 assert.deepEqual(workbook.getWorksheet('ACOMP - INTERVALOS').getRow(1).values.slice(1),[...api.ACOMPANAMIENTO_HEADERS]);
 assert.equal(infoValue(workbook.getWorksheet('LEEME'),'FECHA DE GENERACIÓN')!==undefined,true);
 assert.equal(value(workbook.getWorksheet('RESUMEN'),1,'TIPO'),'TIPO');
 assert.equal(value(workbook.getWorksheet('RESUMEN'),2,'MÓDULO / DEPARTAMENTO / SUPERVISOR'),'Tareo');
});

test('exporta todos los campos de Tareo por actividad y conserva fechas, estados y trazabilidad',async()=>{
 const record=baseRecord('tareo-1','tareo','2026-12-11T15:00:00.000Z',{
  jornada_date:'2026-12-10',end_date:'2026-12-11',shift:'Noche',unit_name:'Redes BT',
  service_name:'Instalación de redes aéreas',parameter:'A',task_detail:'Supervisión de trabajos en altura',
  start_time:'21:30:00',end_time:'01:00:00',duration_minutes:210,sst:'400200',
  comments:'Se verificó el EPP',journey_comment:'Sin incidencias generales',review_comment:'Revisado por jefe',
  execution_version:2,execution_start:'2026-12-10T21:30:00-05:00',execution_end:'2026-12-11T01:00:00-05:00',
  record_revision:4,client_request_id:'request-1'
 });
 const workbook=await api.buildReportWorkbook([record],users,departments,{periodLabel:'Diciembre 2026'});
 const sheet=workbook.getWorksheet('TAREO - ACTIVIDADES');
 assert.equal(sheet.rowCount,2);
 assert.equal(value(sheet,2,'FECHA DE JORNADA'),'2026-12-10');
 assert.equal(value(sheet,2,'FECHA DE FIN'),'2026-12-11');
 assert.equal(value(sheet,2,'SUPERVISOR'),'Ana Supervisora');
 assert.equal(value(sheet,2,'SECCIÓN'),'Redes aéreas');
 assert.equal(value(sheet,2,'DEPARTAMENTO'),'MANTENIMIENTO BT');
 assert.equal(value(sheet,2,'SERVICIO / ACTIVIDAD'),'Instalación de redes aéreas');
 assert.equal(value(sheet,2,'DESCRIPCIÓN DEL PARÁMETRO'),'Supervisión en campo');
 assert.equal(value(sheet,2,'DURACIÓN (MIN)'),210);
 assert.equal(value(sheet,2,'DURACIÓN'),'3 h 30 min');
 assert.match(String(value(sheet,2,'SST / ORDEN')),/400200/);
 assert.equal(value(sheet,2,'OBSERVACIÓN DEL REVISOR'),'Revisado por jefe');
 assert.equal(value(sheet,2,'VERSIÓN DE EJECUCIÓN'),2);
 assert.equal(value(sheet,2,'REVISIÓN DEL REGISTRO'),4);
 assert.equal(infoValue(workbook.getWorksheet('LEEME'),'PERIODO'),'Diciembre 2026');
});

test('exporta cada desplazamiento de Salidas con estado, horarios, demoras, reprogramación e incidencias',async()=>{
 const salida=baseRecord('salida-1','salida','2026-12-11T18:00:00.000Z',{
  contractor:'Contratista principal',foreman:'Luis Capataz',task_detail:'Actividad heredada',
  journey_comment:'Observación general',review_comment:'Validar la segunda salida',
  displacements:[
   {scheduled_time:'07:00',start_time:'07:10',end_time:'08:00',incidents:'Demora de salida',comments:'Se reportó demora',
    contractor:'Contratista A',foreman:'Luis Capataz',activity:'Instalación de redes',sst:'400300',status:'REALIZADA',
    start_next_day:false,arrival_next_day:false,delay_reason:'Tráfico en vía'},
   {scheduled_time:'09:00',start_time:'',end_time:'',incidents:'No se ejecutó',comments:'Cliente ausente',
    contractor:'Contratista B',foreman:'María Capataz',activity:'Revisión de acometida',sst:'400301',
    status:'REPROGRAMADA',status_reason:'Cliente no disponible',reschedule_at:'2026-12-12T09:00'}
  ]
 });
 const workbook=await api.buildReportWorkbook([salida],users,departments);
 const sheet=workbook.getWorksheet('SALIDA - DESPLAZAMIENTOS');
 assert.equal(sheet.rowCount,3);
 assert.equal(value(sheet,2,'ACTIVIDAD OPERATIVA'),'Instalación de redes');
 assert.equal(value(sheet,2,'SUPERVISOR'),'Ana Supervisora');
 assert.equal(value(sheet,2,'CAPATAZ / RESPONSABLE'),'Luis Capataz');
 assert.equal(value(sheet,2,'HORA PROGRAMADA'),'07:00');
 assert.equal(value(sheet,2,'HORA DE SALIDA REAL'),'07:10');
 assert.equal(value(sheet,2,'HORA DE LLEGADA REAL'),'08:00');
 assert.equal(value(sheet,2,'DURACIÓN DEL TRASLADO (MIN)'),50);
 assert.equal(value(sheet,2,'DEMORA VS. PROGRAMACIÓN (MIN)'),10);
 assert.equal(value(sheet,2,'MOTIVO DE DEMORA'),'Tráfico en vía');
 assert.equal(value(sheet,2,'ESTADO OPERATIVO'),'REALIZADA');
 assert.equal(value(sheet,3,'ESTADO OPERATIVO'),'REPROGRAMADA');
 assert.equal(value(sheet,3,'MOTIVO DEL ESTADO'),'Cliente no disponible');
 assert.equal(value(sheet,3,'FECHA Y HORA DE REPROGRAMACIÓN'),'2026-12-12T09:00');
 assert.equal(value(sheet,3,'INCIDENCIAS DEL DESPLAZAMIENTO'),'No se ejecutó');
 assert.equal(value(sheet,2,'OBSERVACIONES GENERALES'),'Observación general');
 assert.equal(value(sheet,2,'OBSERVACIÓN DEL REVISOR'),'Validar la segunda salida');
});

test('exporta todos los datos de Acompañamiento, composición de ocho cargos e intervalos',async()=>{
 const acomp=baseRecord('acomp-1','acompanamiento','2026-12-11T17:00:00.000Z',{
  foreman:'Pedro Capataz',contractor:'Contratista C',
  crew:{capataz:1,operario:2,conductor:1,empalmador:1,conductor_grua:1,tecnico:1,ayudante:2,otro:1},
  accompaniment_data:{
   base:'Base Sur',work:'Zona 4',activity:'Mantenimiento preventivo',activity_catalog_id:'activity-1',
   activity_department_id:'department-1',ssts:['400400','400401'],incidents:['Observación general','Falta señalización'],
   details:[
    {type:'TRABAJO OPERATIVO',start_time:'08:00',end_time:'09:00',start_next_day:false,end_next_day:false,description:'Inspección de red',incident:'Sin incidentes'},
    {type:'VERIFICACIÓN',start_time:'23:30',end_time:'00:30',start_next_day:false,end_next_day:true,description:'Verificación final',incident:'Equipo conforme'}
   ]
  },
  comments:'Comentarios generales',review_comment:'Revisar señalización'
 });
 const workbook=await api.buildReportWorkbook([acomp],users,departments);
 const sheet=workbook.getWorksheet('ACOMP - INTERVALOS');
 assert.equal(sheet.rowCount,3);
 assert.equal(value(sheet,2,'CAPATAZ / RESPONSABLE'),'Pedro Capataz');
 assert.equal(value(sheet,2,'ACTIVIDAD OPERATIVA'),'Mantenimiento preventivo');
 assert.equal(value(sheet,2,'UBICACIÓN DE BASE'),'Base Sur');
 assert.equal(value(sheet,2,'ZONA DE TRABAJO'),'Zona 4');
 assert.equal(value(sheet,2,'ID ACTIVIDAD DE CATÁLOGO'),'activity-1');
 assert.equal(value(sheet,2,'SST ATENDIDAS'),'400400, 400401');
 assert.equal(value(sheet,2,'CANT. CAPATAZ'),1);
 assert.equal(value(sheet,2,'CANT. OPERARIO'),2);
 assert.equal(value(sheet,2,'CANT. CONDUCTOR DE GRÚA'),1);
 assert.equal(value(sheet,2,'TOTAL DE CUADRILLA'),10);
 assert.equal(value(sheet,2,'TIPO DE INTERVALO'),'TRABAJO OPERATIVO');
 assert.equal(value(sheet,2,'DESCRIPCIÓN DE LA ACTIVIDAD'),'Inspección de red');
 assert.equal(value(sheet,3,'TIPO DE INTERVALO'),'VERIFICACIÓN');
 assert.equal(value(sheet,3,'FIN DÍA SIGUIENTE'),true);
 assert.equal(value(sheet,3,'DURACIÓN DEL INTERVALO (MIN)'),60);
 assert.equal(value(sheet,3,'INCIDENTE DEL INTERVALO'),'Equipo conforme');
 assert.match(String(value(sheet,2,'INCIDENCIAS GENERALES')),/Falta señalización/);
 assert.equal(value(sheet,2,'OBSERVACIÓN DEL REVISOR'),'Revisar señalización');
});

test('la hoja de registros completos conserva todos los campos y objetos originales como JSON',async()=>{
 const record=baseRecord('salida-raw','salida','2026-12-11T18:00:00.000Z',{
  crew:{capataz:1,operario:3},
  displacements:[{scheduled_time:'07:00',start_time:'07:10',end_time:'08:00',status:'REALIZADA',activity:'Instalación'}],
  journey_comment:'Nota de jornada',review_comment:'Observación del jefe',record_revision:7
 });
 const workbook=await api.buildReportWorkbook([record],users,departments);
 const sheet=workbook.getWorksheet('REGISTROS COMPLETOS');
 assert.equal(value(sheet,2,'ID'),'salida-raw');
 assert.equal(value(sheet,2,'RECORD_REVISION'),7);
 assert.equal(value(sheet,2,'JOURNEY_COMMENT'),'Nota de jornada');
 assert.deepEqual(JSON.parse(value(sheet,2,'CREW')),{capataz:1,operario:3});
 assert.deepEqual(JSON.parse(value(sheet,2,'DISPLACEMENTS')),[{scheduled_time:'07:00',start_time:'07:10',end_time:'08:00',status:'REALIZADA',activity:'Instalación'}]);
});

test('permite incluir solo los módulos seleccionados sin perder la hoja de datos originales',async()=>{
 const tareo=baseRecord('tareo-only','tareo','2026-12-11T15:00:00.000Z');
 const salida=baseRecord('salida-excluded','salida','2026-12-11T16:00:00.000Z');
 const workbook=await api.buildReportWorkbook([tareo,salida],users,departments,{},['tareo']);
 assert.deepEqual(workbook.worksheets.map(sheet=>sheet.name),['LEEME','RESUMEN','TAREO - ACTIVIDADES','REGISTROS COMPLETOS']);
 assert.equal(workbook.getWorksheet('REGISTROS COMPLETOS').rowCount,2);
 assert.equal(value(workbook.getWorksheet('REGISTROS COMPLETOS'),2,'ID'),'tareo-only');
});

test('sortNewestRecords no modifica el arreglo original',()=>{
 const old=baseRecord('old','tareo','2026-12-10T10:00:00.000Z');
 const recent=baseRecord('recent','tareo','2026-12-11T10:00:00.000Z');
 const input=[old,recent];
 assert.deepEqual(api.sortNewestRecords(input).map(record=>record.id),['recent','old']);
 assert.deepEqual(input.map(record=>record.id),['old','recent']);
});
