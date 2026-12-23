import {useState} from 'react'
import {dates,labels} from '../goals360'
import type {Report} from '../types'
import {journeys,visits,trips,sum,avg,pct,activities,legs,dur,hour} from './metrics'
import {Bars,colors,Options,Table,download,type Sheet,type Open} from './ui'
type Props={records:Report[],month:string,months:string[],today:string,who:(s:string)=>string,open:Open,tab:number}
type Row={date:string,all:number|null,minutes:number[]}
function Trend({rows,month,months,today,series,title}:{rows:Row[],month:string,months:string[],today:string,series:string[],title:string}){
 const [daily,setDaily]=useState(0),[active,setActive]=useState(series.length===7?[0,1,3]:series.map((_,i)=>i)),[hover,setHover]=useState('')
 const keys=daily?dates(month).filter(d=>d<=today):months
 const points=keys.map(k=>{
  const list=rows.filter(r=>r.date.startsWith(k)&&r.all!==null)
  return {k,n:list.length,ys:series.map((_,j)=>avg(list.map(r=>j?r.minutes[j-1]:r.all!).filter(Number.isFinite)))}
 })
 const peak=Math.max(60,...points.flatMap(p=>active.map(j=>p.ys[j]||0)))
 const scale=Math.ceil(peak/60)*60
 const x=(i:number)=>45+(i+.5)*390/keys.length,y=(v:number)=>188-170*v/scale
 const focus=points.find(p=>p.k===hover)||points.filter(p=>p.n).at(-1)
 const ink=['#153659',...colors]
 return <section><div className="d-row"><h2>{title}</h2><Options items={['Mensual','Diaria']} value={daily} set={v=>{setDaily(v);setHover('')}}/></div>
 <div className="d-legend">{series.map((s,j)=><button key={s} aria-pressed={active.includes(j)} onClick={()=>setActive(active.includes(j)?active.length===1?active:active.filter(a=>a!==j):[...active,j])}><i style={{background:ink[j]}}/>{s}</button>)}</div>
 <svg className="d-chart" viewBox="0 0 445 218" aria-label={title}>
 {[0,1,2,3,4].map(k=><g key={k}><path stroke="#e2e9f1" d={'M40 '+y(k*scale/4)+'H440'}/><text x={36} y={y(k*scale/4)+4} textAnchor="end">{+(scale*k/240).toFixed(2)} h</text></g>)}
 {active.map(j=><g key={j}>{points.map(({ys,k},i)=>{
  const v=ys[j],before=points[i-1]?.ys[j],cx=(x(i)+x(i-1))/2
  return v===null?null:<g key={k}>{before!=null&&<path stroke={ink[j]} fill="none" strokeWidth="2" d={['M',x(i-1),y(before),'C',cx,y(before),cx,y(v),x(i),y(v)].join(' ')}/>}<circle fill={ink[j]} stroke="white" cx={x(i)} cy={y(v)} r={hover===k?5:3.7}/></g>
 })}</g>)}
 {points.map(({k},i)=><g key={k}>{(!(i%Math.ceil(keys.length/9))||keys.length<10)&&<text x={x(i)} y={207} textAnchor="middle">{daily?k.slice(-2):keys.length>6?k.slice(-2):k.slice(5)+'/'+k.slice(2,4)}</text>}
 <rect x={x(i)-195/keys.length} width={390/keys.length} height={190} fill="transparent" tabIndex={0} aria-label={k} onFocus={()=>setHover(k)} onPointerEnter={()=>setHover(k)} onClick={()=>setHover(k)}/></g>)}
 </svg>
 <div className="d-info">{focus?<><b>{focus.k} · {focus.n} registros válidos</b><br/>{active.map(j=>series[j]+' '+dur(focus.ys[j])).join(' · ')}</>:'Sin tiempos disponibles'}</div>
 <small>Promedios por registro. Los espacios sin puntos indican que faltan datos.</small>
 </section>
}
function Stats({values,click}:{values:string[][],click:(j:number)=>void}){
 return <div className="d-grid d-four">{values.map(([label,val,note],j)=><button className="d-stat" key={label} onClick={()=>click(j)}><strong>{label} ↗</strong><b>{val}</b><small>{note}</small></button>)}</div>
}
function Detail({sheet}:{sheet:Sheet}){
 return <section><div className="d-row"><h2>{sheet.title}</h2><button onClick={()=>download(sheet)}>Exportar CSV ↓</button></div><Table sheet={sheet}/></section>
}
function Tareo(props:Props){
 const {records,month,who,open}=props
 const [mode,setMode]=useState(1),[sel,setSel]=useState(0)
 const {rows,excluded}=journeys(records.filter(r=>(r.jornada_date||r.work_date).startsWith(month)))
 const n=rows.length,totals=activities.map((_,i)=>sum(rows.map(r=>r.minutes[i]))),all=sum(totals),net=all-totals[5]
 const matching=rows.filter(r=>r.minutes[sel]),times=matching.map(r=>r.minutes[sel]).sort((a,b)=>a-b)
 const median=times.length?avg([times[Math.floor((times.length-1)/2)],times[Math.floor(times.length/2)]]):null
 const detail=(list=rows):Sheet=>({title:'Jornadas · '+month,head:['Fecha','Supervisor',...activities,'Jornada'],rows:list.map(r=>[r.date,who(r.owner),...r.minutes.map(dur),dur(r.all)])})
 const long=rows.filter(r=>r.all>720)
 let offset=0
 const segments=totals.map((t,i)=>{
  const last=offset,ratio=100*t/(all||1)
  offset+=ratio
  return t?<circle key={i} cx="50" cy="50" r="42" fill="none" stroke={colors[i]} strokeWidth={sel===i?15:12}
    pathLength="100" strokeDasharray={ratio+' '+(100-ratio)} strokeDashoffset={-last}
    onClick={()=>setSel(i)}><title>{activities[i]} · {pct(ratio)}</title></circle>:null
 })
 return <><Stats values={[['Jornada promedio',dur(n?all/n:null),n+' jornadas válidas · Incluye almuerzo'],['Sin almuerzo',dur(n?net/n:null),'Actividades A–E'],['Tiempo en campo',pct(net?100*totals[0]/net:null),'Sobre horas sin almuerzo'],['Jornadas de más de 12 h',String(long.length),'Revisión de horarios']]} click={j=>open(detail(j===3?long:rows))}/>
 <div className="d-split"><section><div className="d-row"><h2>Distribución de horas A–F</h2><Options items={['Total','Promedio']} value={mode} set={setMode}/></div>
 {n?<><div className="d-dist"><div className="d-ring"><svg viewBox="0 0 100 100" aria-label="Actividades A–F">{segments}</svg><b>{dur(all/(mode?n:1))}</b></div>
 <div>{activities.map((s,i)=><button className="d-act" key={s} aria-pressed={sel===i} onClick={()=>setSel(i)}><i style={{background:colors[i]}}/>{'ABCDEF'[i]} · {s}<small>{dur(totals[i]/(mode?n:1))}</small><b>{pct(100*totals[i]/all)}</b></button>)}</div></div>
 <div className="d-info"><strong>{activities[sel]}</strong> · {matching.length} de {n} jornadas con actividad
 <p>Promedio cuando se registra {dur(avg(times))} · Mediana {dur(median)}</p><button onClick={()=>open(detail(matching))}>Ver jornadas ›</button></div></>:<p>Sin jornadas válidas.</p>}
 <small>{excluded} jornadas excluidas por tiempos o parámetros inválidos.</small></section>
 <Trend {...props} rows={journeys(records).rows} series={['Jornada',...activities]} title="Duración de la jornada"/></div>
 <Detail sheet={detail()}/></>
}
function Salidas(props:Props){
 const {records,month,who,open}=props
 const [day,setDay]=useState('')
 const history=trips(records),rows=history.rows.filter(r=>r.date.startsWith(month)),items=history.items.filter(r=>r.date.startsWith(month))
 const planned=items.filter(x=>x.delay!==null),late=planned.filter(x=>x.delay!>0)
 const means=legs.map((_,j)=>avg(rows.map(r=>r.minutes[j])))
 const days=[...new Set(rows.map(r=>r.date))].sort().reverse(),selected=days.includes(day)?day:days[0]
 const lanes=rows.filter(r=>r.date===selected).sort((a,b)=>a.start-b.start)
 const from=Math.floor(Math.min(...lanes.map(r=>r.start))/60)*60,to=Math.ceil(Math.max(...lanes.map(r=>r.start+r.all))/60)*60
 const detail=(list=rows):Sheet=>({title:'Ciclos completos · '+month,head:['Fecha','Capataz','Supervisor','Salida','Llegada a obra','Salida de obra','Regreso','Permanencia','Fuera de base'],rows:list.map(r=>[r.date,r.name,who(r.owner),hour(r.start),hour(r.start+r.minutes[0]),hour(r.start+r.minutes[0]+r.minutes[1]),hour(r.start+r.all),dur(r.minutes[1]),dur(r.all)])})
 return <><Stats values={[['Permanencia en obra',dur(means[1]),'Promedio por ciclo'],['Traslado de ida',dur(means[0]),'Desde base hasta obra'],['Retorno a base',dur(means[2]),'Desde obra hasta base'],['Fuera de base',dur(avg(rows.map(r=>r.all))),rows.length+' ciclos de '+items.length+' desplazamientos']]} click={()=>open(detail())}/>
 <section><div className="d-row"><h2>Distribución de la jornada de las cuadrillas</h2>{days.length>0&&<select aria-label="Día de salida" value={selected} onChange={e=>setDay(e.target.value)}>{days.map(d=><option key={d}>{d}</option>)}</select>}</div>
 {days.length?<><div className="d-legend">{legs.map((s,i)=><span key={s}><i style={{background:colors[i]}}/>{s}</span>)}</div>
 <div className="d-scroll"><div className="d-timeline"><div><b>Capataz</b><div className="d-axis">{[0,1,2,3,4].map(i=><span key={i}>{hour(Math.round(from+(to-from)*i/4))}</span>)}</div></div>
 {lanes.map((r,i)=><button key={i} onClick={()=>open(detail([r]))}><span>{r.name}<small>{who(r.owner)}</small></span><span className="d-lane" style={{paddingLeft:(r.start-from)*100/(to-from)+'%'}}>{r.minutes.map((v,k)=><i key={k} title={legs[k]+' · '+dur(v)} style={{width:v*100/(to-r.start)+'%',background:colors[k]}}/>)}</span></button>)}</div></div></>:<p>Sin ciclos completos en este mes.</p>}</section>
 <div className="d-split"><section><h2>Tiempo fuera de base</h2><Bars names={legs} values={means.map(x=>x||0)}/>
 <p>La permanencia incluye posibles pausas. Se excluyen {items.length-rows.length} desplazamientos sin ciclo completo de los tiempos medios.</p>
 <div className="d-info"><strong>Puntualidad {pct(planned.length?100*(1-late.length/planned.length):null)}</strong><p>{planned.length} con horario programado · {late.length} tardíos · Demora media de tardíos {dur(avg(late.map(x=>x.delay!)))}</p>
 <button onClick={()=>open({title:'Puntualidad · '+month,head:['Fecha','Capataz','Supervisor','Programada','Real','Demora'],rows:planned.map(x=>[x.date,x.name,who(x.owner),hour(x.plan!),hour(x.start!),dur(x.delay)])})}>Ver horarios ›</button></div></section>
 <Trend {...props} rows={history.rows} series={['Fuera de base',...legs]} title="Tiempo por desplazamiento"/></div><Detail sheet={detail()}/></>
}
function Visits(props:Props){
 const {month,records,who,open}=props
 const history=visits(records),rows=history.filter(r=>r.date.startsWith(month)),detailed=rows.filter(r=>r.parts.length)
 const parts=detailed.flatMap(r=>r.parts.map(p=>({...p,owner:r.owner,date:r.date}))),notes=parts.filter(p=>p.group)
 const waits=parts.filter(p=>p.type==='ESPERA'&&p.time!==null),count=detailed.filter(r=>r.parts.some(p=>p.group)).length
 const groups=[...new Set(notes.map(p=>p.group))],types=[...new Set(parts.map(p=>p.type))]
 const measure=(list:{time:number|null}[])=>sum(list.map(p=>p.time||0))
 const detail=(list:typeof parts):Sheet=>({title:'Actividades de acompañamiento · '+month,head:['Fecha','Supervisor','Actividad','Duración','Categoría','Incidencia'],rows:list.map(p=>[p.date,who(p.owner),p.type,dur(p.time),p.group||'—',p.note||'—'])})
 const times=rows.flatMap(r=>r.all?[r.all]:[])
 return <><Stats values={[['Visitas con incidencias',detailed.length?count+' de '+detailed.length:'—',pct(detailed.length?100*count/detailed.length:null)+' de visitas con detalle'],['Visita promedio',dur(avg(times)),times.length+' visitas con tiempo válido'],['Espera acumulada',detailed.length?dur(measure(waits)):'—',waits.length+' tramos de espera'],['Espera promedio',dur(avg(waits.map(p=>p.time!))),'Por tramo de espera']]} click={i=>open(i===1?{title:'Visitas · '+month,head:['Fecha','Supervisor','Tiempo'],rows:rows.map(r=>[r.date,who(r.owner),dur(r.all)])}:detail(i===0?notes:waits))}/>
 <div className="d-split"><section><h2>Incidencias por categoría</h2><p>{notes.length} anotaciones · Clasificación orientativa por palabras clave</p>
 <Bars names={groups} values={groups.map(g=>notes.filter(p=>p.group===g).length)} count pick={j=>open(detail(notes.filter(p=>p.group===groups[j])))}/>
 <div className="d-info">{dur(measure(notes))} en actividades con incidencia. El registro mide el tramo completo y no distingue el tiempo perdido.</div>
 <button onClick={()=>open(detail(notes))}>Revisar anotaciones ›</button></section>
 <Trend {...props} rows={history.map(r=>({...r,minutes:[r.parts.length?measure(r.parts.filter(p=>p.type==='ESPERA')):NaN]}))} series={['Visita','Espera']} title="Duración por visita"/></div>
 <section><h2>Tiempo observado por actividad</h2><Bars names={types} values={types.map(t=>measure(parts.filter(p=>p.type===t)))} pick={j=>open(detail(parts.filter(p=>p.type===types[j])))}/><small>{rows.length-detailed.length} visitas sin intervalos detallados.</small></section>
 <Detail sheet={detail(parts)}/></>
}
export default function Operations(props:Props){
 const View=[Tareo,Salidas,Visits][props.tab-1]
 return <View key={labels[props.tab-1]} {...props} records={props.records.filter(r=>r.kind===['tareo','salida','acompanamiento'][props.tab-1])}/>
}
