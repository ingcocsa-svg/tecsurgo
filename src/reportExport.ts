import ExcelJS from 'exceljs';
import type {AccompanimentInterval,Department,Kind,Profile,Report,Status} from './types';
import {parameters} from './types';
import {formatDuration,hhmm,minutes} from './utils';
import {tareoReferenceInfo} from './tareoExecution';
import {meaningfulSalidaDisplacements} from './salidaJourney';

type Column={header:string;width:number};
type ExportCell=string|number|boolean;
type ExportRow=ExportCell[];

export type ExportPeriod='dia'|'mes'|'todo'|'rango';
export type ReportExportSelection={
 modules:Kind[];
 period:ExportPeriod;
 date:string;
 month:string;
 from:string;
 to:string;
 departmentId:string;
 sectionId:string;
 supervisorId:string;
 status:Status|'todos';
};
export type ReportExportMetadata={
 periodLabel?:string;
 departmentLabel?:string;
 sectionLabel?:string;
 supervisorLabel?:string;
 statusLabel?:string;
 generatedAt?:string;
};

export const TAREO_HEADERS=[
 'ID REGISTRO','ID SUPERVISOR','ID DEPARTAMENTO','FECHA DE JORNADA','FECHA DE REGISTRO','FECHA DE FIN',
 'SUPERVISOR','SECCIÓN','DEPARTAMENTO','TURNO','UNIDAD','SERVICIO / ACTIVIDAD','PARÁMETRO',
 'DESCRIPCIÓN DEL PARÁMETRO','SST / ORDEN','DETALLE DE LA TAREA','HORA DE INICIO','HORA DE FIN',
 'DURACIÓN (MIN)','DURACIÓN','ESTADO DE REVISIÓN','COMENTARIOS DE ACTIVIDAD','OBSERVACIÓN GENERAL DE JORNADA',
 'OBSERVACIÓN DEL REVISOR','INICIO DE EJECUCIÓN','FIN DE EJECUCIÓN','VERSIÓN DE EJECUCIÓN',
 'REVISIÓN DEL REGISTRO','ID DE SOLICITUD','FECHA DE CREACIÓN','ÚLTIMA ACTUALIZACIÓN'
] as const;
export const SALIDA_HEADERS=[
 'ID REGISTRO','ID DEL DESPLAZAMIENTO','ID SUPERVISOR','ID DEPARTAMENTO','FECHA','SUPERVISOR','SECCIÓN',
 'DEPARTAMENTO','ESTADO DE REVISIÓN','ACTIVIDAD OPERATIVA','ID ACTIVIDAD DE CATÁLOGO',
 'ID DEPARTAMENTO DE ACTIVIDAD','SST','CONTRATISTA','CAPATAZ / RESPONSABLE','HORA PROGRAMADA',
 'HORA DE SALIDA REAL','HORA DE LLEGADA REAL','SALIDA DÍA SIGUIENTE','LLEGADA DÍA SIGUIENTE',
 'DURACIÓN DEL TRASLADO (MIN)','DEMORA VS. PROGRAMACIÓN (MIN)','MOTIVO DE DEMORA','ESTADO OPERATIVO',
 'MOTIVO DEL ESTADO','FECHA Y HORA DE REPROGRAMACIÓN','INCIDENCIAS DEL DESPLAZAMIENTO',
 'COMENTARIOS DEL DESPLAZAMIENTO','OBSERVACIONES GENERALES','OBSERVACIÓN DEL REVISOR',
 'FECHA DE CREACIÓN','ÚLTIMA ACTUALIZACIÓN'
] as const;
export const ACOMPANAMIENTO_HEADERS=[
 'ID REGISTRO','ID SUPERVISOR','ID DEPARTAMENTO','FECHA','SUPERVISOR','SECCIÓN','DEPARTAMENTO',
 'ESTADO DE REVISIÓN','CONTRATISTA','CAPATAZ / RESPONSABLE','UNIDAD','SERVICIO',
 'UBICACIÓN DE BASE','ZONA DE TRABAJO','ACTIVIDAD OPERATIVA','ID ACTIVIDAD DE CATÁLOGO',
 'ID DEPARTAMENTO DE ACTIVIDAD','SST ATENDIDAS','INCIDENCIAS GENERALES',
 'CANT. CAPATAZ','CANT. OPERARIO','CANT. CONDUCTOR','CANT. EMPALMADOR','CANT. CONDUCTOR DE GRÚA',
 'CANT. TÉCNICO','CANT. AYUDANTE','CANT. OTRO','TOTAL DE CUADRILLA','N.º DE INTERVALO',
 'TIPO DE INTERVALO','HORA DE INICIO','INICIO DÍA SIGUIENTE','HORA DE FIN','FIN DÍA SIGUIENTE',
 'DURACIÓN DEL INTERVALO (MIN)','DESCRIPCIÓN DE LA ACTIVIDAD','INCIDENTE DEL INTERVALO',
 'COMENTARIOS GENERALES','OBSERVACIÓN DEL REVISOR','FECHA DE CREACIÓN','ÚLTIMA ACTUALIZACIÓN'
] as const;

