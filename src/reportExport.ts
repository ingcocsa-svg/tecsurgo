import ExcelJS from 'exceljs';
import type {AccompanimentInterval,Department,Profile,Report} from './types';
import {formatDuration,hhmm,salidaDisplacements} from './utils';
import {tareoReferenceInfo} from './tareoExecution';

type Column={header:string;width:number};
type ExportRow=Array<string|number>;

export const TAREO_HEADERS=[
 'FECHA','SUPERVISOR','JEFE DE SECCIÓN','ACTIVIDAD OPERATIVA ','DEPARTAMENTO','PARAMETRO',
 'DETALLE DE LA TAREA','HORA INICIO','HORA FIN','TIEMPO DE DURACIÓN','SST','COMENTARIOS'
] as const;
export const SALIDA_HEADERS=[
 'FECHA','SUPERVISOR','JEFE DE SECCIÓN','ACTIVIDAD OPERATIVA ','DEPARTAMENTO',
 'NOMBRE DEL CAPATAZ O RESPONSABLE DE CUADRILLA','HORA DE SALIDA DE BASE',
 'HORA LLEGADA A OBRA \n(1ER PUNTO)','CONTRATISTAS','COMENTARIOS'
] as const;
export const ACOMPANAMIENTO_HEADERS=[
 'FECHA','SUPERVISOR','JEFE DE SECCIÓN','NOMBRE DEL CAPATAZ O RESPONSABLE DE CUADRILLA',
 'COMPOSICIÓN DE CUADRILLA','CANTIDAD DE PERSONAS','ACTIVIDAD OPERATIVA ','CONTRATISTA',
 'UBICACIÓN DE BASE','SST','DESCRIPCIÓN DE ACTIVIDAD','HORA INICIO','HORA FIN','INCIDENTES OPERATIVOS'
] as const;

const TAREO_COLUMNS:Column[]=[
 {header:TAREO_HEADERS[0],width:13},{header:TAREO_HEADERS[1],width:28},{header:TAREO_HEADERS[2],width:25},
 {header:TAREO_HEADERS[3],width:34},{header:TAREO_HEADERS[4],width:26},{header:TAREO_HEADERS[5],width:13},
 {header:TAREO_HEADERS[6],width:46},{header:TAREO_HEADERS[7],width:14},{header:TAREO_HEADERS[8],width:14},
 {header:TAREO_HEADERS[9],width:19},{header:TAREO_HEADERS[10],width:20},{header:TAREO_HEADERS[11],width:42}
];
const SALIDA_COLUMNS:Column[]=[
 {header:SALIDA_HEADERS[0],width:13},{header:SALIDA_HEADERS[1],width:28},{header:SALIDA_HEADERS[2],width:25},
 {header:SALIDA_HEADERS[3],width:34},{header:SALIDA_HEADERS[4],width:26},{header:SALIDA_HEADERS[5],width:40},
 {header:SALIDA_HEADERS[6],width:20},{header:SALIDA_HEADERS[7],width:22},{header:SALIDA_HEADERS[8],width:28},
 {header:SALIDA_HEADERS[9],width:42}
];
const ACOMPANAMIENTO_COLUMNS:Column[]=[
 {header:ACOMPANAMIENTO_HEADERS[0],width:13},{header:ACOMPANAMIENTO_HEADERS[1],width:28},
 {header:ACOMPANAMIENTO_HEADERS[2],width:25},{header:ACOMPANAMIENTO_HEADERS[3],width:40},
 {header:ACOMPANAMIENTO_HEADERS[4],width:34},{header:ACOMPANAMIENTO_HEADERS[5],width:20},
 {header:ACOMPANAMIENTO_HEADERS[6],width:34},{header:ACOMPANAMIENTO_HEADERS[7],width:28},
 {header:ACOMPANAMIENTO_HEADERS[8],width:25},{header:ACOMPANAMIENTO_HEADERS[9],width:28},
 {header:ACOMPANAMIENTO_HEADERS[10],width:46},{header:ACOMPANAMIENTO_HEADERS[11],width:14},
 {header:ACOMPANAMIENTO_HEADERS[12],width:14},{header:ACOMPANAMIENTO_HEADERS[13],width:44}
];

const CREW_ROLES:Array<[string,string]>=[
 ['capataz','CAPATAZ'],['operario','OPERARIO'],['conductor','CONDUCTOR'],['empalmador','EMPALMADOR'],
 ['conductor_grua','CONDUCTOR DE GRÚA'],['tecnico','TÉCNICO'],['ayudante','AYUDANTE'],['otro','OTRO']
];

function createdTimestamp(record:Report){
 const value=record.created_at||record.updated_at||String(record.work_date||'')+'T00:00:00Z';
 const timestamp=Date.parse(value);
 return Number.isFinite(timestamp)?timestamp:0;
}

/** Returns records with the most recently created registration first. */
export function sortNewestRecords(records:Report[]):Report[]{
 return [...records].sort((a,b)=>createdTimestamp(b)-createdTimestamp(a));
}

