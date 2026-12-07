import type {Displacement,Report,Kind} from './types';
export function day(){const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')}
export function minutes(t:string|null){if(!t)return null;const m=t.match(/^(\d\d):(\d\d)/);return m?Number(m[1])*60+Number(m[2]):null}
export function duration(a:string|null,b:string|null){const x=minutes(a),y=minutes(b);return x===null||y===null?null:(y-x+1440)%1440}
export function hhmm(t:string|null|undefined){return t?.slice(0,5)||'—'}
export function formatDuration(n:number|null){return n===null?'—':`${Math.floor(n/60)} h ${String(n%60).padStart(2,'0')} min`}
export function nextTareoStart(records:Report[],owner:string,date:string,exclude?:string){const list=records.filter(r=>r.kind==='tareo'&&r.owner_id===owner&&r.work_date===date&&r.id!==exclude&&r.end_time);return list.length?hhmm([...list].sort((a,b)=>a.created_at.localeCompare(b.created_at)).at(-1)!.end_time):''}
function recordIntervals(record:Partial<Report>):Array<[number,number]>{
 if(record.kind==='acompanamiento'&&Array.isArray(record.accompaniment_data?.details)&&record.accompaniment_data.details.length){
  return record.accompaniment_data.details.map(item=>{
   const start=minutes(item.start_time||null),end=minutes(item.end_time||null);
   if(start===null||end===null)return null;
   const absoluteStart=start+(item.start_next_day?1440:0);
   let absoluteEnd=end+(item.end_next_day?1440:0);
   if(!item.end_next_day&&!item.start_next_day&&absoluteEnd<absoluteStart)absoluteEnd+=1440;
   return absoluteEnd>absoluteStart?[absoluteStart,absoluteEnd] as [number,number]:null;
  }).filter((item):item is [number,number]=>Boolean(item));
 }
 if(!record.start_time||!record.end_time)return [];
 const start=minutes(record.start_time),end=minutes(record.end_time);
 if(start===null||end===null||start===end)return [];
 if(end>start)return [[start,end]];
 return [[start,1440],[0,end]];
}
export function conflict(records:Report[],draft:Partial<Report>):string|null{
 if(!['tareo','acompanamiento'].includes(draft.kind||'')||!draft.work_date)return null;
 const bands=recordIntervals(draft);if(!bands.length)return null;
 const existing=records.filter(r=>r.kind===draft.kind&&r.owner_id===draft.owner_id&&r.work_date===draft.work_date&&r.id!==draft.id);
 for(const r of existing){
  for(const [a,b] of recordIntervals(r))for(const [c,d] of bands){
   if(Math.max(a,c)<Math.min(b,d))return `Cruce con ${r.task_detail||'otro registro'} (${hhmm(r.start_time)}–${hhmm(r.end_time)}).`;
  }
 }
 return null;
}
export const emptyCrew=()=>({capataz:1,operario:0,conductor:0,empalmador:0,conductor_grua:0,tecnico:0,ayudante:0,otro:0});
export const emptyDisplacement=():Displacement=>({scheduled_time:'',start_time:'',end_time:'',incidents:'',contractor:'',foreman:'',activity:'',activity_catalog_id:null,activity_department_id:null,sst:'',status:'REALIZADA',status_reason:'',delay_reason:'',reschedule_at:'',start_next_day:false,arrival_next_day:false,comments:''});
export function salidaDisplacements(record:Partial<Report>):Displacement[]{
 const stored=Array.isArray(record.displacements)?record.displacements:[];
 const legacyShared=stored.length>0&&stored.every(item=>!item.contractor&&!item.foreman&&!item.activity&&!item.sst);
 const v9Comments=stored.some(item=>Object.prototype.hasOwnProperty.call(item,'comments'));
 const normalize=(item:Partial<Displacement>,inheritTopLevel=false,index=0):Displacement=>{
  const legacyNextDay=Boolean(item.start_time&&item.end_time&&item.end_time.slice(0,5)<item.start_time.slice(0,5));
  const legacyComment=!v9Comments&&index===0?record.comments||'':'';
  return {...emptyDisplacement(),...item,
   scheduled_time:item.scheduled_time||'',start_time:item.start_time||'',end_time:item.end_time||'',
   incidents:item.incidents??item.comments??legacyComment,comments:item.comments??item.incidents??legacyComment,
   contractor:item.contractor||(inheritTopLevel?record.contractor||'':''),
   foreman:item.foreman||(inheritTopLevel?record.foreman||'':''),
   activity:item.activity||(inheritTopLevel?record.task_detail||'':''),
   sst:item.sst||(inheritTopLevel?record.sst||'':''),
   status:item.status||'REALIZADA',
   start_next_day:Boolean(item.start_next_day),
   arrival_next_day:item.arrival_next_day===undefined?legacyNextDay:Boolean(item.arrival_next_day)
  };
 };
 if(stored.length)return stored.map((item,index)=>normalize(item,legacyShared,index));
 if(record.start_time||record.end_time||record.comments||record.contractor||record.sst||record.task_detail)return [normalize({scheduled_time:'',start_time:record.start_time||'',end_time:record.end_time||'',incidents:record.comments||'',comments:record.comments||'',status:'REALIZADA'},true,0)];
 return [emptyDisplacement()];
}
export function blank(kind:Kind,date:string,owner:string,dept:string|null):Partial<Report>{return {kind,owner_id:owner,department_id:dept,work_date:date,status:'borrador',shift:'',unit_name:'',service_name:'',sst:'',contractor:'',foreman:'',task_detail:'',parameter:'A',start_time:'',end_time:'',comments:'',crew:emptyCrew(),...(kind==='salida'?{displacements:[emptyDisplacement()],journey_comment:''}:{}),...(kind==='acompanamiento'?{accompaniment_data:{base:'',work:'',activity:'',activity_catalog_id:null,activity_department_id:null,ssts:[],details:[{type:'TRABAJO OPERATIVO',start_time:'',end_time:'',start_next_day:false,end_next_day:false,description:'',incident:''}],incidents:[]}}:{})}}
