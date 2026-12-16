import {useCallback,useEffect,useRef,useState} from 'react';
import {RefreshCw,Search,ShieldCheck,X} from 'lucide-react';
import type {Department,Profile,Role,UserAction,UserApprovalAudit} from './types';
import {roles} from './types';
import {actionLabels,approvalLabels,approvalStatus,canManageUsers,validateUserAction} from './userAdminPolicy';
import {listManagedUsers,listUserHistory,manageUser} from './userAdminApi';
import PendingPersonnelReview from './PendingPersonnelReview';
import UserPersonnelEditor from './UserPersonnelEditor';
import {listRegistrations} from './registrationApi';
import type {RegistrationRequest} from './registrationApi';
import './user-administration.css';
import {supabase} from './supabase';

function AssistantReviews({user,departments}:{user:Profile;departments:Department[]}){
 const [ids,setIds]=useState<string[]>([]),[busy,setBusy]=useState(true),[message,setMessage]=useState('');
 const [ready,setReady]=useState(false);
 useEffect(()=>{
  let live=true;
  if(supabase)void supabase.from('assistant_reviews').select('department_id').eq('assistant_id',user.id).then(({data,error})=>{
   if(!live)return;
   if(error)setMessage('No se pudieron leer los permisos. Vuelve a abrir el usuario.');
   else{setIds((data||[]).map(r=>String(r.department_id)));setReady(true)}
   setBusy(false);
  });
  return ()=>{live=false};
 },[user.id]);
 async function change(d:Department,remove:boolean){
  if(!supabase||busy||!ready)return;
  if(!window.confirm((remove?'Retirar':'Conceder')+' permiso de observación en '+d.name+' para '+user.full_name+'? El cambio se guarda de inmediato.'))return;
  setBusy(true);
  try{
   const q=supabase.from('assistant_reviews');
   const {data,error}=await (remove?q.delete().eq('assistant_id',user.id).eq('department_id',d.id):q.insert({assistant_id:user.id,department_id:d.id})).select('department_id').single();
   if(error||!data)throw new Error();
   setIds(prev=>remove?prev.filter(id=>id!==d.id):[...prev,d.id]);
   setMessage('Permisos guardados. El asistente debe actualizar la página.');
  }catch{setMessage('No se confirmó el cambio. Vuelve a abrir el usuario.');setReady(false)}
  finally{setBusy(false)}
 }
 return <section className="user-approval-history"><h3>Departamentos de apoyo</h3>
 <p>Permite ver y observar envíos de Tareo, Salidas y Acompañamiento. No permite aprobar. El departamento principal siempre conserva la consulta.</p>
 {departments.filter(d=>d.active!==false||ids.includes(d.id)).map(d=><label key={d.id} style={{display:'flex',gap:10,padding:'7px 0',alignItems:'center'}}><input style={{width:18,height:18}} type="checkbox" checked={ids.includes(d.id)} disabled={busy||!ready} onChange={()=>void change(d,ids.includes(d.id))}/>{d.name}{d.id===user.department_id?' (principal)':''}</label>)}
 <p role="status">{busy?'Consultando permisos…':message}</p></section>
}

