import {useEffect,useState} from 'react'
import {supabase} from './supabase'
import {labels,modules} from './goals360'
import './sectionRanking.css'

type Metric={nombre:string,propio:boolean,modulo:string,registros:number,meta:number}
function standings(data:Metric[]){
 const rows=[]
 for(let i=0;i<data.length;i+=3){
  const stats=data.slice(i,i+3)
  if(modules.some((m,j)=>stats[j]?.modulo!==m || stats[j]?.nombre!==stats[0].nombre)) throw Error()
  const active=stats.filter(s=>s.meta>0)
  const score=active.length ? Math.round(1000*active.reduce((sum,s)=>sum+Math.min(1,s.registros/s.meta),0)/active.length) : -1
  rows.push({stats,score,name:stats[0].nombre,own:stats[0].propio})
 }
 return rows.sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name,'es'))
}

export default function SectionRanking({month,section}:{month:string,section:string}){
 const [rows,setRows]=useState<ReturnType<typeof standings>>()
 const [failed,setFailed]=useState(false)
 const [refresh,reload]=useState(0)
 useEffect(()=>{
  let live=true
  async function load(){
   setFailed(false)
   setRows(undefined)
   try{
    if(!supabase)throw Error()
    const {data,error}=await supabase.rpc('section_ranking360',{p_month:month+'-01'})
    if(error||!Array.isArray(data))throw Error()
    if(live)setRows(standings(data))
   }catch{if(live)setFailed(true)}
  }
  void load()
  return ()=>{live=false}
 },[month,refresh])
 const period=new Date(month+'-01T12:00:00Z').toLocaleDateString('es-PE',{month:'long',year:'numeric'})
 const ranked=rows?.filter(r=>r.score>=0)??[]
 const own=ranked.find(r=>r.own)
 return <section className="section-rank" aria-label="Ranking de registros">
  <header><h2>Ranking de registros · {section}</h2><button className="btn light" disabled={!failed&&!rows} onClick={()=>reload(v=>v+1)}>Actualizar</button></header>
  <p>{period} · Tareo y Salidas del mes · Acompañamiento del trimestre</p>
  {failed?<p role="status">No se pudo cargar el ranking. Pulsa Actualizar para reintentar.</p>:!rows?<p role="status">Cargando posiciones…</p>:!rows.length?<p>Sin supervisores activos en esta sección.</p>:<>
   {own&&<p><b>Tu puesto es {1+ranked.findIndex(r=>r.score===own.score)} de {ranked.length}</b></p>}
   <ol>{rows.map(({name,score,own,stats},i)=><li key={i} className={own?'mine':''}>
    <b>{score<0?'—':'#'+(1+ranked.findIndex(r=>r.score===score))}</b>
    <div><strong>{name}{own?' · Tú':''}</strong>
    <div className="rank-detail">{stats.map((s,j)=><span key={s.modulo}>{labels[j]} {s.meta?s.registros+'/'+s.meta:'Sin meta'}</span>)}</div></div>
    <b>{score<0?'Sin meta':(score/10).toFixed(1).replace('.',',')+' %'}</b>
   </li>)}</ol>
   <p>Cuenta un día por módulo con registros enviados o aprobados. Se promedian los porcentajes de los módulos con meta, hasta 100 % por módulo. Los empates comparten puesto.</p>
  </>}
 </section>
}
