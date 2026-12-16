import {createContext,useEffect,useState} from 'react'
import {supabase} from './supabase'
import type {Department} from './types'
import {key} from './activityGroups'

type Row={id:string;name:string;department_id:string;control_id:string|null;active:boolean}
export const Directory=createContext<Row[]>([])
export function useDirectory(user?:string){
 const [rows,set]=useState<Row[]>([]),[status,state]=useState(''),[version,reload]=useState(0)
 useEffect(()=>{
  if(!user)set([])
  if(!user||!supabase){state('Se requiere una sesión conectada.');return}
  let live=true
  const client=supabase
  async function read(){
   state('Cargando actividades…')
   try{
    const {data,error}=await client.from('activity_directory').select('id,name,department_id,pending_department,control_id,active').order('name')
    if(error)throw error
    if(live){set((data||[]).map(r=>({...r,department_id:r.department_id||r.pending_department})));state('')}
   }catch{if(live)state('No se pudo leer el catálogo compartido. Verifica la instalación y los permisos.')}
  }
  const refresh=()=>reload(v=>v+1)
  void read()
  window.addEventListener('focus',refresh)
  return ()=>{live=false;window.removeEventListener('focus',refresh)}
 },[user,version])
 return {rows,status,refresh:()=>reload(v=>v+1)}
}

export function ActivityDirectory({deps,source}:{deps:Department[];source:ReturnType<typeof useDirectory>}){
 const {rows,status,refresh}=source
 const pending=['Transmisión','Digitalización de planos','Previstos']
 deps=[...deps,...pending.map(id=>({id,name:id+' (pendiente de asignación)'}))]
 const [dept,filter]=useState(''),[kind,type]=useState(''),[q,search]=useState('')
 const [draft,edit]=useState<Row|null>(null),[busy,wait]=useState(false),[msg,say]=useState('')
 const byId=new Map(rows.map(r=>[r.id,r]))
 const department=(id:string)=>deps.find(d=>d.id===id)?.name||'Sin correspondencia'
 const visible=rows.filter(r=>(!dept||dept===r.department_id)&&(!kind||kind===(r.control_id?'op':'ctrl'))&&
  key(r.name+' '+(byId.get(r.control_id||'')?.name||'')).includes(key(q)))
 const options=deps.map(d=><option key={d.id} value={d.id}>{d.name}</option>)
 const linked=!!draft?.id&&rows.some(r=>r.control_id===draft.id)
 function open(row:Row){say('');edit(row)}
 async function save(row:Row){
  if(!supabase||busy)return
  wait(true);say('')
  try{
   const table=supabase.from('activity_directory')
   {
    const {id,name,active,control_id,department_id}=row
    const unassigned=pending.includes(department_id)
    const values={name,active,control_id,department_id:unassigned?null:department_id,pending_department:unassigned?department_id:null}
    values.name=values.name.trim().replace(/\s+/g,' ')
    if(!values.name||!department_id||values.control_id==='')throw Error('Completa los campos obligatorios.')
    const result=await (id?table.update(values).eq('id',id):table.insert(values)).select('id').single()
    if(result.error)throw result.error
    filter(department_id);type(values.control_id?'op':'ctrl');search('')
   }
   edit(null);say('Cambios guardados.');refresh()
  }catch(e){say(e instanceof Error?e.message:(e as {code?:string}).code==='23505'?'Ya existe ese nombre en el departamento.':'No se pudo guardar. Revisa los permisos y la relación con la actividad de control.')}
  finally{wait(false)}
 }
 return <><section className="table-card" style={{marginBottom:20,padding:16}}>
  <div className="table-head"><h2>Actividades por departamento</h2>
   {!!rows.length&&<button className="btn primary" onClick={()=>open({id:'',department_id:dept,name:'',active:true,control_id:kind==='ctrl'?null:''})}>+ Agregar actividad</button>}
  </div>
  {status?<p role="status">{status}</p>:<>
   <div className="filters" style={{display:'flex',flexWrap:'wrap',gap:10}}>
    <select aria-label="Departamento" value={dept} onChange={e=>filter(e.target.value)}><option value="">Todos los departamentos</option>{options}</select>
    <select aria-label="Tipo de actividad" value={kind} onChange={e=>type(e.target.value)}><option value="">Ambos tipos</option><option value="ctrl">De control</option><option value="op">Operativas</option></select>
    <input type="search" placeholder="Buscar actividad o control" value={q} onChange={e=>search(e.target.value)}/>
   </div>
   <p>{visible.filter(r=>!r.control_id).length} de control · {visible.filter(r=>r.control_id).length} operativas</p>
   <div className="catalog-grid" style={{maxHeight:'50vh',overflowY:'auto'}}>
    {visible.map(r=><button key={r.id} className="catalog-item" onClick={()=>open(r)}>
     <span><strong>{r.name}</strong><small>{department(r.department_id)} · {r.control_id?'Operativa':'Control'} · {!r.active?'Inactiva':r.control_id&&!byId.get(r.control_id)?.active?'Control inactivo':'Activa'}</small>
     {r.control_id&&<small>Control · {byId.get(r.control_id)?.name}</small>}</span>Editar</button>)}
   </div>
  </>}
  {!draft&&<p role="status">{msg}</p>}
  </section>
  {draft&&<div className="overlay"><form role="dialog" aria-label="Actividad" className="mini-modal" style={{maxHeight:'90vh',overflowY:'auto',display:'grid',gap:14}} onSubmit={e=>{e.preventDefault();void save(draft)}}>
   <h2>{draft.id?'Editar actividad':'Nueva actividad'}</h2>
   <label>Tipo<select disabled={linked} value={draft.control_id===null?'ctrl':'op'} onChange={e=>edit({...draft,control_id:e.target.value==='ctrl'?null:''})}><option value="ctrl">De control</option><option value="op">Operativa</option></select></label>
   <label>Departamento<select required disabled={linked} value={draft.department_id} onChange={e=>edit({...draft,department_id:e.target.value,control_id:draft.control_id===null?null:''})}><option value="">Selecciona</option>{options}</select></label>
   {linked&&<small>Para cambiar el tipo o departamento, reasigna primero las operativas vinculadas. Desactivar este control oculta sus sugerencias.</small>}
   {draft.control_id!==null&&<label>Actividad de control<select required value={draft.control_id} onChange={e=>edit({...draft,control_id:e.target.value})}><option value="">Selecciona un control</option>{rows.filter(r=>!r.control_id&&r.id!==draft.id&&r.department_id===draft.department_id).map(r=><option key={r.id} value={r.id}>{r.name}{r.active?'':' (inactiva)'}</option>)}</select></label>}
   <label>Nombre<input required maxLength={250} value={draft.name} onChange={e=>edit({...draft,name:e.target.value})}/></label>
   <label><input type="checkbox" checked={draft.active} onChange={e=>edit({...draft,active:e.target.checked})}/> Activa</label>
   <span role="alert">{msg}</span>
   <button className="btn primary" disabled={busy}>Guardar</button><button type="button" className="btn subtle" disabled={busy} onClick={()=>{edit(null);say('')}}>Cancelar</button>
  </form></div>}
 </>
}
