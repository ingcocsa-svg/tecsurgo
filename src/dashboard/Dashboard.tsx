import {useEffect,useMemo,useRef,useState} from 'react'
import {RefreshCw,RotateCcw,Maximize2,Minimize2,Info,Download} from 'lucide-react'
import type {Department,Report} from '../types'
import {labels,type Data} from '../goals360'
import {supabase} from '../supabase'
import {monthsTo,dateOf,qKey,score,cutoff,historyPoint} from './metrics'
import {Modal,Options,Table,download,type Sheet} from './ui'
import {Summary,report} from './Summary'
import Operations from './Operations'
import './dashboard.css'

type Props={today:string,records:Report[],departments:Department[],sections:Map<string,string>,refresh:()=>void,busy:boolean}
type Source={months:string[],data:Map<string,Data>,records:Report[]}
const titles=['Cumplimiento de supervisores','Tiempo promedio por jornada','Tiempos de las cuadrillas','Incidencias y tiempos de visita']
const key=(s:string)=>s||'-'
function Filter({label,values,value,set,name}:{label:string,values:string[],value:string,set:(v:string)=>void,name:(s:string)=>string}){
 return <label>{label}<select aria-label={label} value={value} onChange={e=>set(e.target.value)}><option value="">{label==='Sección'?'Todas':'Todos'}</option>
 {[...new Set(values)].sort((a,b)=>name(a).localeCompare(name(b),'es')).map(v=><option value={v} key={v}>{name(v)}</option>)}</select></label>
}
export default function Dashboard({today,records,departments,sections,refresh,busy}:Props){
 const current=today.slice(0,7)
 const [month,setMonth]=useState(current),[tab,setTab]=useState(0),[full,setFull]=useState(false),[band,setBand]=useState(0)
 const [dep,setDep]=useState(''),[sec,setSec]=useState(''),[person,setPerson]=useState('')
 const [result,setResult]=useState<Source>(),[error,setError]=useState(false),[retry,setRetry]=useState(0)
 const [sheet,open]=useState<Sheet>(),[help,setHelp]=useState(false),[present,setPresent]=useState(false)
 const root=useRef<HTMLDivElement>(null)
 const valid=useMemo(()=>records.filter(r=>['enviado','aprobado'].includes(r.status)&&dateOf(r)<=today),[records,today])
 const periods=useMemo(()=>monthsTo(month,valid.reduce((first,r)=>dateOf(r).slice(0,7)<first?dateOf(r).slice(0,7):first,month)),[month,valid])
 useEffect(()=>{
  const controller=new AbortController()
  setError(false);open(undefined)
  const timer=setTimeout(()=>controller.abort(),45000)
  let disposed=false
  async function fetchGoals(){
   const data=new Map<string,Data>()
   for(const q of new Set(periods.map(qKey).reverse())){
    if(!supabase||controller.signal.aborted)throw Error()
    const res=await supabase.rpc('read_goals360',{p_month:q}).abortSignal(controller.signal)
    if(res.error||!res.data||!Array.isArray(res.data.people)||!Array.isArray(res.data.days)||!Array.isArray(res.data.entries))throw Error()
    data.set(q,res.data)
   }
   if(!disposed)setResult({months:periods,data,records:valid})
  }
  fetchGoals().catch(()=>{if(!disposed)setError(true)}).finally(()=>clearTimeout(timer))
  return ()=>{disposed=true;clearTimeout(timer);controller.abort()}
 },[periods,valid,retry])
 useEffect(()=>{
  const quit=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!root.current?.querySelector('dialog[open]'))setPresent(false)}
  window.addEventListener('keydown',quit)
  return ()=>window.removeEventListener('keydown',quit)
 },[])
 const source=result?.months===periods&&result.records===valid?result:undefined
 const scores=useMemo(()=>new Map(periods.map(m=>[m,source?score(source.data.get(qKey(m))!,m,today,full):[]])),[source,periods,today,full])
 const currentTeam=scores.get(month)!
 const dept=(id:string)=>departments.find(d=>d.id===id)?.name||'Sin departamento'
 const section=(id:string)=>sections.get(id)||'Sin sección'
 const who=(id:string)=>currentTeam.find(t=>t.p.id===id)?.p.name||'Supervisor'
 const byDep=currentTeam.filter(t=>!dep||key(t.p.dep)===dep)
 const bySec=byDep.filter(t=>!sec||key(t.p.sec)===sec)
 const all=bySec.filter(t=>!person||t.p.id===person)
 const team=all.filter(t=>band?t.band===band:t.band>0)
 const ids=useMemo(()=>new Set(currentTeam.filter(t=>(!dep||key(t.p.dep)===dep)&&(!sec||key(t.p.sec)===sec)&&(!person||t.p.id===person)&&(tab||(!band?t.band:t.band===band))).map(t=>t.p.id)),[currentTeam,dep,sec,person,tab,band])
 const history=useMemo(()=>source?periods.map(m=>historyPoint(m,source.data.get(qKey(m))!,scores.get(m)!.filter(t=>ids.has(t.p.id)),today)):[],[source,periods,scores,ids,today])
 const chooseDep=(s:string)=>{setDep(s);setSec('');setPerson('')}
 const chooseSec=(s:string)=>{setSec(s);setPerson('')}
 function staff(m:string,j:number|null,gap=false){
  if(history.find(h=>h.month===m)?.state==='missing'&&m!==month)return
  open(report(scores.get(m)!.filter(t=>ids.has(t.p.id)),m,full,dept,section,j,gap))
 }
 return <div ref={root} className={'d53'+(present?' d-present':'')}>
 <div className="d-row"><Options items={['Resumen',...labels]} value={tab} set={setTab}/>
 <div className="d-tools">
 <button onClick={()=>setHelp(true)}><Info size={15}/>Criterios</button>
 <button onClick={()=>setPresent(!present)}>{present?<Minimize2 size={15}/>:<Maximize2 size={15}/>}{present?'Salir':'Presentar'}</button>
 {!tab&&<button disabled={!team.length} onClick={()=>download(report(team,month,full,dept,section))}><Download size={15}/>Exportar CSV</button>}
 <button disabled={busy} onClick={refresh} aria-label="Actualizar datos" title="Actualizar datos"><RefreshCw size={15}/></button></div></div>
 <div className="d-row"><div><h1>{titles[tab]}</h1><small>Al {cutoff(month,today).split('-').reverse().join('/')} · Lima · {ids.size} supervisores</small></div>
 <div className="d-filters">
 <label>Periodo<select value={month} onChange={e=>{setMonth(e.target.value);setBand(0)}}>{Array.from(new Set([...valid.map(r=>dateOf(r).slice(0,7)),current,month])).sort().reverse().map(m=><option key={m} value={m}>{new Date(m+'-01').toLocaleDateString('es-PE',{month:'long',year:'numeric',timeZone:'UTC'})}</option>)}</select></label>
 <Filter label="Departamento" value={dep} set={chooseDep} values={currentTeam.map(t=>key(t.p.dep))} name={dept}/>
 <Filter label="Sección" value={sec} set={chooseSec} values={byDep.map(t=>key(t.p.sec))} name={section}/>
 <Filter label="Supervisor" value={person} set={setPerson} values={bySec.map(t=>t.p.id)} name={who}/>
 <button aria-label="Restablecer filtros" title="Restablecer filtros" onClick={()=>{setMonth(current);chooseDep('');setBand(0);setFull(false)}}><RotateCcw size={16}/></button>
 </div></div>
 {error?<section role="alert">No se pudieron consultar las metas. <button onClick={()=>setRetry(x=>x+1)}>Reintentar</button></section>:!source?<section role="status">Consultando metas y registros…</section>:tab?
 <Operations tab={tab} month={month} months={periods} today={today} records={valid.filter(r=>ids.has(r.owner_id)&&periods.includes(dateOf(r).slice(0,7)))} who={who} open={open}/>:
 <><div className="d-row d-basis"><span>{full?'Meta del periodo completo':'Meta al corte'} · Acompañamiento acumula el trimestre</span><Options items={['Al corte','Meta completa']} value={Number(full)} set={n=>{setFull(Boolean(n));setBand(0)}}/></div>
 <Summary {...{team,all,band,setBand,history,month,full,dep,sec,dept,section,open,staff}} drill={id=>!dep?chooseDep(id):!sec?chooseSec(id):setPerson(id)}/></>}
 <small>TecsurGo · Dashboard V5.3 · Registros enviados y aprobados · Uso interno</small>
 {sheet&&<Modal title={sheet.title} close={()=>open(undefined)}><Table sheet={sheet}/><button onClick={()=>download(sheet)}>Exportar CSV</button></Modal>}
 {help&&<Modal title="Criterios de cálculo" close={()=>setHelp(false)}>
 <h3>Cumplimiento</h3><p>Se considera un día por supervisor y módulo. Se aplican las metas, excepciones, ausencias y cierres de Metas y excepciones. Los días no laborables con envío suman al avance. Solo se incluyen metas positivas.</p>
 <p>El porcentaje divide los días registrados entre la suma de metas, hasta 120 %. Cada brecha individual se limita a un mínimo de cero. Los filtros de estado se aplican solo al resumen.</p>
 <p>El histórico incluye hasta doce meses y usa la asignación actual de supervisores activos. Los meses anteriores sin cierre son provisionales. Las variaciones en puntos porcentuales comparan cierres consecutivos.</p>
 <h3>Operación mensual</h3><p>Se incluyen supervisores con o sin meta. Tareo agrupa actividades por jornada y promedia sobre días válidos. Las proporciones A–F incluyen almuerzo.</p>
 <p>Salidas promedia desplazamientos realizados con los cuatro horarios válidos. Puntualidad compara salida programada y real, aunque falte el retorno.</p>
 <p>Acompañamiento suma los intervalos registrados. La detección de incidencias omite respuestas vacías o negativas habituales. Revisa el texto de cada anotación para confirmar su categoría.</p>
 </Modal>}
 </div>
}
