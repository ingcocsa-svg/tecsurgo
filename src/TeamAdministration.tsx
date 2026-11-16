import {userError} from './userMessages';
import {useCallback,useEffect,useMemo,useState} from 'react';
import type {Department,Profile} from './types';
import {
 closeTeamAssignment,createTeamAssignment,listTeamAssignmentAudit,listTeamAssignments,
 teamAssignmentAvailable,type TeamAssignment,type TeamAssignmentAudit
} from './teamAssignmentsApi';
import './personnel-administration.css';

type Props={profiles:Profile[];departments:Department[];demo:boolean};
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());

export default function TeamAdministration({profiles,departments,demo}:Props){
 const [available,setAvailable]=useState<boolean|null>(demo?false:null);
 const [assignments,setAssignments]=useState<TeamAssignment[]>([]);
 const [audit,setAudit]=useState<TeamAssignmentAudit[]>([]);
 const [supervisor,setSupervisor]=useState(''),[chief,setChief]=useState('');
 const [from,setFrom]=useState(today),[reason,setReason]=useState('');
 const [closing,setClosing]=useState<TeamAssignment|null>(null);
 const [until,setUntil]=useState(today),[closeReason,setCloseReason]=useState('');
 const [confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const refresh=useCallback(async()=>{
  setBusy(true);setError('');
  try{
   const [rows,events]=await Promise.all([listTeamAssignments(),listTeamAssignmentAudit()]);
   setAssignments(rows);setAudit(events);
  }catch(e){setError(e instanceof Error?e.message:'No se pudieron consultar los equipos.')}
  finally{setBusy(false)}
 },[]);
 useEffect(()=>{
  if(demo)return;
  let live=true;
  void teamAssignmentAvailable().then(enabled=>{
   if(!live)return;setAvailable(enabled);if(enabled)void refresh();
  }).catch(()=>{if(live)setAvailable(false)});
  return()=>{live=false};
 },[demo,refresh]);
 const eligible=useMemo(()=>profiles.filter(p=>p.active&&p.approval_status==='approved'&&p.department_id),[profiles]);
 const supervisors=eligible.filter(p=>p.role==='supervisor');
 const selectedSupervisor=supervisors.find(p=>p.id===supervisor);
 const chiefs=eligible.filter(p=>p.role==='jefe'&&p.department_id===selectedSupervisor?.department_id);
 const name=(id:string)=>profiles.find(p=>p.id===id)?.full_name||id;
 const dept=(id:string)=>departments.find(d=>d.id===id)?.name||'Departamento no disponible';
 async function create(){
  if(!confirm){setConfirm(true);return}
  if(busy)return;setBusy(true);setError('');
  try{
   await createTeamAssignment(supervisor,chief,from,reason.trim());
   setNotice('Registro guardado correctamente. La asignación ya está vigente.');setConfirm(false);setReason('');setSupervisor('');setChief('');
   await refresh();
  }catch(e){setError(e instanceof Error?e.message:'No se pudo asignar el equipo.')}
  finally{setBusy(false)}
 }
 async function close(){
  if(!closing||busy)return;setBusy(true);setError('');
  try{
   await closeTeamAssignment(closing,until,closeReason.trim());
   setNotice('Registro actualizado correctamente. La asignación quedó cerrada.');setClosing(null);setCloseReason('');await refresh();
  }catch(e){setError(e instanceof Error?e.message:'No se pudo cerrar la vigencia.')}
  finally{setBusy(false)}
 }
 if(demo)return <section className="personnel-admin"><h2>Equipos</h2><p className="hint">Las asignaciones requieren cuentas y fichas de personal verificadas.</p></section>;
 if(available===null)return <section className="personnel-admin"><h2>Equipos</h2><p role="status">Comprobando administración de equipos…</p></section>;
 if(!available)return <section className="personnel-admin"><h2>Equipos</h2><p className="hint">La gestión de equipos aún no está disponible.</p></section>;
 return <section className="personnel-admin" aria-label="Administración de equipos">
  <div className="personnel-admin-heading"><div><h2>Equipos supervisor–jefe</h2><p>Solo fichas vinculadas y cuentas aprobadas. Cada identidad se verifica antes de asignar.</p></div><button className="btn light" disabled={busy} onClick={()=>void refresh()}>Actualizar equipos</button></div>
  {error&&<p className="validation" role="alert">{userError(error,'No se pudo completar la operación. Inténtalo nuevamente.')}</p>}{notice&&<p className="success-banner" role="status">{notice}</p>}
  <div className="personnel-panel"><h3>Nueva asignación verificada</h3><div className="personnel-form">
   <label>Supervisor<select aria-label="Supervisor de equipo" value={supervisor} onChange={e=>{setSupervisor(e.target.value);setChief('');setConfirm(false)}}><option value="">Seleccionar cuenta</option>{supervisors.map(p=><option key={p.id} value={p.id}>{p.full_name} · {dept(p.department_id!)}</option>)}</select></label>
   <label>Jefe del mismo departamento<select aria-label="Jefe asignado" value={chief} onChange={e=>{setChief(e.target.value);setConfirm(false)}}><option value="">Seleccionar cuenta</option>{chiefs.map(p=><option key={p.id} value={p.id}>{p.full_name}</option>)}</select></label>
   <label>Inicio de vigencia<input aria-label="Inicio de vigencia" type="date" value={from} onChange={e=>{setFrom(e.target.value);setConfirm(false)}}/></label>
   <label>Evidencia de verificación<textarea aria-label="Evidencia de asignación" maxLength={1000} value={reason} onChange={e=>{setReason(e.target.value);setConfirm(false)}} placeholder="Referencia de autorización independiente del nombre"/></label>
   {confirm&&<p role="alert">Confirmar asignación de {name(supervisor)} a {name(chief)} desde {from}. Se comprobarán las fichas de personal y las asignaciones vigentes.</p>}
   <button className="btn primary" disabled={busy||!supervisor||!chief||!from||reason.trim().length<10} onClick={()=>void create()}>{confirm?'Confirmar asignación':'Revisar asignación'}</button>
  </div></div>
  <div className="personnel-panel"><h3>Vigencias</h3>{!assignments.length&&<p>No hay asignaciones verificadas.</p>}
   {assignments.map(a=><article className="personnel-row" key={a.id}><div><strong>{name(a.supervisor_id)} → {name(a.chief_id)}</strong><small>{dept(a.department_id)} · {a.valid_from} a {a.valid_until||'vigente'} · revisión {a.revision}</small></div>{!a.valid_until&&<button className="btn light" disabled={busy} onClick={()=>{setClosing(a);setUntil(today());setCloseReason('')}}>Cerrar vigencia</button>}</article>)}
  </div>
  <details className="personnel-panel"><summary>Auditoría de asignaciones</summary>{audit.map(a=><p key={a.id}>{a.changed_at} · {name(a.actor_id||'')} · {a.assignment_id} · {a.before_data?'cierre':'alta'}</p>)}</details>
  {closing&&<div className="overlay"><section className="personnel-dialog" role="dialog" aria-modal="true" aria-label="Cerrar asignación"><h2>Cerrar vigencia</h2><p>{name(closing.supervisor_id)} → {name(closing.chief_id)}</p><div className="personnel-form"><label>Último día de vigencia (exclusivo)<input type="date" aria-label="Fin de vigencia" value={until} min={closing.valid_from} onChange={e=>setUntil(e.target.value)}/></label><label>Motivo<textarea aria-label="Motivo de cierre de equipo" maxLength={1000} value={closeReason} onChange={e=>setCloseReason(e.target.value)}/></label></div><div className="personnel-actions"><button className="btn light" disabled={busy} onClick={()=>setClosing(null)}>Cancelar</button><button className="btn primary" disabled={busy||until<=closing.valid_from||closeReason.trim().length<10} onClick={()=>void close()}>Confirmar cierre</button></div></section></div>}
 </section>;
}
