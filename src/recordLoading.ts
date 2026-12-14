import type {SupabaseClient} from '@supabase/supabase-js';
import type {Report} from './types';
import {abortableRequest} from './accessPolling';

export const RECORD_PAGE_SIZE=500;
export const RECORD_REFRESH_INTERVAL=120000;
type Cursor={created_at:string;id:string};

// Descending immutable creation key: new recent inserts do not shift the next page.
export async function collectRecordPages<T extends Cursor>(fetchPage:(cursor:Cursor|null)=>Promise<T[]>,current:()=>boolean=()=>true):Promise<T[]>{
 const result:T[]=[];const seen=new Set<string>();let cursor:Cursor|null=null;
 for(;;){
  if(!current())throw new Error('La consulta de registros fue cancelada.');
  const page=await fetchPage(cursor);
  if(!current())throw new Error('La consulta de registros fue cancelada.');
  if(!page.length)return result;
  for(const row of page){
   if(seen.has(row.id))throw new Error('La consulta devolvió registros repetidos. Actualiza los datos.');
   seen.add(row.id);result.push(row);
  }
  const last=page[page.length-1];cursor={created_at:last.created_at,id:last.id};
 }
}

export async function readWorkRecords(client:SupabaseClient,current:()=>boolean):Promise<Report[]>{
 return collectRecordPages<Report>(async cursor=>{
  const result=await abortableRequest(signal=>{
   let q=client.from('work_records').select('*').order('created_at',{ascending:false}).order('id',{ascending:false}).limit(RECORD_PAGE_SIZE);
   if(cursor)q=q.or('created_at.lt.'+cursor.created_at+',and(created_at.eq.'+cursor.created_at+',id.lt.'+cursor.id+')');
   return q.abortSignal(signal);
  });
  if(result.error)throw result.error;
  if(!result.data)throw new Error('No se pudo confirmar la página de registros.');
  return result.data as Report[];
 },current);
}

export function recordsNeedRefresh(records:Pick<Report,'id'|'updated_at'>[],count:number|null,latest:Pick<Report,'id'|'updated_at'>|undefined){
 return count===null||count!==records.length||Boolean(latest&&!records.some(row=>row.id===latest.id&&row.updated_at===latest.updated_at))||(!latest&&records.length>0);
}

// One small query per refresh interval; full reads only when data changed.
export async function workRecordsChanged(client:SupabaseClient,records:Report[]){
 const result=await abortableRequest(signal=>client.from('work_records').select('id,updated_at',{count:'exact'}).order('updated_at',{ascending:false}).order('id',{ascending:false}).limit(1).abortSignal(signal));
 if(result.error)throw result.error;
 return recordsNeedRefresh(records,result.count,result.data?.[0]);
}