function profileFor(record:Report,users:Profile[]){
 return users.find(user=>user.id===record.owner_id);
}
function departmentFor(record:Report,deps:Department[]){
 return deps.find(department=>department.id===record.department_id);
}
function dateFor(record:Report){
 return record.jornada_date||record.work_date||'';
}
function timeFor(value:string|null|undefined){
 return value?hhmm(value):'';
}
function combineNotes(values:Array<string|null|undefined>){
 const unique:string[]=[];
 for(const value of values){
  const note=String(value??'').trim();
  if(note&&!unique.includes(note))unique.push(note);
 }
 return unique.join('\n');
}

function tareoRows(records:Report[],users:Profile[],deps:Department[]):ExportRow[]{
 return records.filter(record=>record.kind==='tareo').map(record=>{
  const department=departmentFor(record,deps);
  const referenceType=tareoReferenceInfo(department?.name||'').type;
  const profile=profileFor(record,users);
  return [
   dateFor(record),profile?.full_name||'',profile?.section_name||'',
   record.service_name||'',department?.name||'',record.parameter||'',record.task_detail||'',
   timeFor(record.start_time),timeFor(record.end_time),
   record.duration_minutes===null||record.duration_minutes===undefined?'':formatDuration(record.duration_minutes),
   record.sst?referenceType+' '+record.sst:'',
   combineNotes([record.comments,record.journey_comment,record.review_comment])
  ];
 });
}

function salidaRows(records:Report[],users:Profile[],deps:Department[]):ExportRow[]{
 return records.filter(record=>record.kind==='salida').flatMap(record=>{
  const profile=profileFor(record,users),department=departmentFor(record,deps);
  return salidaDisplacements(record).map(item=>{
   const statusNote=item.status&&item.status!=='REALIZADA'
    ?'Estado: '+item.status+(item.status_reason?.trim()?' · '+item.status_reason.trim():''):'';
   return [
    dateFor(record),profile?.full_name||'',profile?.section_name||'',item.activity||record.task_detail||record.service_name||'',
    department?.name||'',item.foreman||record.foreman||'',timeFor(item.start_time),timeFor(item.end_time),
    item.contractor||record.contractor||'',
    combineNotes([
     item.comments||item.incidents,statusNote,
     item.scheduled_time?'Hora programada: '+timeFor(item.scheduled_time):'',
     item.delay_reason?'Motivo de demora: '+item.delay_reason:'',
     item.reschedule_at?'Reprogramación: '+item.reschedule_at:'',
     record.journey_comment||record.comments
    ])
   ];
  });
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
  const composition=CREW_ROLES
   .map(([key,label])=>({label,count:Number(crew[key]||0)}))
   .filter(item=>Number.isFinite(item.count)&&item.count>0)
   .map(item=>item.label+': '+item.count).join(', ');
  const peopleCount=Object.values(crew).reduce<number>((total,value)=>total+(Number.isFinite(Number(value))?Number(value):0),0);
  const ssts=data?.ssts?.length?data.ssts.join(', '):(record.sst||'').split(/[\r\n,;]+/).map(value=>value.trim()).filter(Boolean).join(', ');
  return details.map(item=>[
   dateFor(record),profile?.full_name||'',profile?.section_name||'',record.foreman||'',composition,peopleCount,
   data?.activity||record.task_detail||'',record.contractor||'',data?.base||'',ssts,
   item.description||'',timeFor(item.start_time),timeFor(item.end_time),
   combineNotes([item.incident,...(data?.incidents||[]),record.comments])
  ]);
 });
}

function addStyledWorksheet(workbook:ExcelJS.Workbook,name:string,columns:Column[],rows:ExportRow[]){
 const worksheet=workbook.addWorksheet(name,{views:[{state:'frozen',ySplit:1}]});
 worksheet.columns=columns.map((column,index)=>({header:column.header,key:'field_'+(index+1),width:column.width}));
 rows.forEach(row=>worksheet.addRow(row));
 const header=worksheet.getRow(1);
 header.height=38;
 header.font={bold:true,color:{argb:'FFFFFFFF'}};
 header.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF143944'}};
 header.alignment={vertical:'middle',horizontal:'center',wrapText:true};
 worksheet.eachRow((row,rowNumber)=>{
  if(rowNumber>1)row.alignment={vertical:'top',wrapText:true};
 });
 const lastColumn=worksheet.getColumn(columns.length).letter;
 worksheet.autoFilter={from:'A1',to:lastColumn+(rows.length+1)};
 worksheet.pageSetup={paperSize:9,orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0};
 return worksheet;
}

/** Builds the three-sheet workbook using the user's supplied column model. */
export async function buildReportWorkbook(records:Report[],users:Profile[],deps:Department[]){
 const ordered=sortNewestRecords(records);
 const workbook=new ExcelJS.Workbook();
 workbook.creator='TecsurGo';
 workbook.subject='Reportes operativos de Tareo, Salidas y Acompañamiento';
 addStyledWorksheet(workbook,'TAREO',TAREO_COLUMNS,tareoRows(ordered,users,deps));
 addStyledWorksheet(workbook,'REPORTES DE SALIDA',SALIDA_COLUMNS,salidaRows(ordered,users,deps));
 addStyledWorksheet(workbook,'ACOMPAÑAMIENTO DE CUADRILLA',ACOMPANAMIENTO_COLUMNS,accompanimentRows(ordered,users,deps));
 return workbook;
}
