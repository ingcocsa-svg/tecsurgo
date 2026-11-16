// Local design calculations. Not connected to write authorization or production UI.
// Calendar data must be reviewed for the applicable jurisdiction and person.
export type CalendarDay={date:string;working:boolean;validated:boolean;source:string};
const dateValue=(s:string)=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(s))throw new Error('Fecha inválida.');const d=new Date(s+'T00:00:00Z');if(!Number.isFinite(+d)||d.toISOString().slice(0,10)!==s)throw new Error('Fecha inválida.');return d};
const nextDate=(s:string)=>{const d=dateValue(s);d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10)};
const calendarMap=(days:CalendarDay[])=>{const map=new Map<string,CalendarDay>();for(const d of days){dateValue(d.date);if(map.has(d.date))throw new Error('Calendario duplicado.');map.set(d.date,d)}return map};
const requiredDay=(map:Map<string,CalendarDay>,date:string)=>{const day=map.get(date);if(!day?.validated||!day.source.trim())throw new Error('Calendario incompleto o sin validar.');return day};
export function closingDeadline(month:string,days:CalendarDay[],workingDays=3):string{
 if(!Number.isInteger(workingDays)||workingDays<1||workingDays>31)throw new Error('Indica entre 1 y 31 días hábiles.');
 const start=dateValue(month+'-01');start.setUTCMonth(start.getUTCMonth()+1);let date=start.toISOString().slice(0,10),working=0;const map=calendarMap(days);
 for(let i=0;i<93;i++,date=nextDate(date)){if(requiredDay(map,date).working&&++working===workingDays)return date+'T23:59:59.999-05:00'}
 throw new Error('No se encontraron suficientes días hábiles validados.');
}
export function monthlyTarget(from:string,through:string,days:CalendarDay[],approvedExcludedDates:string[]):number{
 dateValue(from);dateValue(through);if(from>through)throw new Error('Periodo invertido.');const map=calendarMap(days),excluded=new Set(approvedExcludedDates);let target=0;
 for(let date=from;date<=through;date=nextDate(date)){if(requiredDay(map,date).working&&!excluded.has(date))target++}
 return target;
}
export function compliance(done:number,target:number){
 if(!Number.isSafeInteger(done)||!Number.isSafeInteger(target)||done<0||target<0)throw new Error('Cantidades inválidas.');
 if(target===0)return {percentage:null,display:'Sin meta aplicable',meetsThreshold:null,extra:done};
 const percentage=done/target*100;
 return {percentage,display:percentage.toLocaleString('es-PE',{minimumFractionDigits:2,maximumFractionDigits:2})+'%',meetsThreshold:done*100>target*95,extra:Math.max(0,done-target)};
}
export type WorkSegment={supervisorId:string;jornadaId:string;start:string;end:string};
export type ApprovedGap={supervisorId:string;jornadaId:string;start:string;end:string;reviewerId:string;reason:string;approved:boolean};
// Explicit timestamps preserve 04:00 starts and cross-midnight work without fixed shifts.
const instant=(s:string)=>{if(!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?-05:00$/.test(s)||!Number.isFinite(Date.parse(s)))throw new Error('Usa fecha y hora de Perú con -05:00.');dateValue(s.slice(0,10));return Date.parse(s)};
export function checkContinuity(segments:WorkSegment[],gaps:ApprovedGap[]=[]){
 const groups=new Map<string,WorkSegment[]>(),problems:{type:'overlap'|'unjustified_gap';supervisorId:string;jornadaId:string;start:string;end:string}[]=[];
 for(const segment of segments){if(!segment.supervisorId||!segment.jornadaId||instant(segment.end)<=instant(segment.start))throw new Error('Segmento inválido.');const key=JSON.stringify([segment.supervisorId,segment.jornadaId]);groups.set(key,[...(groups.get(key)||[]),segment])}
 for(const group of groups.values()){
  const sorted=group.sort((a,b)=>instant(a.start)-instant(b.start));let previous=sorted[0];
  for(const current of sorted.slice(1)){
   if(instant(current.start)<instant(previous.end))problems.push({type:'overlap',supervisorId:current.supervisorId,jornadaId:current.jornadaId,start:current.start,end:previous.end});
   else if(instant(current.start)>instant(previous.end)&&!gaps.some(g=>g.approved&&g.reviewerId!==g.supervisorId&&g.reviewerId&&g.reason.trim().length>=10&&g.supervisorId===current.supervisorId&&g.jornadaId===current.jornadaId&&instant(g.start)===instant(previous.end)&&instant(g.end)===instant(current.start)))problems.push({type:'unjustified_gap',supervisorId:current.supervisorId,jornadaId:current.jornadaId,start:previous.end,end:current.start});
   if(instant(current.end)>instant(previous.end))previous=current;
  }
 }
 // A different jornada ID cannot hide overlapping work for the same supervisor.
 const sorted=[...segments].sort((a,b)=>instant(a.start)-instant(b.start));
 for(let i=0;i<sorted.length;i++)for(let j=i+1;j<sorted.length&&instant(sorted[j].start)<instant(sorted[i].end);j++){
  const a=sorted[i],b=sorted[j];
  if(a.supervisorId===b.supervisorId&&a.jornadaId!==b.jornadaId)problems.push({type:'overlap',supervisorId:b.supervisorId,jornadaId:b.jornadaId,start:b.start,end:instant(a.end)<instant(b.end)?a.end:b.end});
 }
 return problems;
}
export const requiresNoAssignmentReason=(assignedCrews:number,sst:string)=>{if(!Number.isSafeInteger(assignedCrews)||assignedCrews<0)throw new Error('Cantidad de cuadrillas inválida.');return assignedCrews===0&&!sst.trim()};
