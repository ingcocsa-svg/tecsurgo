import type {SupabaseClient} from '@supabase/supabase-js';
import type {AccompanimentData,Catalog,Displacement,Profile,Report} from './types';

const normalizeCatalogName=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleUpperCase('es').trim().replace(/\s+/g,' ');
const parseClock=(value:string)=>{const match=value.match(/^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/);return match?Number(match[1])*60+Number(match[2]):null};
const displacementDuration=(item:Displacement)=>{
 const start=parseClock(item.start_time||''),end=parseClock(item.end_time||'');
 if(start===null||end===null)return null;
 const hasDayFlags=item.start_next_day!==undefined||item.arrival_next_day!==undefined;
 if(!hasDayFlags)return (end-start+1440)%1440;
 const elapsed=end+(item.arrival_next_day?1440:0)-start-(item.start_next_day?1440:0);
 return elapsed>=0?elapsed:null;
};
export function returnMetrics(item:Displacement){
 const clock=(value?:string,next?:boolean)=>{
  const minute=parseClock(value||'');
  return minute===null?null:minute+(next?1440:0);
 };
 const start=clock(item.start_time,item.start_next_day),outbound=displacementDuration(item);
 const arrival=start!==null&&outbound!==null?start+outbound:null;
 const exit=clock(item.site_exit,item.site_exit_next_day),base=clock(item.base_arrival,item.base_arrival_next_day);
 const stay=arrival!==null&&exit!==null&&exit>arrival?exit-arrival:null;
 const back=exit!==null&&base!==null&&base>exit?base-exit:null;
 const total=outbound!==null&&outbound>0&&back!==null&&stay!==null?outbound+back:null;
 return {stay,back,total,away:total!==null&&stay!==null?total+stay:null};
}
const persistedDisplacements=(record:Partial<Report>):Displacement[]=>{
 if(Array.isArray(record.displacements)&&record.displacements.length)return record.displacements.map(({source_record_id,...item})=>({...item,scheduled_time:item.scheduled_time||'',start_time:item.start_time||'',end_time:item.end_time||'',incidents:item.incidents??item.comments??''}));
 if(record.start_time||record.end_time||record.comments||record.contractor||record.sst||record.task_detail)return [{scheduled_time:'',start_time:record.start_time||'',end_time:record.end_time||'',incidents:record.comments||'',comments:record.comments||'',contractor:record.contractor||'',foreman:record.foreman||'',activity:record.task_detail||'',sst:record.sst||'',status:'REALIZADA'}];
 return [{scheduled_time:'',start_time:'',end_time:'',incidents:''}];
};
const localDateISO=()=>{
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
 const part=(type:Intl.DateTimeFormatPartTypes)=>parts.find(item=>item.type===type)?.value||'';
 return `${part('year')}-${part('month')}-${part('day')}`;
};
const addCalendarDay=(date:string)=>{const [year,month,day]=date.split('-').map(Number);return new Date(Date.UTC(year,month-1,day+1)).toISOString().slice(0,10)};
const futureLocalTime=(date:string,time:string,nextDay:boolean)=>{
 const actualDate=nextDay?addCalendarDay(date):date;
 return Date.parse(`${actualDate}T${time.slice(0,5)}:00-05:00`)>Date.now();
};

// Salidas and Acompañamiento: ownership and lifecycle are independent of review privileges.
export function operationalDetailsEditable(record:Partial<Report>,actor:Profile|null|undefined):boolean{
 return Boolean(actor?.active&&(!actor.approval_status||actor.approval_status==='approved')&&
  ['supervisor','admin','jefe'].includes(actor.role)&&record.owner_id===actor.id&&
  (record.department_id??null)===(actor.department_id??null)&&!record.journey_status_mixed&&
  ['borrador','observado'].includes(record.status||'borrador'));
}
export function operationalReviewAllowed(record:Partial<Report>,actor:Profile|null|undefined):boolean{
 return Boolean(actor?.active&&(!actor.approval_status||actor.approval_status==='approved')&&
  record.id&&record.owner_id!==actor.id&&!record.journey_status_mixed&&
  ['enviado','observado'].includes(record.status||'')&&
  (actor.role==='admin'||(actor.role==='jefe'&&Boolean(actor.department_id)&&actor.department_id===record.department_id)));
}

