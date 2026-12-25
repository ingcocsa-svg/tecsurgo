import {useCallback,useEffect,useState} from 'react';
import type {Department,Profile} from './types';
import type {PersonnelInput} from './personnelImport';
import type {Personnel,PersonnelRequest} from './personnelApi';
import {approveRegistrationAtomic,listPersonnel,listPersonnelRequests,reviewPersonnelRequest,transferPersonnelAccount} from './personnelApi';
import {listManagedUsers,manageUser} from './userAdminApi';
import {getRegistrationSections,reviewRegistration} from './registrationApi';
import type {RegistrationRequest} from './registrationApi';

type Decision='approve'|'reject';
type Props={
 user:Profile;departments:Department[];registration:RegistrationRequest|null;
 onRegistrationUpdated:(request:RegistrationRequest)=>void;
 onDecision:(decision:Decision)=>Promise<void>;
 onProfileUpdated:(profile:Profile)=>Promise<void>;
};
const officialName=(p:Personnel)=>[p.given_names,p.paternal_surname,p.maternal_surname].filter(Boolean).join(' ');
const officialForm=(p:Personnel):PersonnelInput=>({personnel_code:p.personnel_code,given_names:p.given_names,paternal_surname:p.paternal_surname,maternal_surname:p.maternal_surname,job_title:p.job_title,authorized_role:p.authorized_role,department_id:p.department_id,section_id:p.section_id??null,authorized_email:p.authorized_email,employment_status:p.employment_status});
const normalize=(f:PersonnelInput):PersonnelInput=>({
 ...f,personnel_code:f.personnel_code.trim().toUpperCase(),given_names:f.given_names.trim().toLocaleUpperCase('es'),
 paternal_surname:f.paternal_surname.trim().toLocaleUpperCase('es'),maternal_surname:f.maternal_surname?.trim().toLocaleUpperCase('es')||null,
 job_title:f.job_title.trim(),authorized_email:f.authorized_email?.trim().toLowerCase()||null
});
const fromRegistration=(r:RegistrationRequest|null,email:string):PersonnelInput=>({
 personnel_code:r?.claimed_code||'',given_names:r?.given_names||'',paternal_surname:r?.paternal_surname||'',
 maternal_surname:r?.maternal_surname||null,job_title:r?.job_title||'',
 authorized_role:r?.requested_role||'supervisor',department_id:r?.requested_department_id||'',section_id:r?.requested_section_id||null,
 authorized_email:email||null,employment_status:'active'
});
function checkForm(f:PersonnelInput,departments:Department[],sections:{id:string;name:string}[]){
 const x=normalize(f);
 if(!/^[A-Z0-9][A-Z0-9_-]{1,31}$/.test(x.personnel_code))return 'Indica el código oficial del trabajador (2 a 32 caracteres).';
 if(!x.given_names||!x.paternal_surname||!x.job_title)return 'Completa nombres, apellido paterno y cargo.';
 if(!['jefe','supervisor'].includes(x.authorized_role))return 'Selecciona Supervisor o Jefe de sección.';
 if(!departments.some(d=>d.id===x.department_id&&d.active!==false))return 'Selecciona un departamento activo.';
 if(!sections.some(s=>s.id===x.section_id))return 'Selecciona una sección activa del departamento.';
 if(x.employment_status!=='active')return 'La ficha laboral debe estar activa para aprobar.';
 if(x.authorized_email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x.authorized_email))return 'Corrige el correo oficial.';
 return null;
}
function differences(r:RegistrationRequest|null,form:PersonnelInput,dni:string){
 if(!r)return ['El solicitante todavía no envió su formulario.'];
 const f=normalize(form),found:string[]=[];
 if(f.given_names!==r.given_names?.toLocaleUpperCase('es').trim()||f.paternal_surname!==r.paternal_surname?.toLocaleUpperCase('es').trim()||(f.maternal_surname||'')!==(r.maternal_surname?.toLocaleUpperCase('es').trim()||''))found.push('nombre o apellidos');
 if(f.department_id!==r.requested_department_id)found.push('departamento');
 if((f.section_id||'')!==(r.requested_section_id||''))found.push('sección');
 if(f.job_title!==r.job_title?.trim())found.push('cargo');
 if(f.authorized_role!==r.requested_role)found.push('rol');
 if(r.claimed_code&&f.personnel_code!==r.claimed_code)found.push('código declarado');
 if((r.dni||'')!==dni)found.push('DNI declarado');
 return found;
}
function registrationReadyForAdminReview(r:RegistrationRequest|null):r is RegistrationRequest{
 if(!r)return false;
 if(r.status==='submitted')return true;
 return r.status==='draft'&&Boolean(
  r.given_names?.trim()&&r.paternal_surname?.trim()&&/^\d{8}$/.test(r.dni||'')&&
  r.job_title?.trim()&&r.requested_department_id&&r.requested_section_id&&
  (r.requested_role==='supervisor'||r.requested_role==='jefe')
 );
}
function registrationReviewBlockMessage(r:RegistrationRequest|null){
 if(!r)return 'El usuario todavía no tiene un formulario de registro.';
 if(r.status==='observed')return 'La solicitud fue observada; el trabajador debe corregirla y volver a enviarla.';
 if(r.status==='draft')return 'El formulario está incompleto. Solicita al trabajador que complete nombres, DNI, cargo, departamento y sección.';
 return 'No hay una solicitud disponible para revisión administrativa.';
}
export default function PendingPersonnelReview({user,departments,registration,onRegistrationUpdated,onDecision}:Props){
 const [roster,setRoster]=useState<Personnel[]>([]);
 const [requests,setRequests]=useState<PersonnelRequest[]>([]);
 const [managedProfiles,setManagedProfiles]=useState<Profile[]>([]);
 const [transferCode,setTransferCode]=useState(''),[transferReason,setTransferReason]=useState(''),[transferConfirmed,setTransferConfirmed]=useState(false),[transferring,setTransferring]=useState(false),[transferError,setTransferError]=useState('');
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false);
 const [step,setStep]=useState<1|2|3>(1),[query,setQuery]=useState('');
 const [personId,setPersonId]=useState(''),[mode,setMode]=useState<'existing'|'new'>('new');
 const [form,setForm]=useState<PersonnelInput>(()=>fromRegistration(registration,user.email||''));
 const [dni,setDni]=useState(registration?.dni||user.dni||'');
 const [reason,setReason]=useState(''),[confirmed,setConfirmed]=useState(false),[availableSections,setAvailableSections]=useState<{id:string;name:string}[]>([]);
 const [error,setError]=useState(''),[notice,setNotice]=useState('');
 const refresh=useCallback(async()=>{
  const [people,links,profiles]=await Promise.all([listPersonnel(),listPersonnelRequests(),listManagedUsers()]);
  setRoster(people);setRequests(links);setManagedProfiles(profiles);
  return {people,links,profiles};
 },[]);
 useEffect(()=>{
  let live=true;setLoading(true);
  Promise.all([listPersonnel(),listPersonnelRequests(),listManagedUsers()]).then(([people,links,profiles])=>{
   if(!live)return;
   setRoster(people);setRequests(links);setManagedProfiles(profiles);
   const reserved=links.find(x=>x.auth_user_id===user.id&&x.status==='pending');
   const email=(reserved?.google_email||user.email||'').toLowerCase();
   const candidates=people.filter(p=>p.link_status!=='linked'&&!p.auth_user_id);
   const selected=candidates.find(p=>p.id===reserved?.candidate_personnel_id)
    ||candidates.find(p=>p.authorized_email?.toLowerCase()===email)
    ||(registration?.claimed_code?candidates.find(p=>p.personnel_code===registration.claimed_code):undefined);
   if(selected){setMode('existing');setPersonId(selected.id);setForm({...officialForm(selected),section_id:selected.section_id??registration?.requested_section_id??null});}
   else{setMode('new');setPersonId('');setForm(fromRegistration(registration,email));
    if(people.some(p=>p.link_status==='linked'&&p.authorized_email?.toLowerCase()===email))setError('El correo ya está asociado a una ficha vinculada. Revisa esa ficha antes de aprobar.');}
  }).catch(e=>{if(live)setError(e instanceof Error?e.message:'No se pudo cargar el Padrón maestro.');})
  .finally(()=>{if(live)setLoading(false)});
  return()=>{live=false};
 },[user.id,user.email,registration?.auth_user_id,registration?.requested_section_id]);
 useEffect(()=>{let live=true;setAvailableSections([]);if(form.department_id)getRegistrationSections(form.department_id).then(rows=>{if(live)setAvailableSections(rows)}).catch(e=>{if(live)setError(e instanceof Error?e.message:'No se pudieron consultar las secciones')});return()=>{live=false}},[form.department_id]);
 const request=requests.find(x=>x.auth_user_id===user.id&&x.status==='pending');
 const selected=mode==='existing'?roster.find(p=>p.id===personId):undefined;
 const dniOwner=registration?.dni?managedProfiles.find(p=>p.id!==user.id&&p.dni===registration.dni):undefined;
 const linkedPersonnel=dniOwner?roster.find(p=>p.auth_user_id===dniOwner.id&&p.link_status==='linked'):undefined;
 const transferEligible=Boolean(dniOwner?.active&&dniOwner.approval_status==='approved'&&linkedPersonnel?.employment_status==='active');
 useEffect(()=>{setTransferCode(linkedPersonnel?.personnel_code||'');setTransferReason('');setTransferConfirmed(false);setTransferError('')},[linkedPersonnel?.id]);
 const official=normalize(form);
 const selectedSectionName=availableSections.find(x=>x.id===form.section_id)?.name||'No seleccionada';
 const requestedSectionName=availableSections.find(x=>x.id===registration?.requested_section_id)?.name||'No disponible';
 const changes=selected?JSON.stringify(official)!==JSON.stringify(normalize(officialForm(selected))):false;
 const discrepancy=differences(registration,form,dni);
 const gmail=(request?.google_email||user.email||'').toLowerCase();
 const emailMismatch=official.authorized_email!==gmail;
 const adminDraftOverride=Boolean(registration?.status==='draft'&&registrationReadyForAdminReview(registration));
 const needsReason=changes||discrepancy.length>0||emailMismatch||adminDraftOverride;
 const options=roster.filter(p=>[p.personnel_code,officialName(p),p.authorized_email||''].join(' ').toLowerCase().includes(query.toLowerCase()));
 function setField<K extends keyof PersonnelInput>(key:K,value:PersonnelInput[K]){setForm(f=>({...f,[key]:value,...(key==='department_id'?{section_id:null}:{})}));setConfirmed(false);setError('');}
 function selectPerson(id:string){
  const p=roster.find(x=>x.id===id);if(!p)return;
  setMode('existing');setPersonId(id);setForm({...officialForm(p),section_id:p.section_id??registration?.requested_section_id??null});setConfirmed(false);setError('');
 }
 function newPerson(){
  setMode('new');setPersonId('');setForm(fromRegistration(registration,gmail));setConfirmed(false);setError('');
 }
 function advance(){
  setError('');
  if(step===1){
   if(!registrationReadyForAdminReview(registration)){setError(registrationReviewBlockMessage(registration));return;}
   const issue=checkForm(form,departments,availableSections);
   if(issue){setError(issue);return;}
   if(mode==='existing'&&!selected){setError('Elige una ficha del Padrón o crea una nueva.');return;}
   if(mode==='existing'&&(selected?.link_status==='linked'||selected?.auth_user_id)){setError('La ficha seleccionada ya está vinculada.');return;}
   if(mode==='existing'&&selected?.section_id&&selected.section_id!==registration.requested_section_id){setError('La ficha seleccionada pertenece a otra sección. Corrige primero su asignación en el Padrón maestro.');return;}
   if(dni&&!/^\d{8}$/.test(dni)){setError('El DNI debe contener exactamente 8 dígitos.');return;}
   setStep(2);return;
  }
  if(step===2){if(!confirmed){setError('Confirma que verificaste la identidad laboral y los datos oficiales.');return;}
   if(request?.candidate_personnel_id&&request.candidate_personnel_id!==personId){setError('Esta solicitud reservó otra ficha. Revísala antes de continuar.');return;}
   setStep(3);
  }
 }
 async function approve(){
  if(saving)return;
  setError('');
  if(!registrationReadyForAdminReview(registration)){setError(registrationReviewBlockMessage(registration));setStep(1);return;}
  if(dniOwner){setError('Este DNI ya pertenece a otra cuenta. Utiliza la opción Transferir ficha laboral antes de aprobar.');return;}
  if(!confirmed){setError('Confirma la identidad del trabajador.');setStep(2);return;}
  if(checkForm(form,departments,availableSections)){setError(checkForm(form,departments,availableSections)||'Revisa los datos oficiales.');setStep(1);return;}
  if(needsReason&&reason.trim().length<10){setError('Documenta el motivo o evidencia con al menos 10 caracteres.');return;}
  if(mode==='existing'&&!selected){setError('Selecciona una ficha oficial.');setStep(1);return;}
  if(mode==='existing'&&selected?.section_id&&selected.section_id!==registration.requested_section_id){setError('La ficha seleccionada pertenece a otra sección. Corrige primero su asignación en el Padrón maestro.');setStep(1);return;}
  setSaving(true);
  try{
   const result=await approveRegistrationAtomic({userId:user.id,profileRevision:user.revision??0,registrationRevision:registration.revision,
    personnelId:mode==='existing'?(selected?.id||null):null,personnelRevision:mode==='existing'?(selected?.revision??null):null,
    personnelData:official,dni,reason,identityConfirmed:confirmed});
   setNotice(`Usuario aprobado. Ficha ${result.personnel_code} vinculada correctamente.`);
   try{await onDecision('approve');}catch{setNotice('La aprobación se guardó en Supabase, pero la lista no se actualizó. Cierra y vuelve a abrir Administración.');}
  }catch(e){
  const msg = e instanceof Error ? e.message : 'No se pudo aprobar; no se guardaron cambios parciales.';
  if (msg.includes('dejó de estar pendiente') || msg.includes('fue modificada')) {
   await refresh();
   setNotice('Esta cuenta ya había sido aprobada o modificada. Actualiza la ventana.');
  } else {
   setError(msg);
  }
 }
  finally{setSaving(false);}
 }
 async function transferAccount(){
  if(transferring||saving||!registration||!dniOwner||!linkedPersonnel||!transferEligible)return;
  setTransferError('');
  if(!/^\d{8}$/.test(registration.dni||'')){setTransferError('La solicitud no contiene un DNI válido de 8 dígitos.');return;}
  if(!/^[A-Z0-9][A-Z0-9_-]{1,31}$/.test(transferCode.trim().toUpperCase())){setTransferError('Indica un código válido de 2 a 32 caracteres.');return;}
  if(transferReason.trim().length<10){setTransferError('Documenta la verificación con al menos 10 caracteres.');return;}
  if(!transferConfirmed){setTransferError('Confirma que verificaste la identidad mediante una fuente independiente.');return;}
  if(!window.confirm('¿Transferir la ficha '+linkedPersonnel.personnel_code+' de '+dniOwner.email+' a '+user.email+', deshabilitando la cuenta anterior y aprobando la nueva?'))return;
  setTransferring(true);
  try{
   await transferPersonnelAccount({
    newUserId:user.id,newProfileRevision:user.revision??0,oldUserId:dniOwner.id,oldProfileRevision:dniOwner.revision??0,
    personnelId:linkedPersonnel.id,personnelRevision:linkedPersonnel.revision,registrationRevision:registration.revision,
    dni:registration.dni||'',personnelCode:transferCode,reason:transferReason,identityVerified:transferConfirmed
   });
   setNotice('Ficha transferida y cuenta nueva aprobada. La cuenta anterior quedó deshabilitada y la operación quedó auditada.');
   try{await onDecision('approve')}catch{setNotice('La transferencia se completó en Supabase. Actualiza Administración para ver el nuevo estado.')}
  }catch(e){setTransferError(e instanceof Error?e.message:'No se pudo transferir la ficha. No se guardaron cambios parciales.')}
  finally{setTransferring(false)}
 }
 async function otherAction(action:'observe'|'reject'){
  if(saving)return;
  setError('');
  if(reason.trim().length<10){setError('Indica un motivo de al menos 10 caracteres.');setStep(3);return;}
  if(!window.confirm(action==='observe'?'¿Solicitar corrección al trabajador?':'¿Rechazar esta solicitud?'))return;
  setSaving(true);
  try{
   if(action==='observe'){
    if(!registration)throw new Error('La solicitud no existe.');
    const updated=await reviewRegistration(user.id,'observe',reason,registration.revision);
    onRegistrationUpdated(updated);setNotice('Corrección solicitada al trabajador.');setStep(1);
   }else{
    // El rechazo conserva la función de aprobación y su auditoría preexistentes.
    const pending=request||((await refresh()).links.find(r=>r.auth_user_id===user.id&&r.status==='pending'));
    if(pending)await reviewPersonnelRequest(pending.id,null,'reject',reason,false);
    else await manageUser(user,'reject',user.role,user.department_id,reason,user.full_name,user.dni||'');
    await onDecision('reject');
   }
  }catch(e){
  const msg = e instanceof Error ? e.message : 'No se pudo procesar la solicitud.';
  if (msg.includes('dejó de estar pendiente')) {
    await refresh();
    setNotice('Esta solicitud ya había sido procesada anteriormente.');
  } else {
    setError(msg);
  }
}
  finally{setSaving(false);}
 }
 return <section className="pending-personnel-review approval-wizard" aria-label="Revisión guiada de personal">
  {loading&&<p role="status">Consultando Google, padrón y solicitudes…</p>}
  {error&&<p role="alert" className="validation">{error}</p>}
  {notice&&<p role="status" className="success-banner">{notice}</p>}
  {dniOwner&&<section className="account-transfer-panel" aria-label="Transferir ficha laboral">
   <h3>El DNI ya está registrado en otra cuenta</h3>
   <p>El DNI <strong>{registration?.dni}</strong> pertenece a <strong>{dniOwner.email}</strong>. Para evitar un perfil duplicado, puedes transferir su ficha a la cuenta que estás revisando. La ficha adoptará el nombre completo de la solicitud verificada.</p>
   {linkedPersonnel&&<div className="account-transfer-summary">
    <p><strong>Nombre actual en padrón:</strong> {officialName(linkedPersonnel)}</p>
    <p><strong>Nombre de la solicitud:</strong> {[registration?.given_names,registration?.paternal_surname,registration?.maternal_surname].filter(Boolean).join(' ')}</p>
    <p><strong>Código actual:</strong> {linkedPersonnel.personnel_code}</p>
    <p><strong>Cuenta nueva:</strong> {user.email}</p>
    <p><strong>Estado:</strong> {transferEligible?'Lista para transferir con verificación administrativa':'La cuenta o la ficha no cumple las condiciones de transferencia.'}</p>
   </div>}
   {!linkedPersonnel&&<p className="validation">No se encontró una ficha activa vinculada a la cuenta anterior. No se habilitará una transferencia automática.</p>}
   {transferEligible&&<div className="account-transfer-fields">
    <label>Nuevo código de personal<input aria-label="Nuevo código de personal para transferencia" value={transferCode} maxLength={32} onChange={e=>setTransferCode(e.target.value.toUpperCase())} disabled={transferring}/></label>
    <label>Motivo y fuente de verificación<textarea aria-label="Motivo de transferencia de cuenta" value={transferReason} maxLength={500} onChange={e=>setTransferReason(e.target.value)} placeholder="Ej.: RR. HH. confirmó que ambas cuentas pertenecen al mismo trabajador." disabled={transferring}/></label>
    <label className="personnel-check"><input type="checkbox" checked={transferConfirmed} onChange={e=>setTransferConfirmed(e.target.checked)} disabled={transferring}/> Confirmo que verifiqué por una fuente laboral independiente que ambas cuentas corresponden a la misma persona.</label>
    {transferError&&<p role="alert" className="validation">{transferError}</p>}
    <button type="button" className="btn primary" disabled={transferring||saving||loading} onClick={()=>void transferAccount()}>{transferring?'Transfiriendo…':'Transferir ficha y aprobar cuenta'}</button>
   </div>}
  </section>}
  <div className="approval-steps" aria-label="Pasos de aprobación">
   {(['1. Datos','2. Identidad','3. Aprobar'] as const).map((title,index)=><div key={title} className={step===index+1?'is-active':step>index+1?'is-done':''}>{title}</div>)}
  </div>
  {step===1&&<>
   <div className="approval-description"><strong>Paso 1: revisa los datos</strong><p>El formulario se precarga desde la solicitud y busca coincidencias en el Padrón maestro. Corrige lo necesario; todavía no se guarda ningún cambio.</p>{registration?.status==='draft'&&registrationReadyForAdminReview(registration)&&<p className="hint">El formulario contiene los datos obligatorios. Puedes continuar con la revisión administrativa; al verificarlo, quedará registrado como enviado y auditado.</p>}</div>
   {registration&&<div className="approval-claim"><strong>Declaró:</strong> {[registration.given_names,registration.paternal_surname,registration.maternal_surname].filter(Boolean).join(' ')} · {departments.find(d=>d.id===registration.requested_department_id)?.name||'Sin departamento'} · {registration.requested_section_id?'Sección solicitada':'Sin sección'} · {registration.job_title||'Sin cargo'} <p>Sección solicitada: <strong>{requestedSectionName}</strong></p><p>Comentario: {registration.comments||'Sin observaciones'}</p></div>}
   <div className="personnel-search">
    <label>Buscar ficha existente<input aria-label="Buscar ficha del Padrón" placeholder="Nombre, código o correo" value={query} onChange={e=>setQuery(e.target.value)} disabled={loading||saving}/></label>
    <label>Ficha oficial<select aria-label="Ficha del Padrón" value={mode==='existing'?personId:''} disabled={loading||saving} onChange={e=>e.target.value?selectPerson(e.target.value):newPerson()}><option value="">Crear ficha nueva si no existe</option>{options.map(p=><option key={p.id} value={p.id}>{p.personnel_code} · {officialName(p)} · {p.link_status==='linked'?'Ya vinculada':p.authorized_email||'Sin correo'}</option>)}</select></label>
    {selected&&<p className="success-banner">Ficha detectada: <strong>{selected.personnel_code}</strong> ({selected.link_status==='unlinked'?'sin vincular':selected.link_status==='pending'?'reservada':'vinculada'}). No crees otra.</p>}
    <button type="button" className="btn light" disabled={loading||saving} onClick={newPerson}>Registrar ficha nueva únicamente si no existe</button>
   </div>
   <div className="personnel-form"><h3>{mode==='new'?'Nueva ficha oficial (se creará al aprobar)':'Datos de la ficha oficial seleccionada'}</h3>
    <label>Código oficial<input aria-label="Código de personal" value={form.personnel_code} onChange={e=>setField('personnel_code',e.target.value.toUpperCase())} disabled={saving}/></label>
    <label>Nombres<input aria-label="Nombres oficiales" value={form.given_names} onChange={e=>setField('given_names',e.target.value.toLocaleUpperCase('es'))} disabled={saving}/></label>
    <label>Apellido paterno<input aria-label="Apellido paterno" value={form.paternal_surname} onChange={e=>setField('paternal_surname',e.target.value.toLocaleUpperCase('es'))} disabled={saving}/></label>
    <label>Apellido materno<input aria-label="Apellido materno" value={form.maternal_surname||''} onChange={e=>setField('maternal_surname',e.target.value.toLocaleUpperCase('es'))} disabled={saving}/></label>
    <label>DNI (8 dígitos)<input aria-label="DNI de la solicitud" inputMode="numeric" maxLength={8} value={dni} onChange={e=>{setDni(e.target.value.replace(/\D/g,''));setConfirmed(false);}} disabled={saving}/></label>
    <label>Cargo<input aria-label="Cargo oficial" value={form.job_title} onChange={e=>setField('job_title',e.target.value)} disabled={saving}/></label>
    <label>Correo autorizado<input aria-label="Correo autorizado" type="email" value={form.authorized_email||''} onChange={e=>setField('authorized_email',e.target.value)} disabled={saving}/></label>
    <label>Rol autorizado<select aria-label="Rol de la ficha" value={form.authorized_role} onChange={e=>setField('authorized_role',e.target.value as PersonnelInput['authorized_role'])} disabled={saving}><option value="supervisor">Supervisor</option><option value="jefe">Jefe de sección</option></select></label>
    <label>Departamento oficial<select aria-label="Departamento de la ficha" value={form.department_id} onChange={e=>setField('department_id',e.target.value)} disabled={saving}><option value="">Seleccionar</option>{departments.filter(d=>d.active!==false).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
    <label>Sección oficial<select aria-label="Sección de la ficha" value={form.section_id||''} onChange={e=>setField('section_id',e.target.value||null)} disabled={saving||!availableSections.length}><option value="">Seleccionar sección</option>{availableSections.map(section=><option key={section.id} value={section.id}>{section.name}</option>)}</select></label>
   </div>
  </>}
  {step===2&&<div className="approval-description">
   <strong>Paso 2: confirma identidad y ficha</strong>
   <p><strong>Correo Google del perfil:</strong> {gmail||'No disponible'}.</p>
   <p>Supabase volverá a verificar la identidad Google y el correo durante la aprobación. No basta con el texto del correo mostrado.</p>
   <p><strong>Ficha:</strong> {mode==='existing'?`Se utilizará la ficha existente ${selected?.personnel_code||''}`:'Se creará una ficha oficial nueva'}.</p>
   {emailMismatch&&<p className="validation">El correo oficial no coincide con Google. Se necesita una comprobación independiente y documentar el motivo.</p>}
   {discrepancy.length>0&&<p className="validation">Diferencias respecto a lo declarado: {discrepancy.join(', ')}. Se requiere justificación.</p>}
   <label className="personnel-check"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={saving}/> He verificado por una fuente laboral autorizada que esta cuenta Google corresponde al trabajador y que la ficha oficial, departamento y sección son correctos.</label>
  </div>}
  {step===3&&<div className="approval-description">
   <strong>Paso 3: guardar y aprobar</strong>
   <p><strong>Trabajador:</strong> {[official.given_names,official.paternal_surname,official.maternal_surname].filter(Boolean).join(' ')}</p>
   <p><strong>Documento:</strong> {dni||'No declarado'} · <strong>Google:</strong> {gmail}</p>
   <p><strong>Código:</strong> {official.personnel_code} · <strong>Rol:</strong> {official.authorized_role==='jefe'?'Jefe de sección':'Supervisor'}</p>
   <p><strong>Departamento:</strong> {departments.find(d=>d.id===official.department_id)?.name||'No seleccionado'}</p>
   <p><strong>Sección:</strong> {selectedSectionName}</p>
   {!registration?.requested_section_id&&<p className="validation">La solicitud original no indicó sección. Se guardará la sección que seleccionaste ({selectedSectionName}) y quedará auditada. Documenta qué fuente confirmó esa asignación.</p>}
   <p><strong>Ficha:</strong> {mode==='existing'?'Se reutilizará la existente':'Se creará durante la aprobación'}</p>
   <p>Una única transacción de Supabase guardará los cambios, comprobará Google, vinculará la ficha, aprobará el perfil y registrará las auditorías. Si falla, se desharán todos los cambios.</p>
   {adminDraftOverride&&<p className="hint">Como el formulario está en borrador, la aprobación dejará constancia del envío administrativo. Indica el motivo y la fuente con que verificaste los datos.</p>}
   {(changes||discrepancy.length>0||emailMismatch)&&<p className="validation">Existen diferencias o correcciones: indica cómo las verificaste.</p>}
   <label className="field"><span>Motivo o evidencia {needsReason?'(obligatorio)':'(opcional)'}</span><textarea aria-label="Motivo o evidencia" value={reason} onChange={e=>setReason(e.target.value)} maxLength={1000} placeholder={registration?.requested_section_id?"Ej.: Revisé el padrón y confirmé departamento e identidad con la fuente oficial.":"Ej.: La jefatura confirmó la sección REDES mediante el padrón oficial."}/></label>
  </div>}
  <div className="approval-navigation">
   {step>1&&<button type="button" className="btn light" disabled={saving} onClick={()=>{setStep(step===3?2:1);setError('')}}>Anterior</button>}
   {step<3?<button type="button" className="btn primary" disabled={saving||loading} onClick={advance}>Siguiente</button>
    :<button type="button" className="btn primary" disabled={saving||loading||Boolean(dniOwner)} onClick={()=>void approve()}>{dniOwner?'Usa la transferencia de ficha':'Guardar y aprobar'}</button>}
  </div>
  <details className="approval-other-actions" open><summary>Otras decisiones: solicitar corrección o cerrar solicitud</summary>
   <p>Si la persona ya tiene una cuenta activa, rechaza esta solicitud como duplicada. Esto cierra únicamente la solicitud pendiente: no elimina la cuenta original, sus permisos ni sus registros. La decisión y el motivo quedan en el historial. Para continuar, escribe un motivo de al menos 10 caracteres.</p>
   <label className="field"><span>Motivo de la decisión</span><textarea aria-label="Motivo de observación o rechazo" maxLength={500} value={reason} onChange={e=>setReason(e.target.value)} disabled={saving} placeholder="Ej.: Solicitud duplicada: la persona ya tiene una cuenta activa. Se conserva la cuenta original y sus registros."/></label>
   <div className="user-review-actions">
    <button type="button" className="btn light" disabled={saving||loading} onClick={()=>void otherAction('observe')}>Solicitar corrección</button>
    <button type="button" className="btn light" disabled={saving||loading} onClick={()=>setReason('Solicitud duplicada: la persona ya tiene una cuenta activa. Se conserva la cuenta original y sus registros.')}>Usar motivo de duplicidad</button>
    <button type="button" className="btn danger" disabled={saving||loading} onClick={()=>void otherAction('reject')}>Rechazar solicitud</button>
   </div>
  </details>
 </section>;
}