const TAREO_COLUMNS:Column[]=TAREO_HEADERS.map((header,index)=>({header,width:[
 20,22,22,15,15,15,28,24,26,20,26,34,13,27,20,46,14,14,17,18,19,42,42,42,25,25,18,18,24,23,23
][index]}));
const SALIDA_COLUMNS:Column[]=SALIDA_HEADERS.map((header,index)=>({header,width:[
 20,22,22,22,15,28,24,26,19,34,24,25,18,28,34,16,18,18,17,18,22,23,38,20,40,26,42,42,42,42,23,23
][index]}));
const ACOMPANAMIENTO_COLUMNS:Column[]=ACOMPANAMIENTO_HEADERS.map((header,index)=>({header,width:[
 20,22,22,15,28,24,26,19,28,34,24,26,25,25,34,24,25,32,42,
 14,14,16,17,22,14,15,14,18,14,28,15,18,15,17,23,46,42,42,42,23,23
][index]}));

const CREW_ROLES:Array<[string,string]>=[
 ['capataz','CAPATAZ'],['operario','OPERARIO'],['conductor','CONDUCTOR'],['empalmador','EMPALMADOR'],
 ['conductor_grua','CONDUCTOR DE GRÚA'],['tecnico','TÉCNICO'],['ayudante','AYUDANTE'],['otro','OTRO']
];
const STATUS_LABELS:Record<Status,string>={borrador:'Borrador',enviado:'Enviado',aprobado:'Aprobado',observado:'Observado'};
const RAW_FIELD_ORDER=[
 'id','owner_id','department_id','kind','work_date','jornada_date','end_date','status','shift','unit_name',
 'service_name','sst','contractor','foreman','task_detail','parameter','start_time','end_time','duration_minutes',
 'comments','crew','displacements','accompaniment_data','updated_at','created_at','execution_version',
 'execution_start','execution_end','record_revision','client_request_id','journey_activity_count',
 'journey_status_mixed','salida_record_ids','journey_comment','review_comment'
];

function createdTimestamp(record:Report){
 const value=record.created_at||record.updated_at||String(record.work_date||'')+'T00:00:00Z';
 const timestamp=Date.parse(value);
 return Number.isFinite(timestamp)?timestamp:0;
}
export function sortNewestRecords(records:Report[]):Report[]{
 return [...records].sort((a,b)=>createdTimestamp(b)-createdTimestamp(a));
}
function profileFor(record:Report,users:Profile[]){return users.find(user=>user.id===record.owner_id)}
function departmentFor(record:Report,deps:Department[]){return deps.find(department=>department.id===record.department_id)}
function dateFor(record:Report){return record.jornada_date||record.work_date||''}
function timeFor(value:string|null|undefined){return value?hhmm(value):''}
function statusFor(value:Status){return STATUS_LABELS[value]||value}
function elapsedMinutes(start:string|undefined,end:string|undefined,startNextDay=false,endNextDay=false){
 const a=minutes(start||null),b=minutes(end||null);
 if(a===null||b===null)return '';
 const value=b+(endNextDay?1440:0)-a-(startNextDay?1440:0);
 return value>0?value:'';
}
function delayMinutes(scheduled:string|undefined,start:string|undefined,startNextDay=false){
 const expected=minutes(scheduled||null),actual=minutes(start||null);
 if(expected===null||actual===null)return '';
 return actual+(startNextDay?1440:0)-expected;
}
function parameterLabel(value:string|null|undefined){
 return parameters.find(([code])=>code===value)?.[1]||'';
}

