import {useEffect,useState} from 'react';
import type {Department,Profile} from './types';
import {getMyRegistration,getRegistrationDepartments,getRegistrationSections,saveMyRegistration} from './registrationApi';
import type {RegistrationInput,RegistrationRequest} from './registrationApi';
import './new-user-registration.css';

const blank:RegistrationInput={requested_section_id:'',given_names:'',paternal_surname:'',maternal_surname:'',dni:'',requested_department_id:'',job_title:'',claimed_code:'',requested_role:'supervisor',comments:''};
const asInput=(row:RegistrationRequest|null):RegistrationInput=>row?{given_names:row.given_names||'',paternal_surname:row.paternal_surname||'',maternal_surname:row.maternal_surname||'',dni:row.dni||'',requested_department_id:row.requested_department_id||'',requested_section_id:row.requested_section_id||'',job_title:row.job_title||'',claimed_code:row.claimed_code||'',requested_role:row.requested_role||'supervisor',comments:row.comments||''}:blank;
const upper=(value:string)=>value.toLocaleUpperCase('es-PE');
function validate(input:RegistrationInput,submit:boolean,deps:Department[],sections:{id:string;name:string}[]){
 if(input.dni&&!/^\d{8}$/.test(input.dni))return 'El DNI debe tener exactamente 8 dígitos.';
 if(input.claimed_code&&!/^[A-Z0-9][A-Z0-9_-]{1,31}$/.test(input.claimed_code))return 'El código declarado no tiene un formato válido.';
 if(input.comments.length>500)return 'Los comentarios no pueden superar 500 caracteres.';
 if(submit){if(!input.given_names.trim()||!input.paternal_surname.trim()||!input.dni||!input.job_title.trim()||!input.requested_department_id||!input.requested_section_id)return 'Completa nombres, apellido paterno, DNI, cargo, departamento y sección.';
  if(!deps.some(d=>d.id===input.requested_department_id&&d.active!==false))return 'Selecciona un departamento activo.';if(!sections.some(s=>s.id===input.requested_section_id))return 'Selecciona una sección activa del departamento.'}
 return null;
}
export default function NewUserRegistration({profile,email,onStatusCheck}:{profile:Profile;email:string|null;onStatusCheck:()=>Promise<void>}){
 const [row,setRow]=useState<RegistrationRequest|null>(null),[form,setForm]=useState<RegistrationInput>(blank),[deps,setDeps]=useState<Department[]>([]),[sections,setSections]=useState<{id:string;name:string}[]>([]),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[missingDepartment,setMissingDepartment]=useState(false);
 async function refresh(){const [registration,departments]=await Promise.all([getMyRegistration(),getRegistrationDepartments()]);setRow(registration);setForm(asInput(registration));setDeps(departments)}
 useEffect(()=>{let live=true;Promise.all([getMyRegistration(),getRegistrationDepartments()]).then(([registration,departments])=>{if(live){setRow(registration);setForm(asInput(registration));setDeps(departments)}}).catch(e=>{if(live)setError(e instanceof Error?e.message:'No se pudo cargar el registro.')}).finally(()=>{if(live)setLoading(false)});return()=>{live=false}},[profile.id]);
 function change<K extends keyof RegistrationInput>(key:K,value:RegistrationInput[K]){setForm(old=>({...old,[key]:value,...(key==='requested_department_id'?{requested_section_id:''}:{})}));setNotice('')}
 useEffect(()=>{let live=true;const departmentId=form.requested_department_id;setSections([]);if(departmentId)getRegistrationSections(departmentId).then(rows=>{if(!live)return;setSections(rows);if(rows.length===1)setForm(current=>current.requested_department_id===departmentId&&!current.requested_section_id?{...current,requested_section_id:rows[0].id}:current)}).catch(e=>{if(live)setError(e instanceof Error?e.message:'No se pudieron cargar las secciones.')});return()=>{live=false}},[form.requested_department_id]);
 async function save(submit:boolean,input=form){if(saving)return;const problem=validate(input,submit,deps,sections);if(problem){setError(problem);return}setSaving(true);setError('');try{const saved=await saveMyRegistration(input,submit,row?.revision??null);setRow(saved);setForm(asInput(saved));setNotice(submit?'Solicitud enviada al administrador.':'Cambios guardados como borrador.');if(submit)await onStatusCheck()}catch(e){setError(e instanceof Error?e.message:'No se pudo guardar la solicitud.')}finally{setSaving(false)}}
 async function alertMissingDepartment(){if(!form.comments.trim()){setError('Indica en comentarios qué departamento falta.');return}const prefix='AVISO: departamento no disponible en la lista. ';const comments=form.comments.startsWith(prefix)?form.comments:prefix+form.comments;if(comments.length>500){setError('Reduce el comentario para enviar el aviso (máximo 500 caracteres).');return}await save(false,{...form,requested_department_id:'',requested_section_id:'',comments})}
 async function consult(){setLoading(true);setError('');try{await refresh();await onStatusCheck();setNotice('Estado actualizado.')}catch(e){setError(e instanceof Error?e.message:'No se pudo consultar el estado.')}finally{setLoading(false)}}
 const submitted=row?.status==='submitted',observed=row?.status==='observed';
 return <section className="registration-form" aria-label="Registro de nuevo usuario"><h3>REGISTRO DE NUEVO USUARIO — TAREO360</h3>
  <p>Correo Google de la sesión: <strong>{email||profile.email||'No disponible'}</strong></p>
  {loading&&<p role="status">Cargando solicitud…</p>}{error&&<p className="validation" role="alert">{error}</p>}{notice&&<p className="hint" role="status">{notice}</p>}
  {row&&<p className="registration-state">Estado de solicitud: <strong>{submitted?'Enviada':observed?'Observada':'Borrador'}</strong>{row.submitted_at&&` · Enviada ${new Date(row.submitted_at).toLocaleDateString('es-PE')}`}</p>}
  {observed&&row?.observation&&<p className="validation">Observación del administrador: {row.observation}</p>}
  {submitted&&<p className="hint">Puedes corregir la información. Guarda los cambios y vuelve a enviar la solicitud para su revisión.</p>}
  <div className="registration-grid">
   <label>Nombres *<input aria-label="Nombres de registro" maxLength={120} value={form.given_names} onChange={e=>change('given_names',upper(e.target.value))} disabled={saving||loading}/></label>
   <label>Apellido paterno *<input aria-label="Apellido paterno de registro" maxLength={80} value={form.paternal_surname} onChange={e=>change('paternal_surname',upper(e.target.value))} disabled={saving||loading}/></label>
   <label>Apellido materno<input aria-label="Apellido materno de registro" maxLength={80} value={form.maternal_surname} onChange={e=>change('maternal_surname',upper(e.target.value))} disabled={saving||loading}/></label>
   <label>DNI *<input aria-label="DNI de registro" inputMode="numeric" maxLength={8} value={form.dni} onChange={e=>change('dni',e.target.value.replace(/\D/g,''))} disabled={saving||loading}/></label>
   <label>Departamento *<select aria-label="Departamento solicitado" value={form.requested_department_id} onChange={e=>change('requested_department_id',e.target.value)} disabled={saving||loading}><option value="">Seleccionar departamento activo</option>{deps.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
   <label>Sección *<select aria-label="Sección solicitada" value={form.requested_section_id} onChange={e=>change('requested_section_id',e.target.value)} disabled={saving||loading||!form.requested_department_id}><option value="">{form.requested_department_id?'Seleccionar sección':'Primero selecciona un departamento'}</option>{sections.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
   <label>Cargo o puesto *<input aria-label="Cargo solicitado" maxLength={150} value={form.job_title} onChange={e=>change('job_title',e.target.value)} disabled={saving||loading}/></label>
   <label>Código de personal (opcional)<input aria-label="Código declarado" maxLength={32} value={form.claimed_code} onChange={e=>change('claimed_code',upper(e.target.value))} disabled={saving||loading}/></label>
   <label>Rol solicitado *<select aria-label="Rol solicitado" value={form.requested_role} onChange={e=>change('requested_role',e.target.value as RegistrationInput['requested_role'])} disabled={saving||loading}><option value="supervisor">Supervisor</option><option value="jefe">Jefe de sección</option></select></label>
   <label className="wide">Comentarios para el administrador<textarea aria-label="Comentarios para el administrador" maxLength={500} value={form.comments} onChange={e=>change('comments',e.target.value)} placeholder="Indica información que facilite verificar tu identidad, departamento, cargo o código de trabajador." disabled={saving||loading}/></label>
  </div>
  <button className="btn light" onClick={()=>setMissingDepartment(v=>!v)} disabled={saving}>Mi departamento no aparece</button>
  {missingDepartment&&<div className="hint"><p>Indica en comentarios el departamento que falta. El aviso quedará en un borrador visible para el administrador; no asigna un área por texto libre.</p><button className="btn light" disabled={saving||loading} onClick={()=>void alertMissingDepartment()}>Avisar al administrador</button></div>}
  <p className="hint">El rol solicitado no concede acceso. Solo un administrador puede activar una ficha oficial verificada.</p>
  <div className="registration-actions"><button className="btn light" disabled={saving||loading} onClick={()=>void save(false)}>Guardar cambios</button><button className="btn primary" disabled={saving||loading} onClick={()=>void save(true)}>Enviar solicitud</button><button className="btn light" disabled={saving||loading} onClick={()=>{setForm(asInput(row));setError('');setNotice('Cambios no guardados descartados.')}}>Cancelar</button><button className="btn light" disabled={saving||loading} onClick={()=>void consult()}>Consultar estado</button></div>
 </section>;
}
