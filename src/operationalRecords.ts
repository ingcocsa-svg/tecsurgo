import type {SupabaseClient} from '@supabase/supabase-js';
import type {Displacement,Profile,Report} from './types';

const displacementDuration=(start:string,end:string)=>{const parse=(value:string)=>{const match=value.match(/^(\d\d):(\d\d)/);return match?Number(match[1])*60+Number(match[2]):null},a=parse(start),b=parse(end);return a===null||b===null?null:(b-a+1440)%1440};
const persistedDisplacements=(record:Partial<Report>):Displacement[]=>{
 if(Array.isArray(record.displacements)&&record.displacements.length)return record.displacements.map(item=>({scheduled_time:item.scheduled_time||'',start_time:item.start_time||'',end_time:item.end_time||'',incidents:item.incidents||''}));
 if(record.start_time||record.end_time||record.comments)return [{scheduled_time:'',start_time:record.start_time||'',end_time:record.end_time||'',incidents:record.comments||''}];
 return [{scheduled_time:'',start_time:'',end_time:'',incidents:''}];
};

export function validateOperationalRecord(record:Report,actor:Profile){
 if(!actor.active||(actor.approval_status&&actor.approval_status!=='approved'))return 'Tu cuenta no tiene acceso operativo.';
 if(!record.owner_id||(!record.id&&record.owner_id!==actor.id))return 'Solo puedes crear registros de tu propia cuenta.';
 if(actor.role!=='admin'&&(!actor.department_id||record.department_id!==actor.department_id))return 'El registro debe pertenecer a tu departamento actual.';
 if(!record.id&&record.department_id!==actor.department_id)return 'El departamento del registro no coincide con tu perfil.';
 if(!/^\d{4}-\d{2}-\d{2}$/.test(record.work_date)||!Number.isFinite(Date.parse(`${record.work_date}T12:00:00Z`))||new Date(`${record.work_date}T12:00:00Z`).toISOString().slice(0,10)!==record.work_date)return 'Indica una fecha válida.';
 if(!record.task_detail?.trim()&&!(record.kind==='tareo'&&record.status==='borrador'))return 'Escribe el detalle del trabajo realizado.';
 if(!['tareo','salida','acompanamiento'].includes(record.kind))return 'Formato de registro no válido.';
 if(!['borrador','enviado','aprobado','observado'].includes(record.status))return 'Estado no válido.';
 if(record.kind==='salida'&&(!record.contractor?.trim()||!record.sst?.trim()))return 'En salida, contratista y SST son obligatorios.';
 if(record.kind==='salida'){
  const items=persistedDisplacements(record);
  if(['enviado','aprobado'].includes(record.status)&&(!items.length||items.some(item=>!item.start_time||!item.end_time)))return 'Completa los horarios de todos los desplazamientos antes de enviar.';
  for(const item of items){
   if(Boolean(item.start_time)!==Boolean(item.end_time))return 'Completa salida y llegada de cada desplazamiento, o deja ambos horarios vacíos.';
   for(const value of [item.scheduled_time,item.start_time,item.end_time])if(value&&!/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value))return 'Completa correctamente los horarios de los desplazamientos.';
   if(item.start_time&&item.end_time&&displacementDuration(item.start_time,item.end_time)===0)return 'La salida y llegada de un desplazamiento no pueden ser iguales.';
  }
 }
 if(record.kind==='acompanamiento'&&!record.contractor?.trim())return 'El contratista es obligatorio en acompañamiento.';
 if(record.kind==='tareo'&&record.execution_version===1){
  for(const value of [record.execution_start,record.execution_end])if(value&&!Number.isFinite(Date.parse(value)))return 'Completa correctamente el horario real.';
  if(record.execution_start&&record.execution_end&&Date.parse(record.execution_end)<=Date.parse(record.execution_start))return 'El fin real debe ser posterior al inicio real.';
  if(['enviado','aprobado'].includes(record.status)&&(!record.execution_start||!record.execution_end))return 'Completa el horario real antes de enviar el registro a revisión.';
 }else{
  if(Boolean(record.start_time)!==Boolean(record.end_time))return 'Completa inicio y fin, o deja ambos vacíos.';
  for(const value of [record.start_time,record.end_time])if(value&&!/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value))return 'Completa correctamente el horario.';
  if(record.start_time&&record.end_time&&record.start_time.slice(0,5)===record.end_time.slice(0,5))return 'El inicio y el fin no pueden ser iguales.';
  if(['enviado','aprobado'].includes(record.status)&&(!record.start_time||!record.end_time))return 'Completa el horario real antes de enviar el registro a revisión.';
 }
 return null;
}

// Uses only the original operational schema. Authentication and RLS remain on
// Supabase; no administration RPC, browser cache or simulated persistence.
export async function saveOperationalRecord(client:SupabaseClient,record:Report,actor:Profile):Promise<Report>{
 if(record.kind==='salida'){
  const displacements=persistedDisplacements(record),first=displacements[0];
  record={...record,displacements,start_time:first?.start_time||null,end_time:first?.end_time||null,duration_minutes:first?displacementDuration(first.start_time,first.end_time):null,comments:first?.incidents||null};
 }
 const problem=validateOperationalRecord(record,actor);if(problem)throw new Error(problem);
 const payload={owner_id:record.owner_id,department_id:record.department_id,kind:record.kind,work_date:record.work_date,status:record.status,
  shift:record.shift||null,unit_name:record.unit_name||null,service_name:record.service_name||null,sst:record.sst||null,
  contractor:record.contractor||null,foreman:record.foreman||null,task_detail:record.task_detail?.trim(),parameter:record.parameter||null,
  start_time:record.start_time||null,end_time:record.end_time||null,duration_minutes:record.duration_minutes??null,comments:record.comments||null,crew:record.crew??{},...(record.kind==='salida'?{displacements:record.displacements??[]}:{})};
 // UPDATE must not run the legacy BEFORE INSERT ownership trigger (UPSERT did).
 const write=record.id?client.from('work_records').update(payload).eq('id',record.id):client.from('work_records').insert(payload);
 const {data:written,error:writeError}=await write.select('id').single();
 if(writeError)throw new Error(writeError.message);
 if(!written?.id)throw new Error('Supabase no confirmó el registro. No se ha mostrado como guardado.');
 const {data:read,error:readError}=await client.from('work_records').select('*').eq('id',written.id).single();
 if(readError||!read)throw new Error(`Supabase aceptó el registro ${written.id}, pero no se pudo confirmar su lectura. Actualiza la consulta antes de volver a guardar.`);
 if(read.id!==written.id||read.owner_id!==payload.owner_id||read.department_id!==payload.department_id||read.work_date!==payload.work_date||read.task_detail!==payload.task_detail)throw new Error(`La lectura del registro ${written.id} no coincide con lo enviado. Actualiza la consulta antes de volver a guardar.`);
 return read as Report;
}
