import {useEffect,useMemo,useRef,useState} from 'react';
import type {Department,Profile,Role} from './types';
import type {PersonnelInput} from './personnelImport';
import type {OrganizationalSection,Personnel} from './personnelApi';
import {listOrganizationalSections,listPersonnel,saveUserPersonnelAtomic} from './personnelApi';
import {listManagedUsers} from './userAdminApi';

type Props={user:Profile;departments:Department[];onProfileUpdated:(profile:Profile)=>Promise<void>;onAccessCheck:()=>void};
const fromUser=(user:Profile):PersonnelInput=>({
 personnel_code:'',
 given_names:user.full_name||'',
 paternal_surname:'',
 maternal_surname:null,
 job_title:'',
 authorized_role:user.role==='jefe'?'jefe':user.role==='asistente_operativo'?'asistente_operativo':'supervisor',
 department_id:user.department_id||'',
 section_id:user.section_id||null,
 authorized_email:user.email||null,
 employment_status:'active'
});
const fromPersonnel=(person:Personnel):PersonnelInput=>({
 personnel_code:person.personnel_code,given_names:person.given_names,paternal_surname:person.paternal_surname,
 maternal_surname:person.maternal_surname,job_title:person.job_title,authorized_role:person.authorized_role,
 department_id:person.department_id,section_id:person.section_id??null,authorized_email:person.authorized_email,
 employment_status:person.employment_status
});
const normalize=(form:PersonnelInput):PersonnelInput=>({
 ...form,personnel_code:form.personnel_code.trim().toUpperCase(),given_names:form.given_names.trim().toLocaleUpperCase('es'),
 paternal_surname:form.paternal_surname.trim().toLocaleUpperCase('es'),maternal_surname:form.maternal_surname?.trim().toLocaleUpperCase('es')||null,
 job_title:form.job_title.trim(),authorized_email:form.authorized_email?.trim().toLowerCase()||null
});
const officialName=(person:Personnel)=>[person.given_names,person.paternal_surname,person.maternal_surname].filter(Boolean).join(' ');

