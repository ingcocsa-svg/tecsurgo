import {useEffect,useRef,useState} from 'react'
import {Clock3,Truck,Users,ChevronRight} from 'lucide-react'
import {labels} from '../goals360'
import {total,pct,type Team} from './metrics'
import {mountEvolution,type Options53,type Month53} from './evolution.mjs'
import {colors,Options,Modal,type Open,type Sheet} from './ui'

export const units=['jornadas','días','visitas']
const status=['Con meta','Todas cumplidas','Con avance y brecha','Sin registros']
export function report(team:Team,month:string,full:boolean,name:(id:string)=>string,section:(id:string)=>string,only:number|null=null,gap=false):Sheet{
 return {title:'Cumplimiento '+month+(full?' · Meta completa':' · Al corte'),
 head:['Supervisor','Departamento','Sección','Módulo','Real','Meta','Brecha','Avance'],
 rows:team.flatMap(({p,scores})=>scores.flatMap(({real,goal},j)=>goal&&(only===null||only===j)&&(!gap||goal>real)?
 [[p.name||'Supervisor',name(p.dep),section(p.sec),labels[j],real,goal,Math.max(0,goal-real),pct(Math.min(120,real*100/goal))]]:[])).sort((a,b)=>Number(b[6])-Number(a[6]))}
}
function Evolution({config}:{config:Options53}){
 const ref=useRef<HTMLDivElement>(null)
 const {history,full,end,large}=config
 const latest=useRef(config)
 latest.current=config
 const state=useRef({range:'6',visible:[0,1,2]})
 useEffect(()=>mountEvolution(ref.current!,{...latest.current,state:state.current,onDetail:(...args)=>latest.current.onDetail(...args),onHistory:(...args)=>latest.current.onHistory(...args)}),[history,full,end,large])
 return <div ref={ref}/>
}
type Props={team:Team,all:Team,band:number,setBand:(k:number)=>void,history:Month53[],month:string,full:boolean,dep:string,sec:string,
 dept:(id:string)=>string,section:(id:string)=>string,drill:(id:string)=>void,open:Open,staff:(m:string,j:number|null,gap?:boolean)=>void}
