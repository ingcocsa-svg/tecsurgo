import type {Report} from './types';

export const executionLabels={planned:'Planificada',running:'En ejecución',finished:'Finalizada'};
export function peruNow(now=new Date()){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now);
 const get=(key:string)=>parts.find(p=>p.type===key)!.value;
 return {date:`${get('year')}-${get('month')}-${get('day')}`,time:`${get('hour')}:${get('minute')}`};
}
export function datePlus(date:string,days=1){const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)}
export function tareoJourneyDateProblem(date:string,today=peruNow().date):string|null{
 if(!date)return 'Selecciona la fecha de inicio de la jornada.';
 try{peruInstant(date,'00:00')}catch{return 'La fecha de inicio del Tareo no es válida.'}
 if(date>today)return 'La fecha de inicio del Tareo no puede ser futura.';
 return null;
}
export function rebaseJourneyEndDate(endDate:string,previousJourneyDate:string,nextJourneyDate:string){
 if(!endDate||!previousJourneyDate||!nextJourneyDate)return nextJourneyDate;
 const end=Date.parse(`${endDate}T12:00:00Z`),base=Date.parse(`${previousJourneyDate}T12:00:00Z`);
 if(!Number.isFinite(end)||!Number.isFinite(base)||end<=base)return nextJourneyDate;
 return datePlus(nextJourneyDate,Math.round((end-base)/86400000));
}
export function tareoReferenceInfo(departmentName:string|null|undefined){
 const normalized=String(departmentName||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
 const isEmergency=normalized.includes('EMERGENCIA');
 return isEmergency
  ?{type:'INC' as const,label:'Número INC',prefix:'INC',placeholder:'1901684968',hint:'Ingresa el número INC. Es opcional hasta que Operaciones apruebe su obligatoriedad por parámetro.'}
  :{type:'SST' as const,label:'Número SST',prefix:'',placeholder:'5040887',hint:'Ingresa el número SST. Es opcional hasta que Operaciones apruebe su obligatoriedad por parámetro.'};
}
export function normalizeTareoReference(value:string|null|undefined,type:'SST'|'INC'='SST'){
 let text=String(value??'').trim();
 if(type==='INC')text=text.replace(/^INC[\s:#-]*/i,'');
 return text.replace(/\s+/g,' ').slice(0,100);
}
export function tareoActivityProblem(record:Partial<Report>,requireComplete=true):string|null{
 const parameter=record.parameter||'A';
 if(!['A','B','C','D','E','F'].includes(parameter))return 'Selecciona un parámetro válido para la actividad.';
 if(parameter==='F'){
  if(record.service_name?.trim()||record.sst?.trim())return 'El parámetro F es almuerzo y no admite actividad operativa ni SST/INC.';
  if(record.task_detail?.trim()!=='Almuerzo')return 'El parámetro F debe registrarse automáticamente como Almuerzo.';
  return null;
 }
 if(!requireComplete)return null;
 if(parameter==='A'&&!record.service_name?.trim())return 'Completa la actividad operativa del bloque A antes de enviar.';
 if(!record.task_detail?.trim()){
  const guidance:Record<string,string>={A:'Describe el frente, cuadrilla o labor supervisada.',B:'Indica el punto de salida y el destino del traslado.',C:'Indica el documento, coordinación o gestión realizada.',D:'Indica el tema tratado o propósito de la reunión.',E:'Indica la inspección, charla, hallazgo o gestión QHSE realizada.'};
  return `Completa el detalle del bloque ${parameter}. ${guidance[parameter]||''}`.trim();
 }
 return null;
}
export function peruInstant(date:string,time:string){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^([01]\d|2[0-3]):[0-5]\d(?::00)?$/.test(time))throw new Error('Indica fecha y hora válidas en formato de 24 horas.');
 const value=Date.parse(`${date}T${time.slice(0,5)}:00-05:00`);
 if(!Number.isFinite(value)||peruNow(new Date(value)).date!==date)throw new Error('La fecha no es válida.');
 return value;
}
export function executionState(r:Partial<Report>){return r.start_time?(r.end_time?'finished':'running'):'planned'}
// Interpret legacy shift dates without rewriting stored rows. New entries never use shifts.
export function activityInterval(r:Partial<Report>):{start:number;end:number}|null{
 if(r.execution_version===1){
  if(!r.execution_start)return null;
  return {start:Date.parse(r.execution_start),end:r.execution_end?Date.parse(r.execution_end):Infinity};
 }
 if(!r.start_time||!r.work_date)return null;
 const anchor=r.shift?.match(/\d{2}:\d{2}/)?.[0];
 let start=peruInstant(r.work_date,r.start_time.slice(0,5));
 if(anchor&&r.start_time.slice(0,5)<anchor)start+=86400000;
 if(!r.end_time)return {start,end:Infinity};
 let end=peruInstant(r.work_date,r.end_time.slice(0,5));
 if(anchor&&r.end_time.slice(0,5)<anchor)end+=86400000;
 if(end<=start)end+=86400000;
 return {start,end};
}
export function editActivity(r:Report):Partial<Report>{
 const interval=activityInterval(r),start=interval?peruNow(new Date(interval.start)):null,end=interval&&Number.isFinite(interval.end)?peruNow(new Date(interval.end)):null;
 return {...r,execution_version:1,work_date:start?.date||r.work_date,jornada_date:r.jornada_date||r.work_date,start_time:start?.time||'',end_time:end?.time||'',end_date:end?.date||start?.date||r.work_date};
}
export function prepareActivity(r:Partial<Report>,now=Date.now()):Report{
 const result={...r,execution_version:1,jornada_date:r.jornada_date||r.work_date,execution_start:null,execution_end:null,duration_minutes:null} as Report;
 if(!r.work_date)throw new Error('Indica la fecha real de ejecución.');
 peruInstant(r.work_date,'00:00');peruInstant(result.jornada_date!,'00:00');
 if(result.jornada_date!>r.work_date)throw new Error('La jornada no puede comenzar después de la actividad.');
 if(r.end_time&&!r.start_time)throw new Error('Indica la hora de inicio antes del fin.');
 if(r.start_time){const start=peruInstant(r.work_date,r.start_time);if(start>now)throw new Error('El inicio real no puede estar en el futuro.');result.execution_start=new Date(start).toISOString();
  if(r.end_time){if(!r.end_date)throw new Error('Indica la fecha de fin, también si cruza medianoche.');const end=peruInstant(r.end_date,r.end_time);if(end<=start)throw new Error('El fin debe ser posterior al inicio. Revisa la fecha de fin.');if(end>now)throw new Error('Una actividad finalizada no puede terminar en el futuro. Corrige el fin o déjalo vacío para mantenerla En ejecución.');result.execution_end=new Date(end).toISOString();result.duration_minutes=(end-start)/60000;}
 }
 if(['enviado','aprobado'].includes(r.status||'')&&(!result.execution_start||!result.execution_end||!r.task_detail?.trim()))throw new Error('Completa la actividad y su horario antes de enviarla a revisión.');
 return result;
}
const show=(value:number)=>{const t=peruNow(new Date(value));return `${t.date} ${t.time}`};
export function findActivityConflict(records:Report[],draft:Report){
 const proposed=activityInterval(draft);if(!proposed)return null;
 let first:{record:Report;occupied:{start:number;end:number}}|null=null;
 for(const record of records){if(record.id===draft.id||record.kind!=='tareo'||record.owner_id!==draft.owner_id)continue;const occupied=activityInterval(record);if(occupied&&proposed.start<occupied.end&&occupied.start<proposed.end&&(!first||occupied.start<first.occupied.start))first={record,occupied};}
 return first;
}
export function activityConflict(records:Report[],draft:Report):string|null{
 const conflict=findActivityConflict(records,draft);if(!conflict)return null;
 return `Cruce con ${conflict.record.task_detail||'otra actividad'}: ${show(conflict.occupied.start)} – ${Number.isFinite(conflict.occupied.end)?show(conflict.occupied.end):'sin finalizar'}.`;
}
export function nextAvailableInterval(records:Report[],draft:Report):{startDate:string;startTime:string;endDate:string;endTime:string}|null{
 const proposed=activityInterval(draft);if(!proposed||!Number.isFinite(proposed.end)||proposed.end<=proposed.start)return null;
 const duration=proposed.end-proposed.start;
 const occupied=records.filter(r=>r.kind==='tareo'&&r.owner_id===draft.owner_id&&r.id!==draft.id)
  .map(activityInterval).filter((x):x is {start:number;end:number}=>Boolean(x)).sort((a,b)=>a.start-b.start);
 let start=proposed.start;
 for(const band of occupied){
  if(start+duration<=band.start)break;
  if(start<band.end&&band.start<start+duration){if(!Number.isFinite(band.end))return null;start=band.end;}
 }
 const first=peruNow(new Date(start)),last=peruNow(new Date(start+duration));
 return {startDate:first.date,startTime:first.time,endDate:last.date,endTime:last.time};
}
export function assessActivity(records:Report[],draft:Partial<Report>,now=Date.now()){
 try{
  const prepared=prepareActivity(draft,now);
  // Editor and save checks append edited rows after persisted reservations.
  // Keep the last version of each saved activity, preserving all unsaved rows.
  const lastIndex=new Map<string,number>();
  records.forEach((row,index)=>{if(row.id)lastIndex.set(row.id,index)});
  const current=records.filter((row,index)=>!row.id||lastIndex.get(row.id)===index);
  const conflict=activityConflict(current,prepared);
  const proposed=conflict?nextAvailableInterval(current,prepared):null;
  const next=proposed&&peruInstant(proposed.endDate,proposed.endTime)<=now?proposed:null;
  return {prepared,problem:null as string|null,conflict,next};
 }catch(e){return {prepared:null,problem:e instanceof Error?e.message:'Horario inválido.',conflict:null,next:null}}
}
export function suggestedStart(records:Report[],draft:Partial<Report>,now=new Date()):{date:string;time:string}|null{
 const today=peruNow(now),jornada=draft.jornada_date||draft.work_date;
 const own=records.filter(r=>r.kind==='tareo'&&r.owner_id===draft.owner_id&&r.id!==draft.id);
 const intervals=own.map(activityInterval).filter((x):x is {start:number;end:number}=>Boolean(x)).sort((a,b)=>a.start-b.start);
 const same=own.filter(r=>(r.jornada_date||r.work_date)===jornada).map(activityInterval).filter((x):x is {start:number;end:number}=>Boolean(x));
 if(same.some(x=>!Number.isFinite(x.end)))return null;
 let candidate=draft.work_date===today.date?peruInstant(today.date,today.time):same.length?Math.max(...same.map(x=>x.end)):null;
 if(candidate===null)return null;
 // The proposal is only a free start, never an invented duration or break.
 for(const occupied of intervals)if(occupied.start<=candidate&&candidate<occupied.end){if(!Number.isFinite(occupied.end))return null;candidate=occupied.end;}
 return peruNow(new Date(candidate));
}

export function journeyActivities(records:Report[],target:Pick<Report,'owner_id'|'work_date'|'jornada_date'>){
 const jornada=target.jornada_date||target.work_date;
 return records.filter(record=>record.kind==='tareo'&&record.owner_id===target.owner_id&&(record.jornada_date||record.work_date)===jornada)
  .sort((a,b)=>(a.execution_start||a.created_at).localeCompare(b.execution_start||b.created_at));
}
export function groupTareoJourneys(records:Report[]){
 const groups=new Map<string,Report[]>();
 for(const record of records){const key=`${record.owner_id}|${record.jornada_date||record.work_date}`;groups.set(key,[...(groups.get(key)||[]),record])}
 return [...groups.values()].map(group=>{
  const ordered=[...group].sort((a,b)=>(a.execution_start||a.created_at).localeCompare(b.execution_start||b.created_at));
  const first=ordered[0],last=ordered.at(-1)!,states=new Set(group.map(row=>row.status));
  const status:Report['status']=states.size===1?first.status:'borrador';
  return {...first,work_date:first.jornada_date||first.work_date,jornada_date:first.jornada_date||first.work_date,status,
   journey_status_mixed:states.size>1,
   journey_comment:group.find(row=>row.journey_comment!==null&&row.journey_comment!==undefined)?.journey_comment||null,
   review_comment:group.find(row=>row.review_comment)?.review_comment||null,
   task_detail:group.length===1?first.task_detail:`${group.length} actividades en la jornada`,start_time:first.start_time,end_time:last.end_time,
   execution_end:last.execution_end,duration_minutes:group.reduce((total,row)=>total+(row.duration_minutes||0),0),journey_activity_count:group.length} as Report;
 });
}

export function reconcileTareoRevisionConflict(records:Report[],latest:Report[],pending:Partial<Report>[],ownerId:string){
 return {records:[...latest,...records.filter(row=>row.kind!=='tareo'||row.owner_id!==ownerId)],reservations:latest,pending};
}

const mergeableActivityFields=(['work_date','jornada_date','end_date','status','unit_name','service_name','sst','task_detail','parameter','comments','journey_comment','start_time','end_time'] as const) satisfies readonly (keyof Report)[];
const sameValue=(left:unknown,right:unknown)=>Object.is(left,right);
export type TareoMergeConflict={id:string;fields:string[];deleted:boolean};
export type TareoMergeResult={merged:Partial<Report>[];changed:Partial<Report>[];deleted:Partial<Report>[];conflicts:TareoMergeConflict[]};

// Three-way merge: the opening snapshot is the common ancestor. Server-owned
// fields always come from the latest row and only actual local differences are saved.

// A new activity must not inherit the journey header's persisted row ID.
export function mergeJourneyActivity(header:Partial<Report>,activity:Partial<Report>):Partial<Report>{
 return {...header,...activity,id:activity.id};
}

export function mergeTareoActivities(original:Partial<Report>[],pending:Partial<Report>[],latest:Partial<Report>[]):TareoMergeResult{
 const baseById=new Map(original.filter(row=>row.id).map(row=>[row.id!,row]));
 const latestById=new Map(latest.filter(row=>row.id).map(row=>[row.id!,row]));
 const pendingIds=new Set(pending.map(row=>row.id).filter((id):id is string=>Boolean(id)));
 const merged:Partial<Report>[]=[],changed:Partial<Report>[]=[],deleted:Partial<Report>[]=[],conflicts:TareoMergeConflict[]=[];
 for(const local of pending){
  if(!local.id){merged.push(local);changed.push(local);continue}
  const base=baseById.get(local.id),remote=latestById.get(local.id);
  if(base&&!remote){conflicts.push({id:local.id,fields:[],deleted:true});continue}
  if(!base||!remote){conflicts.push({id:local.id,fields:[],deleted:false});continue}
  const result:Partial<Report>={...remote};const conflicting:string[]=[];
  for(const field of mergeableActivityFields){
   const localChanged=!sameValue(local[field],base[field]);
   const remoteChanged=!sameValue(remote[field],base[field]);
   if(localChanged&&remoteChanged&&!sameValue(local[field],remote[field]))conflicting.push(field);
   else if(localChanged)(result as Record<string,unknown>)[field]=local[field];
  }
  if(conflicting.length){conflicts.push({id:local.id,fields:conflicting,deleted:false});continue}
  result.record_revision=remote.record_revision;
  merged.push(result);
  if(mergeableActivityFields.some(field=>!sameValue(result[field],remote[field])))changed.push(result);
 }
 for(const [id,base] of baseById){
  if(pendingIds.has(id))continue;
  const remote=latestById.get(id);
  if(!remote)continue;
  if(remote.record_revision!==base.record_revision){
   conflicts.push({id,fields:['record_revision'],deleted:false});
   continue;
  }
  deleted.push(remote);
 }
 const known=new Set(pending.map(row=>row.id).filter(Boolean));
 for(const remote of latest)if(remote.id&&!known.has(remote.id)&&!baseById.has(remote.id))merged.push(remote);
 return {merged,changed,deleted,conflicts};
}

// A shift keeps its original reporting date even after midnight.
export function nextJourneyBlock(previous:Partial<Report>,jornada:string){
 const complete=previous.start_time&&previous.end_time&&/^([01]\d|2[0-3]):[0-5]\d$/.test(previous.end_time);
 const work_date=(complete&&previous.end_date)||previous.work_date||jornada;
 return {jornada_date:jornada,work_date,end_date:work_date,start_time:complete?previous.end_time!:'',end_time:''};
}

export function changeBlockStart(row:Partial<Report>,work_date:string){
 const start=row.work_date||row.jornada_date||work_date;
 const end=row.end_date||start;
 return {work_date,end_date:end>work_date&&end!==start?end:work_date};
}

// Only infer a short overnight interval. Ambiguous times require the existing checkbox.
export function updateJourneyTime(rows:Partial<Report>[],index:number,patch:Partial<Report>,jornada:string){
 const result=rows.slice();
 const row={...rows[index],...patch};
 result[index]=row;
 const date=row.work_date||jornada;
 const {start_time:start,end_time:end}=row;
 const valid=/^([01]\d|2[0-3]):[0-5]\d$/;
 if(date&&('start_time' in patch||'end_time' in patch)&&start&&end&&valid.test(start)&&valid.test(end)){
  const minutes=(v:string)=>Number(v.slice(0,2))*60+Number(v.slice(3));
  const span=minutes(end)-minutes(start);
  if(span<0&&1440+span<=720)row.end_date=datePlus(date);
  else row.end_date=date;
 }
 // Carry a changed midnight boundary through new blocks only.
 for(let i=index+1;i<rows.length;i++){
  const previous=result[i-1],current=rows[i];
  if(current.id||!previous.end_time||!previous.end_date||previous.end_date===rows[i-1].end_date)break;
  result[i]={...current,...changeBlockStart(current,previous.end_date)};
 }
 return result;
}