function tareoRows(records:Report[],users:Profile[],deps:Department[]):ExportRow[]{
 return records.filter(record=>record.kind==='tareo').map(record=>{
  const profile=profileFor(record,users),department=departmentFor(record,deps);
  const referenceType=tareoReferenceInfo(department?.name||'').type;
  return [
   record.id,record.owner_id,record.department_id||'',dateFor(record),record.work_date||'',record.end_date||'',
   profile?.full_name||'',profile?.section_name||'',department?.name||'',record.shift||'',record.unit_name||'',
   record.service_name||'',record.parameter||'',parameterLabel(record.parameter),record.sst?referenceType+' '+record.sst:'',
   record.task_detail||'',timeFor(record.start_time),timeFor(record.end_time),record.duration_minutes??'',
   record.duration_minutes===null||record.duration_minutes===undefined?'':formatDuration(record.duration_minutes),
   statusFor(record.status),record.comments||'',record.journey_comment||'',record.review_comment||'',
   record.execution_start||'',record.execution_end||'',record.execution_version??'',record.record_revision??'',
   record.client_request_id||'',record.created_at||'',record.updated_at||''
  ];
 });
}

function salidaRows(records:Report[],users:Profile[],deps:Department[]):ExportRow[]{
 return records.filter(record=>record.kind==='salida').flatMap(record=>{
  const profile=profileFor(record,users),department=departmentFor(record,deps);
  return meaningfulSalidaDisplacements(record).map(item=>[
   record.id,item.source_record_id||record.id,record.owner_id,record.department_id||'',record.work_date||'',
   profile?.full_name||'',profile?.section_name||'',department?.name||'',statusFor(record.status),
   item.activity||record.task_detail||record.service_name||'',item.activity_catalog_id||'',
   item.activity_department_id||'',item.sst||'',item.contractor||record.contractor||'',
   item.foreman||record.foreman||'',timeFor(item.scheduled_time),timeFor(item.start_time),timeFor(item.end_time),
   Boolean(item.start_next_day),Boolean(item.arrival_next_day),
   elapsedMinutes(item.start_time,item.end_time,Boolean(item.start_next_day),Boolean(item.arrival_next_day)),
   delayMinutes(item.scheduled_time,item.start_time,Boolean(item.start_next_day)),
   item.delay_reason||'',item.status||'REALIZADA',item.status_reason||'',item.reschedule_at||'',
   item.incidents||'',item.comments||'',record.journey_comment||record.comments||'',record.review_comment||'',
   record.created_at||'',record.updated_at||''
  ]);
 });
}

function fallbackAccompanimentInterval(record:Report):AccompanimentInterval{
 return {
  type:'TRABAJO OPERATIVO',start_time:record.start_time||'',end_time:record.end_time||'',
  start_next_day:false,end_next_day:Boolean(record.start_time&&record.end_time&&record.end_time<record.start_time),
  description:record.task_detail||'',incident:record.comments||''
 };
}
function accompanimentRows(records:Report[],users:Profile[],deps:Department[]):ExportRow[]{
 return records.filter(record=>record.kind==='acompanamiento').flatMap(record=>{
  const profile=profileFor(record,users),department=departmentFor(record,deps),data=record.accompaniment_data;
  const details=data?.details?.length?data.details:[fallbackAccompanimentInterval(record)];
  const crew=record.crew||{};
  const roleCounts=CREW_ROLES.map(([key])=>Number(crew[key]||0));
  const peopleCount=roleCounts.reduce((total,value)=>total+(Number.isFinite(value)?value:0),0);
  const ssts=data?.ssts?.length?data.ssts.join(', '):(record.sst||'').split(/[\r\n,;]+/).map(value=>value.trim()).filter(Boolean).join(', ');
  return details.map((item,index)=>[
   record.id,record.owner_id,record.department_id||'',record.work_date||'',profile?.full_name||'',
   profile?.section_name||'',department?.name||'',statusFor(record.status),record.contractor||'',record.foreman||'',
   record.unit_name||'',record.service_name||'',data?.base||'',data?.work||'',data?.activity||record.task_detail||'',
   data?.activity_catalog_id||'',data?.activity_department_id||'',ssts,(data?.incidents||[]).join('\n'),
   ...roleCounts,peopleCount,index+1,item.type||'',timeFor(item.start_time),Boolean(item.start_next_day),
   timeFor(item.end_time),Boolean(item.end_next_day),
   elapsedMinutes(item.start_time,item.end_time,Boolean(item.start_next_day),Boolean(item.end_next_day)),
   item.description||'',item.incident||'',record.comments||'',record.review_comment||'',
   record.created_at||'',record.updated_at||''
  ]);
 });
}