export function validateOperationalRecord(record:Report,actor:Profile,catalog?:Catalog[]){
 if(!actor.active||(actor.approval_status&&actor.approval_status!=='approved'))return 'Tu cuenta no tiene acceso operativo.';
 if(!record.owner_id||(!record.id&&record.owner_id!==actor.id))return 'Solo puedes crear registros de tu propia cuenta.';
 if(actor.role!=='admin'&&(!actor.department_id||record.department_id!==actor.department_id))return 'El registro debe pertenecer a tu departamento actual.';
 if(!record.id&&record.department_id!==actor.department_id)return 'El departamento del registro no coincide con tu perfil.';
 if(!/^\d{4}-\d{2}-\d{2}$/.test(record.work_date)||!Number.isFinite(Date.parse(`${record.work_date}T12:00:00Z`))||new Date(`${record.work_date}T12:00:00Z`).toISOString().slice(0,10)!==record.work_date)return 'Indica una fecha válida.';
 if(!record.task_detail?.trim()&&record.kind!=='salida'&&record.kind!=='acompanamiento'&&!(record.kind==='tareo'&&record.status==='borrador'))return 'Escribe el detalle del trabajo realizado.';
 if(!['tareo','salida','acompanamiento'].includes(record.kind))return 'Formato de registro no válido.';
 if(!['borrador','enviado','aprobado','observado'].includes(record.status))return 'Estado no válido.';
 if(record.kind==='salida'){
  const items=persistedDisplacements(record),submitting=record.status!=='borrador';
  if(!items.length)return 'Agrega al menos un desplazamiento.';
  if(submitting&&(!record.contractor?.trim()||!record.sst?.trim()))return 'Para enviar Salidas se requiere al menos un contratista y un SST en el reporte.';
  for(let i=0;i<items.length;i++){
   const item=items[i],status=item.status||'REALIZADA',number=i+1;
   if(!['REALIZADA','CANCELADA','REPROGRAMADA','NO REALIZADA'].includes(status))return `Selecciona un estado operativo válido en el desplazamiento ${number}.`;
   for(const [label,time] of [['programada',item.scheduled_time],['salida',item.start_time],['llegada',item.end_time],['de salida de obra',item.site_exit],['de llegada a base',item.base_arrival]] as const){
    if(time&&!/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time))return `Completa correctamente la hora ${label} del desplazamiento ${number}.`;
   }
   if(item.reschedule_at&&(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(item.reschedule_at)||!Number.isFinite(Date.parse(item.reschedule_at))))return `Completa correctamente la nueva fecha y hora del desplazamiento ${number}.`;
   if(!submitting)continue;
   if(item.site_exit||item.base_arrival){
    if(status!=='REALIZADA')return `Elimina el retorno del desplazamiento ${number} porque no se realizó.`;
    if(!item.site_exit||!item.base_arrival)return `Completa ambas horas de retorno o deja las dos vacías en el desplazamiento ${number}.`;
    const {stay,back}=returnMetrics(item);
    if(stay===null)return `La salida de obra debe ser posterior a la llegada a obra en el desplazamiento ${number}. Revisa Día siguiente.`;
    if(back===null)return `La llegada a base debe ser posterior a la salida de obra en el desplazamiento ${number}. Revisa Día siguiente.`;
    if(futureLocalTime(record.work_date,item.site_exit,!!item.site_exit_next_day)||futureLocalTime(record.work_date,item.base_arrival,!!item.base_arrival_next_day))return `El retorno del desplazamiento ${number} no puede tener horas futuras.`;
   }
   if(Boolean(item.start_time)!==Boolean(item.end_time))return `Completa salida y llegada del desplazamiento ${number}, o deja ambas horas vacías.`;
   if(item.start_time&&item.end_time){
    const elapsed=displacementDuration(item);
    if(elapsed===null||elapsed===0)return `La llegada debe ser posterior a la salida en el desplazamiento ${number}. Revisa la opción Día siguiente.`;
   }
   if(!item.contractor?.trim())return `Selecciona el contratista del desplazamiento ${number}.`;
   if(!item.foreman?.trim())return `Completa el capataz o responsable del desplazamiento ${number} (puedes indicar SIN CAPATAZ).`;
   if(item.activity?.trim()&&item.activity_catalog_id){
    if(catalog){
     const selected=catalog.find(option=>option.id===item.activity_catalog_id&&option.active&&['actividad','servicio'].includes(option.kind));
     if(!selected)return `La actividad del desplazamiento ${number} ya no está activa en el catálogo. Selecciónala nuevamente.`;
     if(normalizeCatalogName(selected.name)!==normalizeCatalogName(item.activity))return `La actividad del desplazamiento ${number} no coincide con la opción seleccionada del catálogo.`;
     if(selected.department_id&&selected.department_id!==record.department_id)return `La actividad del desplazamiento ${number} no corresponde al departamento del supervisor.`;
     if((item.activity_department_id??null)!==(selected.department_id??null))return `Actualiza la actividad del desplazamiento ${number} desde el catálogo autorizado.`;
    }
   }else if(item.activity_catalog_id||item.activity_department_id)return `Vuelve a seleccionar la actividad del desplazamiento ${number} o escríbela como texto libre.`;
   if(status==='REALIZADA'){
    if(!item.start_time||!item.end_time)return `Para REALIZADA completa salida y llegada del desplazamiento ${number}.`;
    if(item.reschedule_at)return `Elimina la reprogramación del desplazamiento ${number} porque figura como REALIZADA.`;
    if(record.work_date>localDateISO())return `Una salida REALIZADA no puede tener fecha futura (desplazamiento ${number}).`;
    if(futureLocalTime(record.work_date,item.start_time,Boolean(item.start_next_day))||futureLocalTime(record.work_date,item.end_time,Boolean(item.arrival_next_day)))return `Una salida REALIZADA no puede tener horas reales futuras (desplazamiento ${number}).`;
   }else{
    if(!item.status_reason?.trim())return `Completa el motivo del estado en el desplazamiento ${number}.`;
    if(status==='REPROGRAMADA'){
     if(item.start_time||item.end_time)return `Una salida REPROGRAMADA no debe conservar horas reales (desplazamiento ${number}).`;
     if(!item.reschedule_at)return `Completa la nueva fecha y hora del desplazamiento ${number}.`;
     if(item.reschedule_at.slice(0,10)<record.work_date)return `La reprogramación del desplazamiento ${number} no puede ser anterior a la fecha del reporte.`;
    }else if(item.start_time||item.end_time||item.reschedule_at)return `Para ${status}, elimina las horas reales y cualquier reprogramación del desplazamiento ${number}.`;
   }
  }
 }
 if(record.kind==='acompanamiento'&&record.status!=='borrador'){
  const data=record.accompaniment_data;
  if(!record.contractor?.trim())return 'Selecciona el contratista de la cuadrilla.';
  if(!record.foreman?.trim())return 'Indica el capataz o responsable de la cuadrilla.';
  if(!data?.activity?.trim())return 'Selecciona o escribe una actividad operativa para el acompañamiento.';
  if(!data.activity_catalog_id&&data.activity_department_id)return 'Actualiza la actividad desde el catálogo autorizado o escríbela como texto libre.';
  if(data.activity_catalog_id&&catalog){
   const selected=catalog.find(item=>item.id===data.activity_catalog_id&&item.active&&['actividad','servicio'].includes(item.kind));
   if(!selected)return 'La actividad del acompañamiento ya no está activa. Selecciónala nuevamente.';
   if(normalizeCatalogName(selected.name)!==normalizeCatalogName(data.activity))return 'La actividad no coincide con la opción seleccionada del catálogo.';
   if(selected.department_id&&selected.department_id!==record.department_id)return 'La actividad no corresponde al departamento del supervisor.';
   if((data.activity_department_id??null)!==(selected.department_id??null))return 'Actualiza la actividad desde el catálogo autorizado.';
  }
  const quantities=Object.values(record.crew||{}).map(Number);
  if(!quantities.length||quantities.some(value=>!Number.isInteger(value)||value<0)||quantities.reduce((sum,value)=>sum+value,0)<=0)return 'Registra al menos una persona en la composición de la cuadrilla.';
  const details=Array.isArray(data.details)?data.details:[];
  if(!details.length)return 'Agrega al menos un intervalo de acompañamiento.';
  const intervals:Array<{start:number;end:number;index:number}>=[];
  for(let i=0;i<details.length;i++){
   const item=details[i],number=i+1;
   if(!['TRABAJO OPERATIVO','CHARLA DE SEGURIDAD','VERIFICACIÓN','TRASLADO','ESPERA','OTROS'].includes(String(item.type||'').toUpperCase()))return `Selecciona un tipo válido en el intervalo ${number}.`;
   const start=parseClock(item.start_time||''),end=parseClock(item.end_time||'');
   if(start===null||end===null)return `Completa la hora de inicio y fin del intervalo ${number}.`;
   const absoluteStart=start+(item.start_next_day?1440:0),absoluteEnd=end+(item.end_next_day?1440:0);
   if(absoluteEnd<=absoluteStart)return `El fin debe ser posterior al inicio en el intervalo ${number}. Marca “Día siguiente” cuando corresponda.`;
   if(!item.description?.trim())return `Completa la descripción de la actividad en el intervalo ${number}.`;
   if(record.work_date>localDateISO())return 'La fecha del acompañamiento no puede ser futura.';
   if(futureLocalTime(record.work_date,item.start_time,Boolean(item.start_next_day))||futureLocalTime(record.work_date,item.end_time,Boolean(item.end_next_day)))return `El intervalo ${number} contiene una hora futura.`;
   intervals.push({start:absoluteStart,end:absoluteEnd,index:i});
  }
  intervals.sort((a,b)=>a.start-b.start);
  for(let i=1;i<intervals.length;i++)if(intervals[i].start<intervals[i-1].end)return `Los intervalos ${intervals[i-1].index+1} y ${intervals[i].index+1} se superponen.`;
  if(intervals.reduce((sum,item)=>sum+item.end-item.start,0)>1439)return 'La duración acumulada del acompañamiento no puede superar 23 h 59 min.';
 }
 if(record.kind==='tareo'&&record.execution_version===1){
  for(const value of [record.execution_start,record.execution_end])if(value&&!Number.isFinite(Date.parse(value)))return 'Completa correctamente el horario real.';
  if(record.execution_start&&record.execution_end&&Date.parse(record.execution_end)<=Date.parse(record.execution_start))return 'El fin real debe ser posterior al inicio real.';
  if(['enviado','aprobado'].includes(record.status)&&(!record.execution_start||!record.execution_end))return 'Completa el horario real antes de enviar el registro a revisión.';
 }else if(record.kind!=='salida'&&record.kind!=='acompanamiento'){
  if(Boolean(record.start_time)!==Boolean(record.end_time))return 'Completa inicio y fin, o deja ambos vacíos.';
  for(const value of [record.start_time,record.end_time])if(value&&!/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value))return 'Completa correctamente el horario.';
  if(record.start_time&&record.end_time&&record.start_time.slice(0,5)===record.end_time.slice(0,5))return 'El inicio y el fin no pueden ser iguales.';
  if(['enviado','aprobado'].includes(record.status)&&(!record.start_time||!record.end_time))return 'Completa el horario real antes de enviar el registro a revisión.';
 }
 return null;
}

