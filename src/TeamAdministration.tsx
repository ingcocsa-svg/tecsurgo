import {useCallback,useEffect,useMemo,useState} from 'react';
import type {Department,Profile} from './types';
import type {OrganizationalSection} from './personnelApi';
import {listOrganizationalSections,organizationalSectionsAvailable} from './personnelApi';
import type {AutoAssignmentResult,TeamAssignment,TeamAssignmentAudit} from './teamAssignmentsApi';
import {autoAssignUnambiguousTeams,closeTeamAssignment,createTeamAssignment,listTeamAssignmentAudit,listTeamAssignments,teamAssignmentAvailable} from './teamAssignmentsApi';
import './personnel-administration.css';

type Props={profiles:Profile[];departments:Department[];demo:boolean;onAccessCheck:()=>void};
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());

export default function TeamAdministration({profiles,departments,demo,onAccessCheck}:Props){
 const [available,setAvailable]=useState<boolean|null>(demo?false:null),[sectionsAvailable,setSectionsAvailable]=useState(false);
 const [assignments,setAssignments]=useState<TeamAssignment[]>([]),[audit,setAudit]=useState<TeamAssignmentAudit[]>([]),[sections,setSections]=useState<OrganizationalSection[]>([]);
 const [supervisor,setSupervisor]=useState(''),[chief,setChief]=useState(''),[from,setFrom]=useState(today()),[reason,setReason]=useState('');
 const [closing,setClosing]=useState<TeamAssignment|null>(null),[until,setUntil]=useState(today()),[closeReason,setCloseReason]=useState('');
 const [confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[autoBusy,setAutoBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [autoResult,setAutoResult]=useState<AutoAssignmentResult|null>(null);
 const refresh=useCallback(async()=>{
  setBusy(true);setError('');
  try{
   const [rows,events,sectionRows]=await Promise.all([listTeamAssignments(),listTeamAssignmentAudit(),listOrganizationalSections().catch(()=>[])]);
   setAssignments(rows);setAudit(events);setSections(sectionRows);
  }catch(e){setError(e instanceof Error?e.message:'No se pudieron consultar los equipos.')}
  finally{setBusy(false)}
 },[]);
 useEffect(()=>{
  if(demo)return;
  let live=true;
  void Promise.all([teamAssignmentAvailable(),organizationalSectionsAvailable()]).then(([teamEnabled,sectionEnabled])=>{
   if(!live)return;setAvailable(teamEnabled);setSectionsAvailable(sectionEnabled);if(teamEnabled)void refresh();
  }).catch(()=>{if(live){setAvailable(false);setSectionsAvailable(false)}});
  return()=>{live=false};
 },[demo,refresh]);
 const eligible=useMemo(()=>profiles.filter(p=>p.active&&p.approval_status==='approved'&&p.department_id),[profiles]);
 const supervisors=eligible.filter(p=>p.role==='supervisor');
 const selectedSupervisor=supervisors.find(p=>p.id===supervisor);
 const chiefs=eligible.filter(p=>p.role==='jefe'&&p.department_id===selectedSupervisor?.department_id&&(!sectionsAvailable||Boolean(p.section_id)));
 const selectedChief=chiefs.find(p=>p.id===chief);
 const activeAssignments=assignments.filter(a=>!a.valid_until);
 const assignedIds=new Set(activeAssignments.map(a=>a.supervisor_id));
 const unassigned=supervisors.filter(p=>!assignedIds.has(p.id));
 const unsectionedChiefs=eligible.filter(p=>p.role==='jefe'&&!p.section_id);
 const unsectionedSupervisors=supervisors.filter(p=>!p.section_id);
 const needsAutoAction=unassigned.length>0||unsectionedChiefs.length>0||unsectionedSupervisors.length>0;
 const unassignedByDepartment=departments.map(d=>({id:d.id,name:d.name,count:unassigned.filter(p=>p.department_id===d.id).length,unsectionedChiefs:unsectionedChiefs.filter(p=>p.department_id===d.id).length,unsectionedSupervisors:unsectionedSupervisors.filter(p=>p.department_id===d.id).length,sections:sections.filter(s=>s.department_id===d.id&&s.active).length})).filter(d=>d.count>0||d.unsectionedChiefs>0||d.unsectionedSupervisors>0);
 const name=(id:string)=>profiles.find(p=>p.id===id)?.full_name||id;
 const dept=(id:string)=>departments.find(d=>d.id===id)?.name||'Departamento no disponible';
 const sectionName=(id:string|null|undefined)=>sections.find(s=>s.id===id)?.name||'Sin sección';
 const mismatch=Boolean(selectedSupervisor?.section_id&&selectedChief?.section_id&&selectedSupervisor.section_id!==selectedChief.section_id);
 async function create(){
  if(!confirm){setConfirm(true);return}
  if(busy)return;
  if(sectionsAvailable&&!selectedChief?.section_id){setError('Asigna primero una sección al jefe desde Padrón maestro.');return}
  if(mismatch){setError('El supervisor ya pertenece a otra sección. La plataforma no permite mezclar secciones.');return}
  if(from>today()){setError('La asignación entra en vigor cuando comienza; no se permiten fechas futuras.');return}
  setBusy(true);setError('');
  try{
   await createTeamAssignment(supervisor,chief,from,reason.trim());
   setNotice('Asignación registrada. La sección del jefe se heredó automáticamente al supervisor y quedó auditada.');
   setConfirm(false);setReason('');setSupervisor('');setChief('');await refresh();onAccessCheck();
  }catch(e){setError(e instanceof Error?e.message:'No se pudo asignar el equipo.')}
  finally{setBusy(false)}
 }
 async function runAutoAssignment(){
  if(autoBusy)return;setAutoBusy(true);setError('');setAutoResult(null);
  try{
   const result=await autoAssignUnambiguousTeams();setAutoResult(result);
   setNotice('Autoasignación segura: '+result.assigned_count+' supervisores vinculados, '+result.sectioned_chiefs+' jefes y '+result.sectioned_supervisors+' supervisores asociados a sección.');
   await refresh();onAccessCheck();
  }catch(e){setError(e instanceof Error?e.message:'No se pudo ejecutar la autoasignación segura.')}
  finally{setAutoBusy(false)}
 }
 async function close(){
  if(!closing||busy)return;setBusy(true);setError('');
  try{
   await closeTeamAssignment(closing,until,closeReason.trim());
   setNotice('Vigencia cerrada; el historial y la sección anterior se conservan.');setClosing(null);setCloseReason('');await refresh();onAccessCheck();
  }catch(e){setError(e instanceof Error?e.message:'No se pudo cerrar la vigencia.')}
  finally{setBusy(false)}
 }
 if(demo)return <section className="personnel-admin"><h2>Equipos</h2><p className="hint">Las asignaciones requieren cuentas y fichas verificadas en Supabase.</p></section>;
 if(available===null)return <section className="personnel-admin"><h2>Equipos</h2><p role="status">Comprobando administración de equipos…</p></section>;
 if(!available)return <section className="personnel-admin"><h2>Equipos</h2><p className="hint">La migración de equipos aún no está activada.</p></section>;
 return <section className="personnel-admin" aria-label="Administración de equipos">
  <div className="personnel-admin-heading"><div><h2>Equipos por sección</h2><p>La distribución sigue gestionándose desde esta plataforma. Al asignar un supervisor, hereda la sección del jefe sin volver a distribuirlo manualmente en el padrón.</p></div><button className="btn light" disabled={busy} onClick={()=>void refresh()}>Actualizar equipos</button></div>
  {error&&<p className="validation" role="alert">{error}</p>}{notice&&<p className="success-banner" role="status">{notice}</p>}
  {!sectionsAvailable&&<p className="hint">La estructura de secciones todavía no está activada.</p>}
  {sectionsAvailable&&needsAutoAction&&<div className="personnel-panel"><div className="personnel-admin-heading"><div><h3>Secciones y asignaciones pendientes</h3><p>{unassigned.length} supervisores sin asignación · {unsectionedChiefs.length} jefes sin sección · {unsectionedSupervisors.length} supervisores sin sección.</p></div><button className="btn primary" disabled={autoBusy||busy} onClick={()=>void runAutoAssignment()}>{autoBusy?'Procesando…':'Procesar casos inequívocos'}</button></div>{unassignedByDepartment.map(d=><p key={d.id}><strong>{d.name}:</strong> {d.count} sin asignación · {d.unsectionedChiefs} jefes sin sección · {d.unsectionedSupervisors} supervisores sin sección · {d.sections} secciones activas</p>)}<small>Solo se distribuyen automáticamente departamentos con exactamente un jefe y una sección activa. Los demás se conservan sin adivinar asignaciones.</small>{autoResult&&(autoResult.skipped_departments.length>0||autoResult.skipped_supervisors.length>0)&&<details><summary>Casos omitidos ({autoResult.skipped_departments.length+autoResult.skipped_supervisors.length})</summary>{autoResult.skipped_departments.map((x,i)=><p key={'d'+i}>{x.department}: {x.reason}</p>)}{autoResult.skipped_supervisors.map((x,i)=><p key={'s'+i}>{x.department} · {name(x.supervisor_id)}: {x.reason}</p>)}</details>}</div>}
  <div className="personnel-panel"><h3>Nueva asignación verificada</h3><div className="personnel-form">
   <label>Supervisor<select aria-label="Supervisor de equipo" value={supervisor} onChange={e=>{setSupervisor(e.target.value);setChief('');setConfirm(false)}}><option value="">Seleccionar cuenta</option>{supervisors.map(p=><option key={p.id} value={p.id}>{p.full_name} · {dept(p.department_id!)} · {sectionName(p.section_id)}</option>)}</select></label>
   <label>Jefe del mismo departamento<select aria-label="Jefe asignado" value={chief} onChange={e=>{setChief(e.target.value);setConfirm(false)}}><option value="">Seleccionar cuenta</option>{chiefs.map(p=><option key={p.id} value={p.id}>{p.full_name} · {sectionName(p.section_id)}</option>)}</select></label>
   {selectedChief&&<p className="hint">Sección del equipo: <strong>{sectionName(selectedChief.section_id)}</strong>. {selectedSupervisor?.section_id?'Sección actual del supervisor: '+sectionName(selectedSupervisor.section_id)+'.':'El supervisor heredará esta sección automáticamente.'}</p>}
   {mismatch&&<p className="validation">El supervisor ya pertenece a otra sección. Cierra la asignación y corrige la sección antes de vincularlo.</p>}
   <label>Inicio de vigencia<input aria-label="Inicio de vigencia" type="date" max={today()} value={from} onChange={e=>{setFrom(e.target.value);setConfirm(false)}}/></label>
   <label>Evidencia de verificación<textarea aria-label="Evidencia de asignación" maxLength={1000} value={reason} onChange={e=>{setReason(e.target.value);setConfirm(false)}} placeholder="Referencia de autorización independiente del nombre"/></label>
   {confirm&&<p role="alert">Confirmar asignación de {name(supervisor)} a {name(chief)} desde {from}. El servidor verificará el departamento, la sección y las vigencias.</p>}
   <button className="btn primary" disabled={busy||!supervisor||!chief||!from||from>today()||reason.trim().length<10||mismatch||(sectionsAvailable&&!selectedChief?.section_id)} onClick={()=>void create()}>{confirm?'Confirmar asignación':'Revisar asignación'}</button>
  </div></div>
  <details className="personnel-panel" aria-label="Consultar asignaciones">
   <summary>Consultar asignaciones ({assignments.length}) · {activeAssignments.length} vigentes</summary>
   {!assignments.length&&<p>No hay asignaciones verificadas.</p>}
   {assignments.map(a=><article className="personnel-row" key={a.id}><div><strong>{name(a.supervisor_id)} → {name(a.chief_id)}</strong><small>{dept(a.department_id)} · {sectionName(a.section_id)} · {a.valid_from} a {a.valid_until||'vigente'} · revisión {a.revision}</small></div>{!a.valid_until&&<button className="btn light" disabled={busy} onClick={()=>{setClosing(a);setUntil(today());setCloseReason('')}}>Cerrar vigencia</button>}</article>)}
  </details>
  <details className="personnel-panel"><summary>Auditoría de asignaciones</summary>{audit.map(a=><p key={a.id}>{a.changed_at} · {name(a.actor_id||'')} · {a.assignment_id} · {a.before_data?'cierre':'alta'}</p>)}</details>
  {closing&&<div className="overlay"><section className="personnel-dialog" role="dialog" aria-modal="true" aria-label="Cerrar asignación"><h2>Cerrar vigencia</h2><p>{name(closing.supervisor_id)} → {name(closing.chief_id)}</p><div className="personnel-form"><label>Último día de vigencia (exclusivo)<input type="date" aria-label="Fin de vigencia" value={until} min={closing.valid_from} onChange={e=>setUntil(e.target.value)}/></label><label>Motivo de cierre<textarea aria-label="Motivo de cierre de equipo" maxLength={1000} value={closeReason} onChange={e=>setCloseReason(e.target.value)}/></label></div><div className="personnel-actions"><button className="btn light" disabled={busy} onClick={()=>setClosing(null)}>Cancelar</button><button className="btn primary" disabled={busy||until<=closing.valid_from||closeReason.trim().length<10} onClick={()=>void close()}>Confirmar cierre</button></div></section></div>}
 </section>;
}