export default function UserPersonnelEditor({user,departments,onProfileUpdated,onAccessCheck}:Props){
 const [roster,setRoster]=useState<Personnel[]>([]);
 const [sections,setSections]=useState<OrganizationalSection[]>([]);
 const [personId,setPersonId]=useState('');
 const [form,setForm]=useState<PersonnelInput>(()=>fromUser(user));
 const [accountRole,setAccountRole]=useState<Role>(user.role);
 const [dni,setDni]=useState(user.dni||'');
 const [reason,setReason]=useState('');
 const [identityVerified,setIdentityVerified]=useState(false);
 const [loading,setLoading]=useState(true),[loaded,setLoaded]=useState(false),[saving,setSaving]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState('');
 const [profileRevision,setProfileRevision]=useState(user.revision??0),[blockedByConflict,setBlockedByConflict]=useState(false),[refreshFailed,setRefreshFailed]=useState(false);
 const saveInFlight=useRef(false);
 useEffect(()=>{setProfileRevision(user.revision??0)},[user.revision]);
 const rejected=user.approval_status==='rejected'||user.approval_status==='disabled'||(!user.active&&user.approval_status!=='pending');
 const recoveryLabel=user.approval_status==='disabled'?'Guardar y reactivar acceso':'Guardar y recuperar cuenta';
 const isLinked=roster.some(person=>person.id===personId&&person.auth_user_id===user.id);
 const selected=roster.find(person=>person.id===personId)||null;
 const available=useMemo(()=>roster.filter(person=>person.link_status==='unlinked'&&person.employment_status==='active'),[roster]);
 const availableDepartments=departments.filter(department=>department.active!==false);
 const availableSections=sections.filter(section=>section.active&&section.department_id===form.department_id);
 const needsIdentity=Boolean(rejected||!isLinked);
 useEffect(()=>{
  let live=true;
  setLoading(true);setError('');
  Promise.all([listPersonnel(),listOrganizationalSections().catch(()=>[])]).then(([people,sectionRows])=>{
   if(!live)return;
   setRoster(people);setSections(sectionRows);setLoaded(true);
   const linked=people.find(person=>person.auth_user_id===user.id);
   const match=linked||people.find(person=>person.link_status==='unlinked'&&person.employment_status==='active'&&person.authorized_email?.toLowerCase()===user.email?.toLowerCase());
   if(match){setPersonId(match.id);setForm(fromPersonnel(match));setAccountRole(match.auth_user_id===user.id?user.role:match.authorized_role)}
   else{setPersonId('');setForm(fromUser(user));setAccountRole(user.role)}
  }).catch(e=>{if(live)setError(e instanceof Error?e.message:'No se pudo cargar el Padrón maestro.')})
  .finally(()=>{if(live)setLoading(false)});
  return()=>{live=false};
 },[user.id,user.email]);
 function change<K extends keyof PersonnelInput>(key:K,value:PersonnelInput[K]){
  setForm(old=>({...old,[key]:value,...(key==='department_id'?{section_id:null}:{}),...(key==='authorized_role'&&value==='asistente_operativo'?{section_id:null}:{})}));
  setIdentityVerified(false);setError('');if(!refreshFailed)setBlockedByConflict(false);
 }
 function selectPerson(value:string){
  setPersonId(value);
  const person=roster.find(row=>row.id===value);
  setForm(person?fromPersonnel(person):fromUser(user));
  setAccountRole(person?(person.auth_user_id===user.id?user.role:person.authorized_role):user.role);
  setIdentityVerified(false);setError('');if(!refreshFailed)setBlockedByConflict(false);
 }
 function changeAccountRole(value:Role){
  setAccountRole(value);
  if(value!=='admin')setForm(old=>({...old,authorized_role:value as PersonnelInput['authorized_role'],...(value==='asistente_operativo'?{section_id:null}:{})}));
  setIdentityVerified(false);setError('');if(!refreshFailed)setBlockedByConflict(false);
 }
 function validate(){
  const value=normalize(form);
  if(!/^[A-Z0-9][A-Z0-9_-]{1,31}$/.test(value.personnel_code))return 'Indica el código oficial (2 a 32 caracteres).';
  if(!value.given_names||value.given_names.length>120||!value.paternal_surname||value.paternal_surname.length>80||(value.maternal_surname||'').length>80)return 'Completa nombres y apellidos oficiales.';
  if(!value.job_title||value.job_title.length>150)return 'Indica el cargo oficial.';
  if(!['jefe','supervisor','asistente_operativo'].includes(value.authorized_role))return 'Selecciona un rol válido.';
  if(accountRole!=='admin'&&accountRole!==value.authorized_role)return 'El rol de la cuenta no coincide con el rol operativo de la ficha.';
  if(accountRole==='admin'&&value.employment_status!=='active')return 'La ficha debe estar laboralmente activa para asignar el rol Administrador.';
  if(!availableDepartments.some(department=>department.id===value.department_id))return 'Selecciona un departamento activo.';
  if(value.section_id&&!sections.some(section=>section.id===value.section_id&&section.active&&section.department_id===value.department_id))return 'La sección debe estar activa y pertenecer al departamento.';
  if(value.authorized_role==='asistente_operativo'&&value.section_id)return 'El asistente operativo no utiliza una sección.';
  if((rejected||!isLinked)&&value.employment_status!=='active')return 'La ficha debe estar laboralmente activa para vincular o recuperar el acceso.';
  if(value.authorized_email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.authorized_email))return 'Corrige el correo autorizado.';
  if(dni&&!/^\d{8}$/.test(dni))return 'El DNI debe contener exactamente 8 dígitos.';
  if(reason.trim().length<10)return 'Documenta la verificación o corrección con al menos 10 caracteres.';
  if(needsIdentity&&!identityVerified)return 'Confirma que verificaste la identidad mediante una fuente independiente.';
  return null;
 }
 async function save(){
  if(saveInFlight.current||saving||loading||blockedByConflict)return;
  const issue=validate();if(issue){setError(issue);return}
  saveInFlight.current=true;setSaving(true);setError('');setNotice('');
  try{
   const action=rejected?'approve':'save';
   const result=await saveUserPersonnelAtomic({
    userId:user.id,profileRevision,personnelId:personId||null,personnelRevision:selected?.revision??null,personnelData:normalize(form),
    accountRole,dni,reason,identityVerified,action
   });
   setAccountRole(result.profile.role);
   setProfileRevision(result.profile.revision??profileRevision);
   await onProfileUpdated(result.profile);
   onAccessCheck();
   setBlockedByConflict(false);setRefreshFailed(false);
   setNotice(result.recovered?'Cuenta recuperada y aprobada. La identidad y el historial se conservaron.':'Cambios del usuario y del Padrón guardados correctamente.');
   const refreshed=await listPersonnel();setRoster(refreshed);
   const linked=refreshed.find(person=>person.auth_user_id===user.id);
   if(linked){setPersonId(linked.id);setForm(fromPersonnel(linked))}
  }catch(e){
   const message=e instanceof Error?e.message:'No se pudieron guardar los datos del usuario.';
   if(/(?:usuario|ficha) cambi[oó].*(?:revisi[oó]n|actualiza la lista)|actualiza la lista/i.test(message)){
    try{
     const [freshPeople,freshUsers]=await Promise.all([listPersonnel(),listManagedUsers()]);
     const freshUser=freshUsers.find(row=>row.id===user.id);
     if(!freshUser)throw new Error('El usuario ya no aparece en la administración. Cierra esta ventana y actualiza la lista.');
     const freshLinked=freshPeople.find(person=>person.auth_user_id===user.id);
     const freshSelected=freshLinked||freshPeople.find(person=>person.id===personId)||null;
     setRoster(freshPeople);setLoaded(true);setProfileRevision(freshUser.revision??0);
     if(freshSelected){setPersonId(freshSelected.id);setForm(fromPersonnel(freshSelected));setAccountRole(freshSelected.auth_user_id===freshUser.id?freshUser.role:freshSelected.authorized_role)}
     else{setPersonId('');setForm(fromUser(freshUser));setAccountRole(freshUser.role)}
     await onProfileUpdated(freshUser);
     setBlockedByConflict(true);setRefreshFailed(false);setError('');
     setNotice('Los datos habían cambiado en el servidor. Actualizamos la cuenta y la ficha oficial. Revisa los valores; si aún necesitas corregir algo, modifica el campo correspondiente antes de guardar nuevamente.');
    }catch{
     setBlockedByConflict(true);setRefreshFailed(true);
     setError(`${message}. No se pudo actualizar la ficha automáticamente. Cierra esta ventana y vuelve a abrirla antes de reintentar.`);
    }
   }else setError(message);
  }
  finally{saveInFlight.current=false;setSaving(false)}
 }
 return <section className="user-personnel-editor" aria-label="Datos de usuario y Padrón maestro">
  <div className="user-personnel-heading"><div><strong>Datos del usuario y ficha oficial</strong><p>Corrige la cuenta y el Padrón desde esta misma ventana. No se crea otra cuenta Google ni se trasladan registros históricos.</p></div><span className={'user-status '+(rejected?'rejected':'approved')}>{user.approval_status==='disabled'?'Desactivado':rejected?'Rechazado':'Cuenta activa'}</span></div>
  {loading&&<p role="status">Consultando ficha oficial…</p>}{!loading&&!loaded&&<button className="btn light" onClick={()=>window.location.reload()}>Actualizar ventana para volver a consultar el Padrón</button>}
  {error&&(!loaded||loading)&&<p role="alert" className="validation">{error}</p>}
  {notice&&<p role="status" className="success-banner">{notice}</p>}
  {!loading&&loaded&&<div className="personnel-form">
   <h3>Identificación</h3>
   <label>Código de personal<input aria-label="Código oficial del usuario" value={form.personnel_code} onChange={e=>change('personnel_code',e.target.value.toUpperCase())} disabled={saving}/></label>
   <label>Nombres<input aria-label="Nombres oficiales del usuario" value={form.given_names} onChange={e=>change('given_names',e.target.value.toLocaleUpperCase('es'))} disabled={saving}/></label>
   <label>Apellido paterno<input aria-label="Apellido paterno oficial del usuario" value={form.paternal_surname} onChange={e=>change('paternal_surname',e.target.value.toLocaleUpperCase('es'))} disabled={saving}/></label>
   <label>Apellido materno<input aria-label="Apellido materno oficial del usuario" value={form.maternal_surname||''} onChange={e=>change('maternal_surname',e.target.value.toLocaleUpperCase('es'))} disabled={saving}/></label>
   <label>DNI (8 dígitos)<input aria-label="DNI oficial del usuario" inputMode="numeric" maxLength={8} value={dni} onChange={e=>{setDni(e.target.value.replace(/\D/g,''));if(!refreshFailed)setBlockedByConflict(false)}} disabled={saving}/></label>
   <label>Correo autorizado<input aria-label="Correo autorizado del usuario" type="email" value={form.authorized_email||''} onChange={e=>change('authorized_email',e.target.value)} disabled={saving}/></label>
   <h3>Organización y cargo</h3>
   <label>Cargo<input aria-label="Cargo oficial del usuario" value={form.job_title} onChange={e=>change('job_title',e.target.value)} disabled={saving}/></label>
   <label>Rol de acceso<select aria-label="Rol de acceso del usuario" value={accountRole} onChange={e=>changeAccountRole(e.target.value as Role)} disabled={saving}><option value="admin">Administrador</option><option value="supervisor">Supervisor</option><option value="jefe">Jefe de sección</option><option value="asistente_operativo">Asistente operativo</option></select></label>
   {accountRole==='admin'&&<p className="hint">El rol Administrador otorga acceso global a todos los departamentos. Se conservarán la ficha laboral y el cargo; la cuenta dejará de ser elegible para nuevas asignaciones como supervisor o jefe mientras mantenga este rol.</p>}
   <label>Departamento<select aria-label="Departamento oficial del usuario" value={form.department_id} onChange={e=>change('department_id',e.target.value)} disabled={saving}><option value="">Seleccionar departamento</option>{departments.map(department=><option key={department.id} value={department.id} disabled={department.active===false}>{department.name}{department.active===false?' (inactivo)':''}</option>)}</select></label>
   {form.authorized_role!=='asistente_operativo'&&<label>Sección<select aria-label="Sección oficial del usuario" value={form.section_id||''} onChange={e=>change('section_id',e.target.value||null)} disabled={saving||!availableSections.length}><option value="">Sin sección</option>{availableSections.map(section=><option key={section.id} value={section.id}>{section.name}</option>)}{form.section_id&&!availableSections.some(section=>section.id===form.section_id)&&<option value={form.section_id} disabled>Sección actual no disponible</option>}</select></label>}
   <label>Estado laboral<select aria-label="Estado laboral oficial del usuario" value={form.employment_status} onChange={e=>change('employment_status',e.target.value as PersonnelInput['employment_status'])} disabled={saving}><option value="active">Activo</option><option value="inactive">Inactivo (desactiva el acceso)</option></select></label>
   {!selected&&<p className="hint">No hay una ficha oficial vinculada. Al guardar, se creará la ficha con estos datos y se vinculará a la misma cuenta.</p>}
   {selected&&selected.auth_user_id!==user.id&&<p className="hint">Se vinculará la ficha existente <strong>{selected.personnel_code}</strong>; revisa que los datos coincidan con la fuente laboral oficial.</p>}
  </div>}
  {!loading&&loaded&&<div className="personnel-form">
   <h3>Ficha del Padrón</h3>
   <label>Ficha oficial existente<select aria-label="Ficha oficial existente" value={personId} onChange={e=>selectPerson(e.target.value)} disabled={saving||Boolean(roster.some(person=>person.auth_user_id===user.id))}><option value="">Crear ficha nueva (solo si no existe una oficial)</option>{selected?.auth_user_id===user.id&&<option value={selected.id}>{selected.personnel_code} · {officialName(selected)} · Ficha vinculada</option>}{available.map(person=><option key={person.id} value={person.id}>{person.personnel_code} · {officialName(person)} · {person.authorized_email||'Sin correo'}</option>)}</select></label>
   <p className="hint">Si el selector no muestra fichas, puedes registrar la ficha oficial aquí. El código debe provenir del padrón laboral; no inventes uno.</p>
   <label>Justificación / fuente de verificación<textarea aria-label="Justificación de los cambios" value={reason} onChange={e=>{setReason(e.target.value);if(!refreshFailed)setBlockedByConflict(false)}} maxLength={1000} disabled={saving} placeholder="Ej.: Verificado contra el padrón oficial y confirmado por RR. HH."/></label>
   {needsIdentity&&<label className="personnel-check"><input type="checkbox" aria-label="Confirmo identidad independiente" checked={identityVerified} onChange={e=>{setIdentityVerified(e.target.checked);if(!refreshFailed)setBlockedByConflict(false)}} disabled={saving}/> Confirmo que verifiqué la identidad por una fuente independiente del nombre y del código.</label>}
   {error&&<p role="alert" className="validation">{error}</p>}
   {notice&&<p role="status" className="success-banner">{notice}</p>}
   <button className="btn primary" onClick={()=>void save()} disabled={saving||loading||blockedByConflict}>{blockedByConflict?(refreshFailed?'Cierra y vuelve a abrir la ficha':'Revisa los datos actualizados'):saving?'Guardando…':accountRole==='admin'?(rejected?'Recuperar y asignar Administrador':'Asignar rol Administrador'):rejected?recoveryLabel:form.employment_status==='inactive'?'Guardar y desactivar acceso':isLinked?'Guardar cambios':'Guardar y vincular cuenta'}</button>
  </div>}
 </section>;
}