type Props={currentUser:Profile;departments:Department[];demo:boolean;personnelEnabled:boolean;initialUsers:Profile[];onUsersLoaded:(users:Profile[])=>void;onAccessCheck:()=>void};
const dateText=(value?:string|null)=>value?new Intl.DateTimeFormat('es-PE',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Lima'}).format(new Date(value)):'No disponible';

export default function UserAdministration({currentUser,departments,demo,personnelEnabled,initialUsers,onUsersLoaded,onAccessCheck}:Props){
 const [users,setUsers]=useState<Profile[]>(demo?initialUsers:[]),[loading,setLoading]=useState(false),[saving,setSaving]=useState(false);
 const [error,setError]=useState(''),[notice,setNotice]=useState(''),[search,setSearch]=useState(''),[filter,setFilter]=useState('pending'),[departmentFilter,setDepartmentFilter]=useState('');
 const [selected,setSelected]=useState<Profile|null>(null),[role,setRole]=useState<Role>('supervisor'),[department,setDepartment]=useState(''),[reason,setReason]=useState('');
 const [fullName,setFullName]=useState(''),[dni,setDni]=useState('');
 const [confirmation,setConfirmation]=useState<UserAction|null>(null),[history,setHistory]=useState<UserApprovalAudit[]>([]),[historyLoading,setHistoryLoading]=useState(false),[historyError,setHistoryError]=useState(''),[hasMoreHistory,setHasMoreHistory]=useState(false);
 const [demoAudit,setDemoAudit]=useState<UserApprovalAudit[]>([]);
 const [registrations,setRegistrations]=useState<RegistrationRequest[]>([]);
 const historyVersion=useRef(0),mounted=useRef(true),fetchVersion=useRef(0);
 const authorized=canManageUsers(currentUser);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;historyVersion.current++;fetchVersion.current++}},[]);
 const refresh=useCallback(async()=>{
  if(!authorized||demo)return;
  const version=++fetchVersion.current;setLoading(true);setError('');
  try{const [rows,declared]=await Promise.all([listManagedUsers(),personnelEnabled?listRegistrations():Promise.resolve([])]);if(!mounted.current||version!==fetchVersion.current)return;setUsers(rows);setRegistrations(declared);onUsersLoaded(rows)}
  catch(e){if(mounted.current&&version===fetchVersion.current)setError(e instanceof Error?e.message:'No se pudo cargar la lista.')}
  finally{if(mounted.current&&version===fetchVersion.current)setLoading(false)}
 },[authorized,demo,onUsersLoaded,personnelEnabled]);
 useEffect(()=>{void refresh()},[refresh]);
 async function showHistory(target:Profile,append=false){
  const version=++historyVersion.current;setHistoryError('');setHistoryLoading(true);
  try{
   const rows=demo?demoAudit.filter(x=>x.target_id===target.id):await listUserHistory(target.id,append?history.length:0);
   if(!mounted.current||version!==historyVersion.current)return;
   setHistory(old=>append?[...old,...rows]:rows);setHasMoreHistory(!demo&&rows.length===50);
  }catch(e){if(mounted.current&&version===historyVersion.current)setHistoryError(e instanceof Error?e.message:'No se pudo consultar el historial.')}
  finally{if(mounted.current&&version===historyVersion.current)setHistoryLoading(false)}
 }
 function openUser(user:Profile){setSelected(user);setRole(user.role);setDepartment(user.department_id||'');setFullName(user.full_name);setDni(user.dni||'');setReason('');setConfirmation(null);setError('');setHistory([]);setHasMoreHistory(false);void showHistory(user)}
 function closeUser(){if(saving)return;historyVersion.current++;setSelected(null);setConfirmation(null);setHistory([]);setHistoryError('')}
 async function personnelDecision(decision:'approve'|'reject'){
  if(!selected)return;
  const rows=await listManagedUsers();
  const updated=rows.find(row=>row.id===selected.id);
  if(!updated)throw new Error('La decisión se guardó, pero no se pudo releer el usuario. Actualiza la lista.');
  setUsers(rows);onUsersLoaded(rows);setSelected(updated);setRole(updated.role);setDepartment(updated.department_id||'');setFullName(updated.full_name);setDni(updated.dni||'');
  setNotice(`${decision==='approve'?'Aprobación':'Rechazo'} registrado: ${approvalLabels[approvalStatus(updated)]}.`);
  await showHistory(updated);onAccessCheck();
 }
 async function personnelProfileUpdated(updated:Profile){
  const next=users.map(row=>row.id===updated.id?updated:row);
  setUsers(next);onUsersLoaded(next);setSelected(updated);setRole(updated.role);setDepartment(updated.department_id||'');setFullName(updated.full_name);setDni(updated.dni||'');await showHistory(updated);
 }
 function registrationUpdated(updated:RegistrationRequest){setRegistrations(old=>[updated,...old.filter(row=>row.auth_user_id!==updated.auth_user_id)])}
 function requestAction(action:UserAction){if(!selected)return;const problem=validateUserAction(currentUser,selected,action,role,department||null,reason);if(problem){setError(problem);return}if((action==='approve'||action==='update')&&(!fullName.trim()||(dni&&!/^\d{8}$/.test(dni)))){setError('Indica el nombre y, si corresponde, un DNI de 8 dígitos.');return}setError('');setConfirmation(action)}
 async function confirmAction(){
  if(!selected||!confirmation||saving)return;
  const problem=validateUserAction(currentUser,selected,confirmation,role,department||null,reason);if(problem){setError(problem);return}
  const action=confirmation;setSaving(true);setError('');
  try{
   let saved:Profile;
   if(demo){
    const now=new Date().toISOString();
    saved={...selected,full_name:action==='update'||action==='approve'?fullName.trim():selected.full_name,dni:action==='update'||action==='approve'?dni||null:selected.dni,role:action==='update'||action==='approve'?role:selected.role,department_id:action==='update'||action==='approve'?department||null:selected.department_id,active:action==='approve'||action==='update',approval_status:action==='reject'?'rejected':action==='disable'?'disabled':'approved',approved_at:action==='approve'?now:selected.approved_at,approved_by:action==='approve'?currentUser.id:selected.approved_by,revision:(selected.revision||0)+1};
    const event:UserApprovalAudit={id:crypto.randomUUID(),target_id:selected.id,actor_id:currentUser.id,actor_name:currentUser.full_name,actor_email:currentUser.email,target_name:selected.full_name,target_email:selected.email,action,changed_at:now,reason:reason.trim()||null,previous_data:{role:selected.role,active:selected.active,department_id:selected.department_id,approval_status:approvalStatus(selected)},new_data:{role:saved.role,active:saved.active,department_id:saved.department_id,approval_status:saved.approval_status}};
    setDemoAudit(old=>[event,...old]);
   }else saved=await manageUser(selected,action,role,department||null,reason,fullName,dni);
   if(!mounted.current)return;
   const next=users.map(p=>p.id===saved.id?saved:p);setUsers(next);onUsersLoaded(next);const recovered=action==='approve'&&approvalStatus(selected)==='rejected';setNotice(`${recovered?'Cuenta recuperada y aprobada':actionLabels[action]}: cambio confirmado${demo?' en demostración local':''}.`);setConfirmation(null);setSelected(null);historyVersion.current++;onAccessCheck();
  }catch(e){if(mounted.current)setError(e instanceof Error?e.message:'No se pudo guardar el cambio.')}
  finally{if(mounted.current)setSaving(false)}
 }
 if(!authorized)return <div role="alert" className="validation">Acceso reservado a administradores activos.</div>;
 const registrationFor=(id:string)=>registrations.find(row=>row.auth_user_id===id);
 const counts={pending:0,observed:0,approved:0,rejected:0,disabled:0};users.forEach(p=>{counts[approvalStatus(p)]++;if(approvalStatus(p)==='pending'&&registrationFor(p.id)?.status==='observed')counts.observed++});
 const userDni=(p:Profile)=>p.dni||registrationFor(p.id)?.dni||null;
 const userDepartment=(p:Profile)=>p.department_id||registrationFor(p.id)?.requested_department_id||null;
 const userRegistrationDate=(p:Profile)=>registrationFor(p.id)?.created_at||p.created_at;
 const approvalDate=(p:Profile)=>approvalStatus(p)==='pending'?'Pendiente':dateText(p.approved_at);
 const visible=users.filter(p=>(filter==='all'||(filter==='observed'?approvalStatus(p)==='pending'&&registrationFor(p.id)?.status==='observed':approvalStatus(p)===filter))&&(!departmentFilter||userDepartment(p)===departmentFilter)&&[p.full_name,p.email,userDni(p),registrationFor(p.id)?.claimed_code,registrationFor(p.id)?.given_names,registrationFor(p.id)?.paternal_surname,departments.find(d=>d.id===userDepartment(p))?.name,roles[p.role]].join(' ').toLocaleLowerCase('es').includes(search.toLocaleLowerCase('es')));
 const departmentName=(id:string|null)=>departments.find(d=>d.id===id)?.name||'Sin asignar';
 const assignableDepartments=departments.filter(d=>d.active!==false);
 const selectedStatus=selected?approvalStatus(selected):'pending';
 const integratedPersonnel=Boolean(personnelEnabled&&!demo&&selected&&selected.role!=='admin'&&selectedStatus!=='pending');
 const self=selected?.id===currentUser.id;
 const isLastAdmin=Boolean(selected?.role==='admin'&&selected.active&&users.filter(p=>p.active&&p.role==='admin').length<=1);
 const userDetails=(p:Profile)=><><strong>{p.full_name||'Sin nombre'}</strong><span className="user-email">{p.email||'Sin correo'}</span></>;
 const buttons=(p:Profile)=><button className="btn light" onClick={()=>openUser(p)}>Revisar usuario</button>;
 return <section className="user-admin" aria-label="Administración de usuarios">
  {!assignableDepartments.length&&<p className="hint">Crea o activa un departamento antes de aprobar solicitudes.</p>}
  <div className="user-admin-summary" aria-live="polite"><ShieldCheck size={21}/><div><strong>{counts.pending} solicitudes pendientes</strong><p>Revisa la identidad y el área antes de habilitar el acceso.</p></div><button className="btn light" onClick={()=>{closeUser();void refresh();onAccessCheck()}} disabled={loading||saving||demo}><RefreshCw size={15}/>Actualizar</button></div>
  {demo&&<p className="hint">Demostración local: estas decisiones no se envían a Supabase.</p>}
  {notice&&<div className="success-banner" role="status">{notice}<button aria-label="Cerrar aviso" onClick={()=>setNotice('')}><X size={16}/></button></div>}
  {error&&<p className="validation" role="alert">{error}</p>}
  <div className="user-admin-tabs" role="group" aria-label="Estado de usuarios">{(['pending','observed','approved','disabled','rejected','all'] as const).map(status=><button key={status} className={filter===status?'selected':''} aria-pressed={filter===status} onClick={()=>setFilter(status)}>{status==='all'?'Todos':status==='observed'?'Observadas':approvalLabels[status]} <span>{status==='all'?users.length:counts[status]}</span></button>)}</div>
  <div className="user-admin-filters"><label><Search size={17}/><input aria-label="Buscar usuarios" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Nombre, correo, DNI o código"/></label><select aria-label="Filtrar departamento" value={departmentFilter} onChange={e=>setDepartmentFilter(e.target.value)}><option value="">Todos los departamentos</option>{departments.map(d=><option value={d.id} key={d.id}>{d.name}</option>)}</select></div>
  {loading&&<p role="status">Cargando usuarios…</p>}
  <div className="user-admin-table"><table><caption>Solicitudes y cuentas de TecsurGo</caption><thead><tr><th>Nombre y correo</th><th>DNI</th><th>Departamento</th><th>Rol</th><th>Estado</th><th>Registro</th><th>Aprobación</th><th>Acciones</th></tr></thead><tbody>{visible.map(p=><tr key={p.id}><td>{userDetails(p)}</td><td>{userDni(p)||'—'}</td><td>{departmentName(userDepartment(p))}</td><td>{roles[p.role]}</td><td><span className={'user-status '+approvalStatus(p)}>{approvalLabels[approvalStatus(p)]}</span></td><td>{dateText(userRegistrationDate(p))}</td><td>{approvalDate(p)}</td><td>{buttons(p)}</td></tr>)}</tbody></table></div>
  <div className="user-admin-cards">{visible.map(p=><article key={p.id} className="user-admin-card"><header><div>{userDetails(p)}</div><span className={'user-status '+approvalStatus(p)}>{approvalLabels[approvalStatus(p)]}</span></header><dl><div><dt>DNI</dt><dd>{userDni(p)||'No registrado'}</dd></div><div><dt>Departamento</dt><dd>{departmentName(userDepartment(p))}</dd></div><div><dt>Rol</dt><dd>{roles[p.role]}</dd></div><div><dt>Registro</dt><dd>{dateText(userRegistrationDate(p))}</dd></div><div><dt>Aprobación</dt><dd>{approvalDate(p)}</dd></div></dl>{buttons(p)}</article>)}</div>
  {!loading&&!visible.length&&<p className="empty">No hay usuarios para estos filtros.</p>}
  {selected&&<div className="overlay"><section className="user-review-dialog" role="dialog" aria-modal="true" aria-labelledby="user-review-title"><div className="modal-title"><h2 id="user-review-title">Revisar usuario</h2><button className="icon-button" aria-label="Cerrar revisión" disabled={saving} onClick={closeUser}><X/></button></div><strong>{selected.full_name||'Sin nombre'}</strong><p className="user-email">{selected.email||'Sin correo'}</p><p>DNI: {userDni(selected)||'No registrado'} · {approvalLabels[selectedStatus]}</p><p className="user-review-dates">Registro: {dateText(userRegistrationDate(selected))}<br/>Aprobación: {approvalDate(selected)}</p>{registrationFor(selected.id)&&<p>Nombre declarado: {[registrationFor(selected.id)?.given_names,registrationFor(selected.id)?.paternal_surname,registrationFor(selected.id)?.maternal_surname].filter(Boolean).join(' ')||'Sin nombre declarado'} · Formulario: {registrationFor(selected.id)?.status==='draft'?'Borrador':registrationFor(selected.id)?.status==='submitted'?'Enviado':'Observado'}</p>}
   {self&&<p className="hint">Tu propio acceso es de solo lectura.</p>}{isLastAdmin&&<p className="hint">Esta cuenta es el último administrador activo y no puede desactivarse.</p>}
   {!integratedPersonnel&&!(personnelEnabled&&selectedStatus==='pending'&&selected.role!=='admin'&&!demo)&&<><label className="field"><span>Nombre</span><input aria-label="Nombre del usuario" maxLength={200} value={fullName} onChange={e=>setFullName(e.target.value)} disabled={self||saving||(personnelEnabled&&!demo)}/></label>
   <label className="field"><span>DNI (identificación, no contraseña)</span><input aria-label="DNI del usuario" inputMode="numeric" maxLength={8} value={dni} onChange={e=>setDni(e.target.value.replace(/\D/g,''))} disabled={self||saving||(personnelEnabled&&!demo)}/></label>
   <label className="field"><span>Rol asignado</span>{selected.role==='admin'?<input value="Administrador" readOnly/>:<select aria-label="Rol asignado" value={role} onChange={e=>setRole(e.target.value as Role)} disabled={self||saving||(personnelEnabled&&!demo)}><><option value="supervisor">Supervisor</option><option value="jefe">Jefe de sección</option><option value="asistente_operativo">Asistente operativo</option></></select>}</label>
   <label className="field"><span>Departamento asignado</span><select aria-label="Departamento asignado" value={department} onChange={e=>setDepartment(e.target.value)} disabled={self||saving||(personnelEnabled&&!demo)}><option value="">Seleccionar departamento</option>{department&&!assignableDepartments.some(d=>d.id===department)&&<option value={department} disabled>{departmentName(department)} (inactivo)</option>}{assignableDepartments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
   <label className="field"><span>Motivo de la decisión</span><textarea aria-label="Motivo de la decisión" maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)} disabled={self||saving} placeholder="Obligatorio para rechazar o desactivar"/></label></>}
   {error&&<p className="validation" role="alert">{error}</p>}
   {!demo&&selected.active&&selectedStatus==='approved'&&selected.role==='asistente_operativo'&&<AssistantReviews key={`reviews-${selected.id}`} user={selected} departments={departments}/>}
   {integratedPersonnel&&<UserPersonnelEditor key={`personnel-${selected.id}`} user={selected} departments={departments} onProfileUpdated={personnelProfileUpdated} onAccessCheck={onAccessCheck}/>}
   {personnelEnabled&&selected.role!=='admin'&&selectedStatus==='pending'&&!demo&&<PendingPersonnelReview key={`pending-${selected.id}`} user={selected} departments={departments} registration={registrationFor(selected.id)||null} onRegistrationUpdated={registrationUpdated} onDecision={personnelDecision} onProfileUpdated={personnelProfileUpdated}/>}

   {!integratedPersonnel&&!self&&!confirmation&&<div className="user-review-actions">{selectedStatus!=='approved'&&(!personnelEnabled||selectedStatus==='disabled')&&<button className="btn primary" disabled={saving} onClick={()=>requestAction('approve')}>{selectedStatus==='disabled'?'Reactivar acceso':selectedStatus==='rejected'?'Recuperar y aprobar':'Aprobar solicitud'}</button>}{selectedStatus==='pending'&&(!personnelEnabled||demo)&&<button className="btn danger" disabled={saving||selected.role==='admin'} onClick={()=>requestAction('reject')}>Rechazar solicitud</button>}{selectedStatus==='approved'&&<>{!personnelEnabled&&<button className="btn primary" disabled={saving} onClick={()=>requestAction('update')}>Guardar permisos</button>}<button className="btn danger" disabled={saving||isLastAdmin} onClick={()=>requestAction('disable')}>Desactivar acceso</button></>}</div>}
   {confirmation&&<div className="user-confirmation" role="alertdialog" aria-labelledby="user-confirm-title"><h3 id="user-confirm-title">Confirmar: {actionLabels[confirmation]}</h3><p>Usuario: <strong>{selected.email||selected.full_name}</strong></p><p>{confirmation==='reject'||confirmation==='disable'?'Se impedirá el acceso a la información operativa.':`Nombre: ${fullName}. DNI: ${dni||'No registrado'}. Rol: ${roles[role]}. Departamento: ${departmentName(department||null)}.`}</p>{reason.trim()&&<p>Motivo: {reason.trim()}</p>}<div><button className="btn light" disabled={saving} onClick={()=>setConfirmation(null)}>Volver</button><button className="btn primary" disabled={saving} onClick={()=>void confirmAction()}>{saving?'Procesando…':'Confirmar decisión'}</button></div></div>}
   <section className="user-approval-history" aria-label="Historial de aprobaciones"><h3>Historial de aprobaciones</h3>{historyLoading&&<p role="status">Cargando historial…</p>}{historyError&&<p role="alert" className="validation">{historyError}</p>}{!historyLoading&&!historyError&&!history.length&&<p>No hay decisiones registradas para este usuario.</p>}{history.map(event=><article key={event.id}><strong>{event.action==='bootstrap'?'Activación inicial':actionLabels[event.action]}</strong><time dateTime={event.changed_at}>{dateText(event.changed_at)}</time><p>{event.actor_name} {event.actor_email&&`· ${event.actor_email}`}</p>{event.reason&&<p>{event.reason}</p>}<details><summary>Ver cambios</summary><pre>{JSON.stringify({antes:event.previous_data,después:event.new_data},null,2)}</pre></details></article>)}{hasMoreHistory&&<button className="btn light" disabled={historyLoading} onClick={()=>void showHistory(selected,true)}>Cargar más historial</button>}</section>
  </section></div>}
 </section>;
}
