import type {SupabaseClient} from '@supabase/supabase-js';
import type {Profile,Report} from './types';
import {validateOperationalRecord} from './operationalRecords';
import {prepareActivity,tareoActivityProblem} from './tareoExecution';

export const TAREO_CLIENT_BUILD=20261204230000;

export class TareoExecutionApiError extends Error{
 constructor(message:string,public readonly code?:string){super(message);this.name='TareoExecutionApiError'}
}
export function isTareoRevisionConflict(error:unknown):error is TareoExecutionApiError{
 return error instanceof TareoExecutionApiError&&error.code==='40001';
}
function throwRpcError(error:{message:string;code?:string}):never{throw new TareoExecutionApiError(error.message,error.code)}

export async function executionAvailable(client:SupabaseClient){
 try{const {data,error}=await client.rpc('tareo_execution_status');return !error&&data===1}catch{return false}
}
// Read through work_records RLS. Reservations are private to PostgreSQL and
// remain the authoritative exclusion constraint for concurrent writes.
export async function listOwnerActivities(client:SupabaseClient,ownerId:string):Promise<Report[]>{
 const rows:Report[]=[];
 for(let from=0;;from+=500){
  const {data,error}=await client.from('work_records').select('*').eq('owner_id',ownerId).eq('kind','tareo').order('created_at',{ascending:false}).order('id',{ascending:false}).range(from,from+499);
  if(error)throw new Error(error.message);
  rows.push(...(data||[]) as Report[]);
  if(!data||data.length<500)return rows;
 }
}
export async function saveActivities(client:SupabaseClient,records:Report[],actor:Profile):Promise<Report[]>{
 const unique=new Map<string,Report>();
 for(const record of records){
  const item=prepareActivity(record),fieldProblem=tareoActivityProblem(item,item.status!=='borrador');if(fieldProblem)throw new Error(fieldProblem);const problem=validateOperationalRecord(item,actor);if(problem)throw new Error(problem);
  const key=record.id?`id:${record.id}`:record.client_request_id?`request:${record.client_request_id}`:null;
  if(!key)throw new Error('Falta el identificador de una actividad nueva.');
  const previous=unique.get(key);
  if(previous){
   const a=prepareActivity(previous);
   if(JSON.stringify(a)!==JSON.stringify(item))throw new Error('La misma actividad aparece más de una vez con datos diferentes. Actualiza la jornada antes de guardar.');
  }else unique.set(key,record);
 }
 const rows=[...unique.values()];
 if(!rows.length)throw new Error('Agrega al menos una actividad a la jornada.');
 const jornadaDate=rows[0].jornada_date||rows[0].work_date;
 if(rows.some(row=>(row.jornada_date||row.work_date)!==jornadaDate))throw new Error('Guarda una sola jornada por operación.');
 return saveJourney(client,actor.id,jornadaDate,rows,[],rows[0].journey_comment||'',actor);
}
export async function saveJourney(client:SupabaseClient,ownerId:string,jornadaDate:string,records:Report[],deleted:Partial<Report>[],journeyComment:string,actor:Profile):Promise<Report[]>{
 const payload=records.map(record=>{
  const item=prepareActivity(record),fieldProblem=tareoActivityProblem(item,item.status!=='borrador');if(fieldProblem)throw new Error(fieldProblem);const problem=validateOperationalRecord(item,actor);if(problem)throw new Error(problem);
  return {id:record.id||null,client_request_id:record.client_request_id,expected_revision:record.id?record.record_revision:null,
   work_date:item.work_date,jornada_date:item.jornada_date,status:item.status,execution_start:item.execution_start,execution_end:item.execution_end,
   unit_name:item.unit_name,service_name:item.service_name,sst:item.sst,task_detail:item.task_detail?.trim(),parameter:item.parameter,comments:item.comments};
 });
 const deletePayload=deleted.map(row=>{
  if(!row.id||row.record_revision===undefined)throw new Error('No se puede confirmar la versión de una actividad que se va a quitar.');
  return {id:row.id,expected_revision:row.record_revision};
 });
 if(!payload.length&&!deletePayload.length&&journeyComment===undefined)throw new Error('No hay cambios pendientes para guardar.');
 const {data,error}=await client.rpc('save_tareo_journey',{p_owner_id:ownerId,p_jornada_date:jornadaDate,p_records:payload,p_delete_ids:deletePayload,p_journey_comment:journeyComment||null,p_client_build:TAREO_CLIENT_BUILD});
 if(error)throwRpcError(error);
 if(!Array.isArray(data)||data.length<1||data.some(row=>!row.id||row.execution_version!==1||row.owner_id!==ownerId||(row.jornada_date||row.work_date)!==jornadaDate))
  throw new Error('No se pudo confirmar el guardado de la jornada completa. Actualiza la consulta antes de reintentar.');
 return data as Report[];
}
export async function reviewJourney(client:SupabaseClient,ownerId:string,jornadaDate:string,records:Report[],status:'aprobado'|'observado',comment:string):Promise<Report[]>{
 if(!records.length)throw new Error('La jornada no contiene actividades para revisar.');
 if(status==='observado'&&!comment.trim())throw new Error('Escribe el motivo de observación antes de continuar.');
 const expected=records.map(row=>{
  if(!row.id||row.record_revision===undefined)throw new Error('No se pudo comprobar la versión de todas las actividades.');
  return {id:row.id,record_revision:row.record_revision};
 });
 const {data,error}=await client.rpc('review_tareo_journey',{p_owner_id:ownerId,p_jornada_date:jornadaDate,p_status:status,p_comment:status==='observado'?comment.trim():null,p_expected_revisions:expected,p_client_build:TAREO_CLIENT_BUILD});
 if(error)throwRpcError(error);
 if(!Array.isArray(data)||data.length!==records.length||data.some(row=>row.status!==status||row.owner_id!==ownerId||(row.jornada_date||row.work_date)!==jornadaDate))
  throw new Error('No se confirmó la revisión de todas las actividades de la jornada.');
 return data as Report[];
}

