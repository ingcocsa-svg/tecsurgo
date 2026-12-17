import {useEffect,useState} from 'react'
import {supabase} from './supabase'
import {labels,modules} from './goals360'
import './sectionRanking.css'

type Metric={nombre:string,propio:boolean,modulo:string,registros:number,meta:number,exigible:number,corte:string}
function standings(data:Metric[]){
 const rows=[]
 for(let i=0;i<data.length;i+=3){
  const stats=data.slice(i,i+3)
  if(modules.some((m,j)=>stats[j]?.modulo!==m || stats[j]?.nombre!==stats[0].nombre)) throw Error()
  const average=(key:'exigible'|'meta',list=stats)=>{
   const active=list.filter(s=>s[key]>0)
   return active.length ? Math.round(1000*active.reduce((sum,s)=>sum+Math.min(1.2,s.registros/s[key]),0)/active.length) : -1
  }
  rows.push({stats,score:average('exigible'),monthly:average('meta',stats.slice(0,2)),name:stats[0].nombre,own:stats[0].propio})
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
    const {data,error}=await supabase.rpc('section_ranking_due360',{p_month:month+'-01'})
    if(error||!Array.isArray(data))throw Error()
    if(live)setRows(standings(data))
   }catch{if(live)setFailed(true)}
  }
  void load()
  return ()=>{live=false}
 },[month,refresh])
 const ranked=rows?.filter(r=>r.score>=0)??[]
 const position=(score:number)=>1+ranked.findIndex(r=>r.score===score)
 const own=ranked.find(r=>r.own)
 const cutoff=rows?.[0]?.stats[0].corte.split('-').reverse().join('/')
 const percent=(n:number)=>n<0?'—':(n/10).toFixed(1).replace('.',',')+' %'
 return <section className="section-rank" aria-label="Ranking de registros">
  <div className="sr-top">
   <div><strong>RANKING DE REGISTROS {cutoff&&' · AL '+cutoff}</strong><h2>{section}</h2></div>
   {own&&<div className="sr-place">Tu puesto <b>#{position(own.score)} de {ranked.length}</b></div>}
   <button className="btn light" disabled={!failed&&!rows} onClick={()=>reload(v=>v+1)}>Actualizar</button>
  </div>
  {failed?<p role="status">No se pudo cargar el ranking. Pulsa Actualizar para reintentar.</p>:!rows?<p role="status">Cargando posiciones…</p>:!rows.length?<p>Sin supervisores activos en esta sección.</p>:<>
   <p>Registros / meta al día · Tareo y Salidas del mes · Acompañamiento del trimestre</p>
   <div className="sr-scroll">
    <div className="sr-grid sr-head"><span>Puesto</span><span>Supervisor</span>{labels.map(l=><span key={l}>{l}</span>)}<span>Avance mensual</span><span>Al día ↓</span></div>
    {rows.map(({name,score,own,stats,monthly},i)=>{
     const place=position(score)
     return <div className={'sr-grid sr-row'+(own?' sr-own':'')} key={i}>
      <span className={'sr-pos sr-p'+place}>{place?'#'+place:'—'}</span>
      <strong>{name}{own&&<em> Tú</em>}</strong>
      {stats.map((s,j)=><div className="sr-stat" key={s.modulo}>
       <small>{labels[j]}</small>
       <b>{s.meta?s.registros+' / '+s.exigible:'Sin meta'}</b>
       <span>{s.meta?'Meta '+(j===2?'trim. ':'mes ')+s.meta:'Excluido'}</span>
      </div>)}
      <div className="sr-month"><small>Avance mensual</small>{percent(monthly)}</div>
      <div className={'sr-score'+(score>=1000?' sr-met':'')}><small>Al día</small>
       {score<0?'Sin exigencia':percent(score)}
       {score>=0&&<div className="sr-bar"><i style={{width:score/12+'%'}}/></div>}
      </div>
     </div>
    })}
   </div>
   <p>El puesto se define por el cumplimiento al día. Cada módulo exigible pesa igual y suma hasta 120 %. Los empates comparten puesto.</p>
   <details><summary>¿Cómo se calcula?</summary>
    <p>La meta al día es proporcional a los días laborables transcurridos hasta el corte, incluido ese día. Se descuentan ausencias y se redondea hacia abajo. Una meta al día de cero queda fuera del promedio.</p>
    <p>Se cuenta un día por módulo con registros enviados o aprobados, aunque se hayan enviado después. El avance mensual compara Tareo y Salidas con sus metas completas. Acompañamiento se mide por trimestre.</p>
   </details>
  </>}
 </section>
}