// Uses only the original operational schema. Authentication and RLS remain on
// Supabase; no administration RPC, browser cache or simulated persistence.
function stableJson(value:unknown):string{
 if(Array.isArray(value))return `[${value.map(stableJson).join(',')}]`;
 if(value&&typeof value==='object')return `{${Object.keys(value as Record<string,unknown>).sort().map(key=>JSON.stringify(key)+':'+stableJson((value as Record<string,unknown>)[key])).join(',')}}`;
 return JSON.stringify(value)??'undefined';
}
export async function saveOperationalRecord(client:SupabaseClient,record:Report,actor:Profile,catalog?:Catalog[]):Promise<Report>{
 if(record.kind==='salida'||record.kind==='acompanamiento'){
  if(!actor.active||(actor.approval_status&&actor.approval_status!=='approved')||!['supervisor','admin','jefe'].includes(actor.role)||record.owner_id!==actor.id||(record.department_id??null)!==(actor.department_id??null)||record.journey_status_mixed)throw new Error('Solo el propietario puede guardar su propio reporte.');
  if(!['borrador','enviado','observado'].includes(record.status)||(!record.id&&record.status==='observado'))throw new Error('Estado no permitido para guardar el reporte.');
 }
 if(record.kind==='salida'){
  const displacements=persistedDisplacements(record),first=displacements[0],primary=displacements.find(item=>item.status==='REALIZADA'&&item.start_time&&item.end_time)||first,activity=displacements.find(item=>item.activity?.trim())||first,contractor=displacements.find(item=>item.contractor?.trim())?.contractor||record.contractor||null,sst=displacements.find(item=>item.sst?.trim())?.sst||record.sst||null;
  record={...record,displacements,contractor,foreman:first?.foreman||displacements.find(item=>item.foreman?.trim())?.foreman||record.foreman||null,sst,task_detail:activity?.activity?.trim()||record.task_detail||null,start_time:primary?.start_time||null,end_time:primary?.end_time||null,duration_minutes:primary?displacementDuration(primary):null,comments:record.journey_comment?.trim()||record.comments||null,journey_comment:null};
 }
 const problem=validateOperationalRecord(record,actor,catalog);if(problem)throw new Error(problem);
 const payload={owner_id:record.owner_id,department_id:record.department_id,kind:record.kind,work_date:record.work_date,status:record.status,
  shift:record.shift||null,unit_name:record.unit_name||null,service_name:record.service_name||null,sst:record.sst||null,
  contractor:record.contractor?.trim()||null,foreman:record.foreman||null,task_detail:record.task_detail?.trim()??'',parameter:record.parameter||null,
  start_time:record.start_time||null,end_time:record.end_time||null,duration_minutes:record.duration_minutes??null,comments:record.comments||null,crew:record.crew??{},...(record.kind==='salida'?{displacements:record.displacements??[]}:{}),...(record.kind==='acompanamiento'?{accompaniment_data:record.accompaniment_data??{base:'',work:'',activity:'',activity_catalog_id:null,activity_department_id:null,ssts:[],details:[],incidents:[]} as AccompanimentData}:{})};
 // UPDATE must not run the legacy BEFORE INSERT ownership trigger (UPSERT did).
 const write=record.id?client.from('work_records').update(payload).eq('id',record.id):client.from('work_records').insert(payload);
 const {data:written,error:writeError}=await write.select('id').single();
 if(writeError)throw new Error(writeError.message);
 if(!written?.id)throw new Error('Supabase no confirmó el registro. No se ha mostrado como guardado.');
 const {data:read,error:readError}=await client.from('work_records').select('*').eq('id',written.id).single();
 if(readError||!read)throw new Error(`Supabase aceptó el registro ${written.id}, pero no se pudo confirmar su lectura. Actualiza la consulta antes de volver a guardar.`);
 const savedDisplacements=Array.isArray(read.displacements)?read.displacements as Displacement[]:[];
 const expectedDisplacements=record.kind==='salida'?record.displacements||[]:[];
 const displacementKeys=['contractor','foreman','activity','activity_catalog_id','activity_department_id','sst','status','status_reason','delay_reason','reschedule_at','scheduled_time','start_time','end_time','site_exit','base_arrival','incidents','comments'] as const;
 const displacementMismatch=record.kind==='salida'&&(
  savedDisplacements.length!==expectedDisplacements.length||
  expectedDisplacements.some((item,index)=>{
   const saved=savedDisplacements[index];if(!saved)return true;
   return displacementKeys.some(key=>String(saved[key]??'')!==String(item[key]??''))||
    !!saved.site_exit_next_day!==!!item.site_exit_next_day||!!saved.base_arrival_next_day!==!!item.base_arrival_next_day||
    Boolean(saved.start_next_day)!==Boolean(item.start_next_day)||Boolean(saved.arrival_next_day)!==Boolean(item.arrival_next_day);
  })
 );
 const accompanimentMismatch=record.kind==='acompanamiento'&&stableJson(read.accompaniment_data??{})!==stableJson(payload.accompaniment_data??{});
 if(read.id!==written.id||read.owner_id!==payload.owner_id||read.department_id!==payload.department_id||read.work_date!==payload.work_date||read.task_detail!==payload.task_detail||displacementMismatch||accompanimentMismatch||(record.kind==='salida'&&(read.comments||null)!==(payload.comments||null)))throw new Error(`La lectura del registro ${written.id} no coincide con lo enviado. Actualiza la consulta antes de volver a guardar.`);
 return read as Report;
}
