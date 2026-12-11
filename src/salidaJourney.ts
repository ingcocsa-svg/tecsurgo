import type {Displacement,Report} from './types';
import {salidaDisplacements} from './utils';

const meaningful=(item:Displacement)=>{
 const fields=[item.scheduled_time,item.start_time,item.end_time,item.incidents,item.comments,item.contractor,item.foreman,item.activity,item.sst,item.status_reason,item.delay_reason,item.reschedule_at];
 return fields.some(value=>String(value??'').trim().length>0);
};
const minute=(value:string|null|undefined)=>{const match=String(value||'').match(/^(\d{2}):(\d{2})/);return match?Number(match[1])*60+Number(match[2]):null};
const created=(row:Report)=>Date.parse(row.created_at)||0;
const updated=(row:Report)=>Date.parse(row.updated_at)||0;
function groupStatus(rows:Report[]):{status:Report['status'];mixed:boolean}{
 const states=new Set(rows.map(row=>row.status));
 if(states.size===1)return {status:rows[0]?.status||'borrador',mixed:false};
 if(states.has('enviado'))return {status:'enviado',mixed:true};
 if(states.has('aprobado'))return {status:'aprobado',mixed:true};
 if(states.has('observado'))return {status:'observado',mixed:true};
 return {status:'borrador',mixed:true};
}
export function meaningfulSalidaDisplacements(record:Partial<Report>){
 return salidaDisplacements(record).filter(meaningful);
}

/** Consolidates all Salidas for the same supervisor, department and work date into one jornada row. */
export function groupSalidaJourneys(records:Report[]):Report[]{
 const groups=new Map<string,Report[]>();
 for(const record of records){
  if(record.kind!=='salida')continue;
  const key=[record.owner_id,record.department_id||'',record.work_date].join('|');
  groups.set(key,[...(groups.get(key)||[]),record]);
 }
 return [...groups.values()].flatMap(group=>{
  const active=group.map(record=>({record,items:meaningfulSalidaDisplacements(record)})).filter(entry=>entry.items.length);
  if(!active.length)return [];
  const ordered=[...active].sort((a,b)=>created(a.record)-created(b.record)||a.record.id.localeCompare(b.record.id));
  const sourceRows=ordered.map(entry=>entry.record);
  const first=sourceRows[0];
  const items=ordered.flatMap(({record,items})=>items.map(item=>({...item,source_record_id:record.id})));
  const states=groupStatus(sourceRows);
  const unique=(values:Array<string|null|undefined>)=>[...new Set(values.map(value=>String(value||'').trim()).filter(Boolean))];
  const ssts=unique(items.map(item=>item.sst));
  const starts=items.map(item=>({time:item.start_time,minute:(minute(item.start_time)??Infinity)+(item.start_next_day?1440:0)})).filter(item=>item.time).sort((a,b)=>a.minute-b.minute);
  const ends=items.map(item=>({time:item.end_time,minute:(minute(item.end_time)??-Infinity)+(item.arrival_next_day?1440:0)})).filter(item=>item.time).sort((a,b)=>a.minute-b.minute);
  const latestCreated=Math.max(...sourceRows.map(created));
  const latestUpdated=Math.max(...sourceRows.map(updated));
  const journeyComment=[...new Set(sourceRows.flatMap(row=>[row.journey_comment,row.comments]).map(value=>String(value||'').trim()).filter(Boolean))].join('\\n')||null;
  const count=items.length;
  const activityNames=unique(items.map(item=>item.activity));
  const activitySummary=activityNames.length>2?activityNames.slice(0,2).join(' · ')+' +'+(activityNames.length-2)+' más':activityNames.join(' · ');
  return [{
   ...first,
   id:first.id,
   work_date:first.work_date,
   status:states.status,
   journey_status_mixed:states.mixed,
   journey_activity_count:count,
   task_detail:activitySummary||String(count)+' desplazamiento'+(count===1?'':'s')+' en la jornada',
   displacements:items,
   salida_record_ids:sourceRows.map(row=>row.id),
   sst:ssts.join(', '),
   contractor:unique(items.map(item=>item.contractor))[0]||first.contractor||'',
   foreman:unique(items.map(item=>item.foreman))[0]||first.foreman||'',
   start_time:starts[0]?.time||null,
   end_time:ends.at(-1)?.time||null,
   journey_comment:journeyComment,
   comments:journeyComment,
   review_comment:sourceRows.find(row=>row.review_comment?.trim())?.review_comment||null,
   created_at:new Date(latestCreated).toISOString(),
   updated_at:new Date(latestUpdated).toISOString(),
   jornada_date:first.work_date
  } as Report];
 }).sort((a,b)=>created(b)-created(a));
}
