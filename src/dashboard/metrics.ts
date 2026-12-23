import { meaningfulSalidaDisplacements } from '../salidaJourney'
import { calculate, dates, quarter, type Data } from '../goals360'
import { returnMetrics } from '../operationalRecords'
import type { Report } from '../types'
import type { Month53 } from './evolution.mjs'

export const sum=(a:number[])=>a.reduce((s,x)=>s+x,0)
export const avg=(a:number[])=>a.length?sum(a)/a.length:null
export const pct=(x:number|null)=>x===null?'—':x.toLocaleString('es-PE',{maximumFractionDigits:1})+' %'
export const pad=(x:number)=>String(x).padStart(2,'0')
export function dur(x:number|null){
 if(x===null)return '—'
 const n=Math.round(x)
 return n<60?n+' min':Math.floor(n/60)+' h '+pad(n%60)
}
export const dateOf=(r:Report)=>r.kind==='tareo'?r.jornada_date||r.work_date:r.work_date
export function monthsTo(end:string,first:string){
 const d=new Date(end+'-01')
 return Array.from({length:12},(_,i)=>new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()-11+i,1)).toISOString().slice(0,7)).filter(m=>m>=first||m===end)
}
export const qKey=(m:string)=>quarter(m)[0]
export const cutoff=(m:string,today:string)=>m===today.slice(0,7)?today:dates(m).at(-1)!
export function score(data:Data,m:string,today:string,full:boolean){
 return calculate(data,m+'-01',cutoff(m,today)).map(({p,metrics})=>{
  const scores=metrics.map(({sent,due,goal})=>({real:sent,goal:full?goal:due}))
  const valid=scores.filter(x=>x.goal>0)
  const band=!valid.length?0:valid.every(x=>x.real>=x.goal)?1:valid.some(x=>x.real)?2:3
  return {p,scores,band}
 })
}
export type Team=ReturnType<typeof score>
export function total(team:Team,j:number){
 const values=team.map(t=>t.scores[j]).filter(s=>s.goal>0)
 const real=sum(values.map(s=>s.real)),goal=sum(values.map(s=>s.goal))
 return {real,goal,n:values.length,rate:goal?Math.min(120,100*real/goal):null,
  gap:sum(values.map(s=>Math.max(0,s.goal-s.real))),
  ok:values.filter(s=>s.real>=s.goal).length,zero:values.filter(s=>!s.real).length}
}
export function historyPoint(month:string,data:Data,team:Team,today:string):Month53{
 const closed=data.closed?.includes(month+'-01')
 const recorded=data.days.flat().some(d=>d[2].startsWith(month)&&d[2]<=today)
 const state=!recorded&&!closed?'missing':closed?'closed':month===today.slice(0,7)?'open':'partial'
 return {month,state,values:[0,1,2].map(j=>state==='missing'?null:total(team,j))}
}
export const activities=['Campo','Traslados','Oficina','Reuniones y otras','Gestión QHSE','Almuerzo']
export const legs=['Traslado a obra','Permanencia en obra','Retorno a base']
export function journeys(records:Report[]){
 const grouped=new Map<string,{owner:string,date:string,minutes:number[],valid:boolean}>()
 for(const r of records){
  if(r.kind!=='tareo')continue
  const date=dateOf(r),key=r.owner_id+date, i=['A','B','C','D','E','F'].indexOf(r.parameter||'')
  const row=grouped.get(key)??{owner:r.owner_id,date,minutes:Array(6).fill(0),valid:true}
  if(i<0||!r.duration_minutes||r.duration_minutes<0)row.valid=false
  else row.minutes[i]+=r.duration_minutes
  grouped.set(key,row)
 }
 const rows=Array.from(grouped.values()).map(r=>({...r,all:sum(r.minutes)})).filter(r=>r.valid&&r.all<=1440)
 return {rows,excluded:grouped.size-rows.length}
}
function clock(value?:string,next=false){
 if(!value||!/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(value))return null
 return Number(value.slice(0,2))*60+Number(value.slice(3,5))+(next?1440:0)
}
export const hour=(t:number)=>pad(Math.floor(t/60)%24)+':'+pad(t%60)+(t>=1440?' +1':'')
export function trips(records:Report[]){
 const items=records.filter(r=>r.kind==='salida').flatMap(r=>meaningfulSalidaDisplacements(r).filter(x=>!x.status||x.status==='REALIZADA').map(x=>{
  const start=clock(x.start_time,x.start_next_day),plan=clock(x.scheduled_time)
  return {owner:r.owner_id,date:r.work_date,name:x.foreman||r.foreman||'Sin capataz',start,plan,
   delay:start!==null&&plan!==null?Math.max(0,start-plan):null,...returnMetrics(x)}
 }))
 const rows=items.flatMap(x=>x.start!==null&&x.away&&x.back&&x.stay?[{...x,start:x.start,all:x.away,minutes:[x.away-x.back-x.stay,x.stay,x.back]}]:[])
 return {items,rows}
}
export function category(raw:string){
 const text=(raw||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()
 if(!text||/^(0|no|na|n a|s n|s i|ok|ningun[ao]?s?|todo conforme|conforme|sin novedad(es)?|sin observaciones|sin inconvenientes|sin incidentes|sin incidencias?|no aplica|no (hubo|hay|se (presentaron|presento|registraron|registro)) (ninguna )?(incidencias?|incidentes?))$/.test(text))return ''
 if(/demora|espera|retras|tardanza/.test(text))return 'Demoras y esperas'
 if(/seguridad|peligro|riesgo|epp|accident/.test(text))return 'Seguridad'
 if(/falla|averia|defect|mal estado/.test(text))return 'Fallas y equipos'
 if(/permiso|acceso|cliente|coordin/.test(text))return 'Coordinación'
 return 'Otras anotaciones'
}
export function visits(records:Report[]){
 return records.filter(r=>r.kind==='acompanamiento').map(r=>{
  const parts=(r.accompaniment_data?.details||[]).map(x=>{
   const a=clock(x.start_time,x.start_next_day),b=clock(x.end_time,x.end_next_day)
   return {type:x.type?.toUpperCase()||'OTROS',note:x.incident,group:category(x.incident),
    time:a!==null&&b!==null&&b>a&&b-a<1440?b-a:null}
  })
  const time=parts.length?parts.every(x=>x.time)?sum(parts.map(x=>x.time!)):null:r.duration_minutes
  return {owner:r.owner_id,date:r.work_date,parts,all:time&&time>0&&time<1440?time:null}
 })
}
export function csv(rows:(string|number)[][]){
 return '\uFEFF'+rows.map(row=>row.map(x=>'"'+String(x).replace(/^([\s]*[=+@-])/,"'$1").replaceAll('"','""')+'"').join(';')).join('\r\n')
}
