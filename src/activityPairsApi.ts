import {supabase} from './supabase';

export type ActivityPair={id:string;department_id:string;source_key:string;control_name:string;operation_name:string;source_hash:string;active:boolean;created_at:string};
export type ActivityPairInput={source_key:string;department_id:string;control_name:string;operation_name:string};
export type ActivityImportResult={batch_id:string;received:number;created:number;existing:number};
const client=()=>{if(!supabase)throw new Error('Supabase no está configurado.');return supabase};
const unavailable=(code?:string)=>['PGRST202','PGRST205','42883','42P01'].includes(code||'');
function withTimeout<T>(work:PromiseLike<T>,milliseconds=15000):Promise<T>{return new Promise((resolve,reject)=>{const timer=window.setTimeout(()=>reject(new Error('La consulta tardó demasiado. Comprueba la conexión y vuelve a intentarlo.')),milliseconds);Promise.resolve(work).then(value=>{window.clearTimeout(timer);resolve(value)},error=>{window.clearTimeout(timer);reject(error)})})}

export async function activityPairsAvailable(){
 const {error}=await withTimeout(client().from('activity_pairs').select('id',{head:true,count:'exact'}).limit(0));
 if(error&&unavailable(error.code))return false;
 if(error)throw new Error(error.message);
 return true;
}
export async function listActivityPairs(){
 const rows:ActivityPair[]=[];
 for(let from=0;;from+=500){
  const {data,error}=await withTimeout(client().from('activity_pairs').select('*').order('control_name').range(from,from+499));
  if(error)throw new Error(error.message);
  rows.push(...(data||[]) as ActivityPair[]);
  if(!data||data.length<500)return rows;
 }
}
export async function importActivityPairs(sourceHash:string,rows:ActivityPairInput[]):Promise<ActivityImportResult>{
 const {data,error}=await withTimeout(client().rpc('admin_import_activity_pairs',{p_source_hash:sourceHash,p_rows:rows}),60000);
 if(error)throw new Error(unavailable(error.code)?'La migración del catálogo de pares aún no está activada.':error.message);
 if(!data||typeof data!=='object'||data.received!==rows.length)throw new Error('Supabase no confirmó el lote completo.');
 return data as ActivityImportResult;
}