export function Summary({team,all,band,setBand,history,month,full,dep,sec,dept,section,drill,open,staff}:Props){
 const [view,setView]=useState(1),[topic,setTopic]=useState(0),[metric,setMetric]=useState(0),[zoom,setZoom]=useState(false)
 const level=!dep?'Departamento':!sec?'Sección':'Supervisor'
 const groups=new Map<string,Team>()
 for(const t of team){
  const id=(!dep?t.p.dep:!sec?t.p.sec:t.p.id)||'-'
  if(!groups.has(id))groups.set(id,[])
  groups.get(id)!.push(t)
 }
 const areas=Array.from(groups,([id,rows])=>({id,title:!dep?dept(id):!sec?section(id):rows[0].p.name||'Supervisor',values:labels.map((_,j)=>total(rows,j))}))
 const sorted=areas.filter(a=>a.values[topic].gap).sort((a,b)=>b.values[topic].gap-a.values[topic].gap)
 const metrics=labels.map((_,j)=>total(team,j))
 const config:Options53={end:month,history,full,onDetail:(m,j)=>{setZoom(false);staff(m,j)},expand:()=>setZoom(true),
  onHistory:(rows,visible)=>{setZoom(false);open({title:'Evolución mensual',head:['Mes','Estado','Módulo','Real','Meta','Avance'],
   rows:rows.flatMap(r=>visible.map(j=>{const x=r.values[j];return [r.month,({partial:'Provisional',closed:'Cerrado',missing:'Sin datos',open:'En curso'})[r.state],labels[j],x?.goal?x.real:'—',x?.goal||'—',pct(x?.goal?Math.min(120,100*x.real/x.goal):null)]}))})}}
 return <>
 <div className="d-bands">{status.map((s,i)=><button key={s} aria-pressed={band===i} onClick={()=>setBand(i)}><b>{all.filter(t=>i?t.band===i:t.band>0).length}</b>{s}</button>)}</div>
 {!team.length?<p role="status">Ningún supervisor coincide con el filtro de cumplimiento.</p>:<>
 <div className="d-grid">{metrics.map((x,j)=>{
  const Icon=[Clock3,Truck,Users][j]
  return <section key={j} style={{color:colors[j]}}>
   <button className="d-card" onClick={()=>staff(month,j)}><span className="d-row"><strong><Icon size={18}/>{labels[j]}</strong><small>{j===2?'Trimestral':'Mensual'}</small></span>
   <span className="d-row"><b>{pct(x.rate)}</b><svg width="94" height="56" viewBox="0 0 110 63" aria-hidden="true">
    <path d="M 7 53 A 48 48 0 0 1 103 53" pathLength="120" stroke="#eaf0f6" strokeWidth="10" fill="none" strokeLinecap="round"/>
    {x.rate!==null&&x.rate>0&&<path className="d-gauge" d="M 7 53 A 48 48 0 0 1 103 53" pathLength="120" stroke="currentColor" strokeDasharray={x.rate+' 120'} strokeWidth="10" fill="none" strokeLinecap="round"/>}
    <path d="M90 33 l13 -8" stroke="#28476a" strokeWidth="2"/><text x="55" y="49" textAnchor="middle" fontSize="11" fill="#506682">100 %</text>
   </svg></span>
   <span>{x.n?x.real+' de '+x.goal+' '+units[j]:'Sin meta aplicable'}</span>
   <small>{x.n?x.ok+' de '+x.n+' supervisores '+(full?'cumplen':'al día'):'—'}</small></button>
   <button className="d-row d-foot" onClick={()=>staff(month,j,true)} disabled={!x.gap}>Por completar <strong>{x.n?x.gap+' '+units[j]:'—'}<ChevronRight size={15}/></strong></button>
  </section>})}</div>
 <div className="d-row"><Options items={['Prioridades','Evolución','Estado']} value={view} set={setView}/><button onClick={()=>staff(month,null)}>Ver metas y brechas ›</button></div>
 <div className="d-split"><section>
 {view===1?<Evolution config={config}/>:view===0?<><h2>Mayor brecha por {level.toLowerCase()}</h2>
 <Options items={labels} value={topic} set={setTopic}/><p>{metrics[topic].gap} {units[topic]} por completar. Selecciona una fila para ver el detalle.</p>
 {sorted.slice(0,6).map(a=><button key={a.id} className="d-priority" onClick={()=>drill(a.id)}>{a.title}<span className="d-track"><i style={{background:colors[topic],width:100*a.values[topic].gap/metrics[topic].gap+'%'}}/></span><b>{a.values[topic].gap} ›</b></button>)}</>:
 <><h2>Estado de los supervisores</h2><p>Al día · Con avance pendiente · Sin registros</p>{metrics.map((x,j)=><button className="d-state" key={j} onClick={()=>staff(month,j)}>
 <b>{labels[j]}</b><span>{x.n} con meta</span><span>{[x.ok,x.n-x.ok-x.zero,x.zero].map((n,k)=>n?<i key={k} style={{width:n/x.n*100+'%',background:['#008578','#276ace','#b94d22'][k]}}/>:null)}</span>
 <small>{x.ok} al día · {x.n-x.ok-x.zero} con avance · {x.zero} sin registros</small></button>)}</>}
 </section>
 <section><div className="d-row"><h2>Cumplimiento por {level.toLowerCase()}</h2><Options items={['Avance','Brecha','Cumplen']} value={metric} set={setMetric}/></div>
 <p>{metric===0?'Porcentaje de la meta':metric===1?'Registros que faltan':'Supervisores que cumplen / con meta'} · Selecciona una fila</p>
 <div className="d-scroll"><table><thead><tr>{[level,'Tareo','Salidas','Acomp.'].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{areas.map(a=><tr key={a.id} onClick={()=>drill(a.id)}><td><button>{a.title} ›</button></td>{a.values.map((x,j)=><td key={j}>{!x.n?'—':metric===1?x.gap:metric===2?x.ok+' / '+x.n:<><b>{pct(x.rate)}</b><span className="d-track"><i style={{width:Math.min(100,x.rate!)+'%',background:colors[j]}}/></span></>}</td>)}</tr>)}</tbody></table></div>
 </section></div>
 <small>El histórico compara al mismo grupo de supervisores. Acompañamiento se reinicia cada trimestre. Las brechas se calculan por persona.</small>
 {zoom&&<Modal title="Evolución mensual" close={()=>setZoom(false)}><Evolution config={{...config,large:true,expand:undefined}}/></Modal>}
 </>}
 </>
}