function rawCell(value:unknown):ExportCell{
 if(value===null||value===undefined)return '';
 if(typeof value==='string'||typeof value==='number'||typeof value==='boolean')return value;
 try{return JSON.stringify(value)}catch{return String(value)}
}
function rawRecordRows(records:Report[],headers:string[]):ExportRow[]{
 return records.map(record=>headers.map(key=>rawCell((record as unknown as Record<string,unknown>)[key])));
}
function addStyledWorksheet(workbook:ExcelJS.Workbook,name:string,columns:Column[],rows:ExportRow[]){
 const worksheet=workbook.addWorksheet(name,{views:[{state:'frozen',ySplit:1}]});
 worksheet.columns=columns.map((column,index)=>({header:column.header,key:'field_'+(index+1),width:column.width}));
 rows.forEach(row=>worksheet.addRow(row));
 const header=worksheet.getRow(1);
 header.height=42;
 header.font={bold:true,color:{argb:'FFFFFFFF'},size:10};
 header.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF153B55'}};
 header.alignment={vertical:'middle',horizontal:'center',wrapText:true};
 worksheet.eachRow((row,rowNumber)=>{
  if(rowNumber>1){
   row.alignment={vertical:'top',wrapText:true};
   if(rowNumber%2===0)row.eachCell({includeEmpty:true},cell=>{cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFF3F7FA'}}});
  }
 });
 if(columns.length)worksheet.autoFilter={from:'A1',to:worksheet.getColumn(columns.length).letter+(rows.length+1)};
 worksheet.pageSetup={paperSize:9,orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0};
 worksheet.properties.defaultRowHeight=22;
 return worksheet;
}
function infoRows(metadata:ReportExportMetadata,records:Report[],selectedModules:Kind[],generatedAt:string):ExportRow[]{
 const moduleNames:Record<Kind,string>={tareo:'Tareo diario',salida:'Salidas de cuadrillas',acompanamiento:'Acompañamiento'};
 const selected=selectedModules.map(module=>moduleNames[module]).join(', ');
 return [
  ['ARCHIVO','Consolidado operativo de TecsurGo'],
  ['FECHA DE GENERACIÓN',generatedAt],
  ['PERIODO',metadata.periodLabel||'Todo el historial'],
  ['MÓDULOS',selected||'Ninguno'],
  ['DEPARTAMENTO',metadata.departmentLabel||'Todos los departamentos autorizados'],
  ['SECCIÓN',metadata.sectionLabel||'Todas las secciones autorizadas'],
  ['SUPERVISOR',metadata.supervisorLabel||'Todos los supervisores autorizados'],
  ['ESTADO',metadata.statusLabel||'Todos los estados'],
  ['REGISTROS EXPORTADOS',records.length],
  ['SUPERVISORES INCLUIDOS',new Set(records.map(record=>record.owner_id)).size],
  ['DEPARTAMENTOS INCLUIDOS',new Set(records.map(record=>record.department_id).filter(Boolean)).size],
  ['NOTA 1','Las hojas de detalle contienen una fila por actividad, desplazamiento o intervalo.'],
  ['NOTA 2','La hoja REGISTROS COMPLETOS conserva los campos originales de cada registro. Los objetos y listas se guardan como JSON.'],
  ['NOTA 3','La exportación respeta los permisos de lectura de la cuenta conectada en la plataforma.'],
  ['NOTA 4','Los campos de día siguiente permiten interpretar jornadas y traslados que cruzan la medianoche.']
 ];
}
function summaryRows(records:Report[],users:Profile[],deps:Department[],tareoCount:number,salidaCount:number,acompCount:number):ExportRow[]{
 const kinds:Kind[]=['tareo','salida','acompanamiento'];
 const names:Record<Kind,string>={tareo:'Tareo',salida:'Salidas',acompanamiento:'Acompañamiento'};
 const detailCount=(items:Report[])=>items.reduce((sum,record)=>sum+(record.kind==='tareo'?1:record.kind==='salida'?meaningfulSalidaDisplacements(record).length:(record.accompaniment_data?.details?.length||1)),0);
 const metrics=(items:Report[]):ExportCell[]=>[
  items.length,detailCount(items),
  items.filter(record=>record.status==='borrador').length,
  items.filter(record=>record.status==='enviado').length,
  items.filter(record=>record.status==='observado').length,
  items.filter(record=>record.status==='aprobado').length
 ];
 const rows:ExportRow[]=[];
 for(const kind of kinds){
  const moduleRecords=records.filter(record=>record.kind===kind);
  rows.push(['Módulo',names[kind],...metrics(moduleRecords)]);
 }
 const departmentGroups=new Map<string,Report[]>();
 for(const record of records){
  const key=record.department_id||'';
  departmentGroups.set(key,[...(departmentGroups.get(key)||[]),record]);
 }
 for(const [id,items] of [...departmentGroups].sort((a,b)=>{
  const an=deps.find(item=>item.id===a[0])?.name||'Sin departamento';
  const bn=deps.find(item=>item.id===b[0])?.name||'Sin departamento';
  return an.localeCompare(bn,'es');
 })){
  rows.push(['Departamento',deps.find(item=>item.id===id)?.name||'Sin departamento',...metrics(items)]);
 }
 const supervisorGroups=new Map<string,Report[]>();
 for(const record of records)supervisorGroups.set(record.owner_id,[...(supervisorGroups.get(record.owner_id)||[]),record]);
 for(const [id,items] of [...supervisorGroups].sort((a,b)=>(profileFor(a[0] as unknown as Report,users)?.full_name||a[0]).localeCompare(profileFor(b[0] as unknown as Report,users)?.full_name||b[0],'es'))){
  const person=users.find(item=>item.id===id);
  rows.push(['Supervisor',person?.full_name||id,...metrics(items)]);
 }
 rows.push(['Total general','',...metrics(records)]);
 return rows;
}

/** Creates an analysis-friendly workbook plus an unflattened source-data sheet for traceability. */
export async function buildReportWorkbook(
 records:Report[],users:Profile[],deps:Department[],metadata:ReportExportMetadata={},selectedModules:Kind[]=['tareo','salida','acompanamiento']
){
 const ordered=sortNewestRecords(records).filter(record=>selectedModules.includes(record.kind));
 const workbook=new ExcelJS.Workbook();
 workbook.creator='TecsurGo';
 workbook.subject='Consolidado completo de Tareo, Salidas y Acompañamiento';
 workbook.title='TecsurGo · Consolidado operativo';
 workbook.description='Detalle operativo por módulo y copia de todos los campos originales autorizados.';
 workbook.company='TecsurGo';
 const generatedAt=metadata.generatedAt||new Intl.DateTimeFormat('es-PE',{dateStyle:'short',timeStyle:'medium',timeZone:'America/Lima'}).format(new Date());
 const tareo=tareoRows(ordered,users,deps),salidas=salidaRows(ordered,users,deps),acompanamiento=accompanimentRows(ordered,users,deps);
 const info=infoRows(metadata,ordered,selectedModules,generatedAt);
 addStyledWorksheet(workbook,'LEEME',[{header:'CAMPO',width:30},{header:'DETALLE',width:90}],info);
 const summary=addStyledWorksheet(workbook,'RESUMEN',[
  {header:'TIPO',width:20},{header:'MÓDULO / DEPARTAMENTO / SUPERVISOR',width:38},
  {header:'REGISTROS',width:16},{header:'FILAS DE DETALLE',width:20},
  {header:'BORRADORES',width:16},{header:'ENVIADOS',width:16},{header:'OBSERVADOS',width:16},{header:'APROBADOS',width:16}
 ],summaryRows(ordered,users,deps,tareo.length,salidas.length,acompanamiento.length));
 summary.getRow(1).height=34;
 if(selectedModules.includes('tareo'))addStyledWorksheet(workbook,'TAREO - ACTIVIDADES',TAREO_COLUMNS,tareo);
 if(selectedModules.includes('salida'))addStyledWorksheet(workbook,'SALIDA - DESPLAZAMIENTOS',SALIDA_COLUMNS,salidas);
 if(selectedModules.includes('acompanamiento'))addStyledWorksheet(workbook,'ACOMP - INTERVALOS',ACOMPANAMIENTO_COLUMNS,acompanamiento);
 const rawKeys=[...RAW_FIELD_ORDER,...new Set(ordered.flatMap(record=>Object.keys(record)).filter(key=>!RAW_FIELD_ORDER.includes(key)))];
 const rawColumns:Column[]=rawKeys.map(key=>({header:key.toLocaleUpperCase('es'),width:['id','owner_id','department_id','client_request_id'].includes(key)?26:['crew','displacements','accompaniment_data','salida_record_ids'].includes(key)?48:22}));
 addStyledWorksheet(workbook,'REGISTROS COMPLETOS',rawColumns,rawRecordRows(ordered,rawKeys));
 return workbook;
}
