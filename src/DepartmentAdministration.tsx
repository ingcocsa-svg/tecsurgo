import {userError} from './userMessages';
import {useRef,useState} from 'react';
import type {Department,Profile} from './types';
import {supabase} from './supabase';
import {canManageUsers} from './userAdminPolicy';
import './user-administration.css';

type Props={currentUser:Profile;departments:Department[];demo:boolean;onChanged:(departments:Department[])=>void;onAccessCheck:()=>void};

export default function DepartmentAdministration({currentUser,departments,demo,onChanged,onAccessCheck}:Props){
 const [editing,setEditing]=useState<Department|null>(null),[name,setName]=useState(''),[active,setActive]=useState(true);
 const [confirm,setConfirm]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const inFlight=useRef(false);
 if(!canManageUsers(currentUser))return null;
 function edit(department:Department|null){setEditing(department);setName(department?.name||'');setActive(department?.active!==false);setConfirm(false);setError('');setNotice('')}
 function requestSave(){if(!name.trim()||name.trim().length>200){setError('Indica un nombre de departamento de hasta 200 caracteres.');return}setError('');setConfirm(true)}
 async function save(){
  if(inFlight.current||!confirm)return;inFlight.current=true;setSaving(true);setError('');
  try{
   const changes={name:name.trim(),active};let saved:Department;
   if(demo)saved={...editing,...changes,id:editing?.id||crypto.randomUUID()};
   else{
    if(!supabase)throw new Error('Supabase no está configurado.');
    // Existing admin RLS is authoritative. No privileged key or user RPC used.
    const query=editing?supabase.from('departments').update(changes).eq('id',editing.id).eq('name',editing.name).eq('active',editing.active!==false):supabase.from('departments').insert(changes);
    const {data,error:failure}=await query.select('*').single();
    if(failure){if(failure.code==='23505')throw new Error('Ya existe un departamento con ese nombre.');if(failure.code==='PGRST116')throw new Error('El departamento cambió o ya no tienes permiso. Actualiza los datos.');throw new Error(failure.message)}
    if(!data)throw new Error('No se confirmó el departamento. Actualiza los datos.');saved=data as Department;
   }
   onChanged([...departments.filter(d=>d.id!==saved.id),saved].sort((a,b)=>a.name.localeCompare(b.name,'es')));
   setEditing(null);setName('');setActive(true);setConfirm(false);setNotice(`${editing?'Registro actualizado correctamente':'Registro guardado correctamente'}${demo?' (demostración local)':''}`);onAccessCheck();
  }catch(e){setError(e instanceof Error?e.message:'No se pudo guardar el departamento.');onAccessCheck()}
  finally{inFlight.current=false;setSaving(false)}
 }
 return <section className="department-admin" aria-label="Administración de departamentos">
  <header><h2>Departamentos</h2><p>Crea las áreas reales antes de aprobar supervisores o jefes. Desactivar un área impide nuevas asignaciones; conserva sus usuarios y registros históricos.</p></header>
  {!departments.length&&<p className="hint">No hay departamentos. Crea el primero para poder aprobar solicitudes.</p>}
  <div className="department-list">{departments.map(d=><article key={d.id}><div><strong>{d.name}</strong><span>{d.active===false?'Inactivo':'Activo'}</span></div><button className="btn light" disabled={saving} onClick={()=>edit(d)} aria-label={`Editar departamento ${d.name}`}>Editar</button></article>)}</div>
  <fieldset disabled={saving} className="department-form"><legend>{editing?'Editar departamento':'Crear departamento'}</legend>
   <label className="field"><span>Nombre del departamento</span><input aria-label="Nombre del departamento" maxLength={200} value={name} onChange={e=>{setName(e.target.value);setConfirm(false)}}/></label>
   <label className="field"><span>Estado del departamento</span><select aria-label="Estado del departamento" value={active?'active':'inactive'} onChange={e=>{setActive(e.target.value==='active');setConfirm(false)}}><option value="active">Activo</option><option value="inactive">Inactivo</option></select></label>
   <div className="user-review-actions"><button className="btn primary" onClick={requestSave}>{editing?'Guardar departamento':'Crear departamento'}</button>{editing&&<button className="btn light" onClick={()=>edit(null)}>Cancelar edición</button>}</div>
  </fieldset>
  {confirm&&<div role="alertdialog" aria-label="Confirmar departamento" className="user-confirmation"><h3>Confirmar departamento</h3><p>{name.trim()} · {active?'Activo':'Inactivo'}</p><p>Los registros históricos mantienen su departamento original. Las cuentas existentes conservan su estado de acceso.</p><div><button className="btn light" disabled={saving} onClick={()=>setConfirm(false)}>Volver a departamento</button><button className="btn primary" disabled={saving} onClick={()=>void save()}>{saving?'Guardando…':'Confirmar departamento'}</button></div></div>}
  {error&&<p role="alert" className="validation">{userError(error,'No se pudo guardar el registro. Inténtalo nuevamente')}</p>}{notice&&<p role="status" className="success-banner">{notice}</p>}
 </section>;
}
