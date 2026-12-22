import {useEffect,useState,useRef} from 'react'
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

export default function SectionRanking({month,section,team}:{month:string,section:string,team?:Team}){
 const [rows,setRows]=useState<ReturnType<typeof standings>>()
 const [expanded,setExpanded]=useState(false)
 const [failed,setFailed]=useState(false)
 const [refresh,reload]=useState(0)
 useEffect(()=>{
  let live=true
  async function load(){
   setFailed(false)
   setRows(undefined)
   try{
    if(!supabase)throw Error()
    const {data,error}=team ? await supabase.rpc('admin_section_ranking_due360',{p_month:month+'-01',p_department:team.dep,p_section:team.id}) : await supabase.rpc('section_ranking_due360',{p_month:month+'-01'})
    if(error||!Array.isArray(data))throw Error()
    if(live)setRows(standings(data))
   }catch{if(live)setFailed(true)}
  }
  void load()
  return ()=>{live=false}
 },[month,refresh,team?.id,team?.dep])
 const ranked=rows?.filter(r=>r.score>=0)??[]
 const position=(score:number)=>1+ranked.findIndex(r=>r.score===score)
 const own=ranked.find(r=>r.own)
 const summary=!team&&rows?.some(r=>r.own) ? rows.filter((r,i)=>i<3||r.own) : rows
 const collapsible=summary?.length!==rows?.length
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
   <div className="sr-scroll" key={expanded?'all':'summary'} style={collapsible&&!expanded?{maxHeight:'none'}:undefined}>
    <div className="sr-grid sr-head"><span>Puesto</span><span>Supervisor</span>{labels.map(l=><span key={l}>{l}</span>)}<span>Avance mensual</span><span>Al día ↓</span></div>
    {(expanded?rows:summary)?.map(({name,score,own,stats,monthly},i)=>{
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
   {collapsible&&<button type="button" className="btn light" style={{width:'100%',marginTop:8}} aria-expanded={expanded} onClick={()=>setExpanded(value=>!value)}>
    {expanded?'Ver resumen ↑':'Ver ranking completo ('+rows.length+') ↓'}
   </button>}
   <p>El puesto se define por el cumplimiento al día. Cada módulo exigible pesa igual y suma hasta 120 %. Los empates comparten puesto.</p>
   <details><summary>¿Cómo se calcula?</summary>
    <p>La meta al día es proporcional a los días laborables transcurridos hasta el corte, incluido ese día. Se descuentan ausencias y se redondea hacia abajo. Una meta al día de cero queda fuera del promedio.</p>
    <p>Se cuenta un día por módulo con registros enviados o aprobados, aunque se hayan enviado después. El avance mensual compara Tareo y Salidas con sus metas completas. Acompañamiento se mide por trimestre.</p>
   </details>
  </>}
 </section>
}

type Team={id:string,dep:string,name:string}
type Member={department_id?:string|null,section_id?:string|null,section_name?:string|null}
export function AdminRanking({user,month,departments,people}:{user:string,month:string,departments:{id:string,name:string}[],people:Member[]}){
 const dialog=useRef<HTMLDialogElement>(null)
 const [open,setOpen]=useState(false)
 const storageKey='ranking360:'+user
 const [selected,setSelected]=useState(()=>{try{return localStorage.getItem(storageKey)}catch{return null}})
 const teams=departments.flatMap(d=>{
  const sections=new Map<string,Team>()
  for(const p of people)if(p.department_id===d.id&&p.section_id&&p.section_name)
   sections.set(p.section_id,{id:p.section_id,dep:d.id,name:p.section_name})
  return [...sections.values()].sort((a,b)=>a.name.localeCompare(b.name,'es'))
 })
 const index=Math.max(0,teams.findIndex(t=>t.id===selected))
 const team=teams[index]
 function choose(id:string){
  setSelected(id)
  try{localStorage.setItem(storageKey,id)}catch{/* El navegador puede bloquear el almacenamiento. */}
 }
 return <>
  <button className="btn light" onClick={()=>{setOpen(true);dialog.current?.showModal()}}>🏆 Ver ranking de supervisores</button>
  <dialog ref={dialog} className="admin-ranking" aria-label="Ranking de supervisores" onClose={()=>setOpen(false)}>
   <div className="ar-bar"><strong>Ranking de supervisores</strong><button className="btn light" onClick={()=>dialog.current?.close()}>Cerrar ×</button></div>
   {open&&(team?<>
    <div className="ar-bar">
     <label>Departamento<select value={team.dep} onChange={e=>choose(teams.find(t=>t.dep===e.target.value)!.id)}>
      {departments.filter(d=>teams.some(t=>t.dep===d.id)).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}
     </select></label>
     <label>Sección<select value={team.id} onChange={e=>choose(e.target.value)}>
      {teams.filter(t=>t.dep===team.dep).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
     </select></label>
     <div className="ar-nav">
      <button className="btn light" disabled={!index} onClick={()=>choose(teams[index-1].id)}>‹ Anterior</button>
      <span aria-live="polite">{index+1} de {teams.length}</span>
      <button className="btn light" disabled={index===teams.length-1} onClick={()=>choose(teams[index+1].id)}>Siguiente ›</button>
     </div>
    </div>
    <SectionRanking key={team.id+month} team={team} section={team.name} month={month}/>
   </>:<p>No hay secciones con supervisores activos disponibles.</p>)}
  </dialog>
 </>
}
