import {calculate, dates, working, type Data} from './goals360';
import type {Kind, Profile, Report, Status} from './types';

export type ModuleFilter = Kind | 'both';
export const moduleNames = {tareo:'Tareo', salida:'Salidas', acompanamiento:'Acompañamiento'};
export const states = {
  missing:'Sin registro', borrador:'Borrador', observado:'Observado', mixed:'Estados mixtos',
  enviado:'Por revisar', aprobado:'Aprobado', optional:'Sin exigencia diaria',
  exempt:'Sin meta', absent:'Ausencia', off:'No laborable', unknown:'Sin validar', before:'Antes del alta'
};
export type State = keyof typeof states;
export type Item = {kind:Kind; state:State; progress?:string};
export const needsReview = (i:Item) => ['borrador','observado','mixed'].includes(i.state);
export const isMissing = (i:Item) => i.state === 'missing';
export const hasRecord = (i:Item) => needsReview(i) || i.state==='enviado' || i.state==='aprobado';
const lima = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Lima'});
function effectiveStart(p:Profile) {
  const value=p.approved_at || p.created_at;
  if(!value || !Number.isFinite(Date.parse(value))) return '';
  return value.length===10 ? value : lima.format(new Date(value));
}

// Count a person once per day. Monthly reductions do not specify which dates are due.
export function calendarDays(month:string,today:string,people:Profile[],records:Report[],goals:Data|undefined,filter:ModuleFilter){
  const kinds:Kind[]=filter==='both'?['tareo','salida']:[filter];
  const ids=new Set(people.map(p=>p.id));
  const index=new Map<string,Status|'mixed'>();
  for(const r of records){
    const day=r.kind==='tareo'?r.jornada_date||r.work_date:r.work_date;
    if(!ids.has(r.owner_id)||!day.startsWith(month)||!kinds.includes(r.kind)) continue;
    const key=[r.owner_id,day,r.kind].join('|');
    const existing=index.get(key);
    index.set(key,r.journey_status_mixed||(existing && existing!==r.status)?'mixed':r.status);
  }
  const entries=goals?.entries||[];
  const absences=new Set(entries.filter(e=>e.k==='absence').map(e=>e.subject+'|'+e.d));
  const days=dates(month);
  const work=new Set(days.filter(d=>working(d,entries)));
  const metrics=new Map((goals?calculate({...goals,people:goals.people.filter(p=>ids.has(p.id))},month+'-01',today):[])
    .map(row=>[row.p.id,row]));
  const roster=people.map(person=>({person,start:effectiveStart(person),row:metrics.get(person.id)}));
  return days.map(day=>{
    const laborable=work.has(day);
    const rows=day>today?[]:roster.map(({person,start,row})=>{
      const items=kinds.map((kind):Item=>{
        const record=index.get([person.id,day,kind].join('|'));
        const metric=row?.metrics[kind==='tareo'?0:kind==='salida'?1:2];
        const flexible=kind==='acompanamiento'||(metric && row && metric.goal<work.size-row.absences);
        const progress=metric && flexible && metric.goal>0
          ? metric.sent+' de '+metric.goal+(kind==='acompanamiento'?' en el trimestre':' en el mes') : undefined;
        const state=record || (!metric?'unknown':day<start?'before':!laborable?'off':
          absences.has(person.id+'|'+day)?'absent':!metric.goal?'exempt':flexible?'optional':'missing');
        return {kind,state,progress};
      });
      const missing=items.some(isMissing),review=items.some(needsReview),registered=items.some(hasRecord);
      const complete=registered&&!missing&&!review&&!items.some(i=>i.state==='unknown');
      return {person,items,missing,review,registered,complete};
    });
    return {day,laborable,rows,missing:rows.filter(r=>r.missing).length,
      review:rows.filter(r=>r.review).length,registered:rows.filter(r=>r.registered).length,
      complete:rows.filter(r=>r.complete).length};
  });
}
