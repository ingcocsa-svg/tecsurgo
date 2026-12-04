import type {SupabaseClient} from '@supabase/supabase-js';
import type {Profile,Report} from './types';
import {validateOperationalRecord} from './operationalRecords';
import {prepareActivity} from './tareoExecution';

export const TAREO_CLIENT_BUILD=20261204170000;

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
 const payload=records.map(record=>{
  const prepared=prepareActivity(record);
  const error=validateOperationalRecord(prepared,actor);if(error)throw new Error(error);
  return {id:record.id||null,client_request_id:record.client_request_id,expected_revision:record.id?record.record_revision:null,
   work_date:prepared.work_date,jornada_date:prepared.jornada_date,status:prepared.status,execution_start:prepared.execution_start,execution_end:prepared.execution_end,
   unit_name:prepared.unit_name,service_name:prepared.service_name,sst:prepared.sst,task_detail:prepared.task_detail?.trim(),parameter:prepared.parameter,comments:prepared.comments};
 });
 const {data,error}=await client.rpc('save_tareo_activities',{p_records:payload,p_client_build:TAREO_CLIENT_BUILD});
 if(error)throwRpcError(error);
 if(!Array.isArray(data)||data.length!==records.length||data.some(r=>!r.id||r.execution_version!==1))throw new Error('No se pudo confirmar el guardado. Actualiza la consulta antes de reintentar.');
 return data as Report[];
}
export async function reviewActivity(client:SupabaseClient,record:Report,status:'aprobado'|'observado'){
 const {data,error}=await client.rpc('review_tareo_activity',{p_id:record.id,p_status:status,p_expected_revision:record.record_revision,p_client_build:TAREO_CLIENT_BUILD});
 if(error)throwRpcError(error);
 if(!data?.id)throw new Error('No se pudo confirmar la revisión. Actualiza la consulta.');
 return data as Report;
}
