import {useCallback,useEffect,useMemo,useState} from 'react';
import type {Department,Profile} from './types';
import type {OrganizationalSection} from './personnelApi';
import {listOrganizationalSections,organizationalSectionsAvailable} from './personnelApi';
import type {AutoAssignmentResult,TeamAssignment,TeamAssignmentAudit} from './teamAssignmentsApi';
import {autoAssignUnambiguousTeams,closeTeamAssignment,createTeamAssignment,listTeamAssignmentAudit,listTeamAssignments,teamAssignmentAvailable} from './teamAssignmentsApi';
import './personnel-administration.css';

type Props={profiles:Profile[];departments:Department[];demo:boolean;onAccessCheck:()=>void};
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const roleName=(role:Profile['role'])=>role==='jefe'?'Jefe de sección':'Supervisor';

export default function TeamAdministration({profiles,departments,demo,onAccessCheck}:Props){
 const [available,setAvailable]=useState<boolean|null>(demo?false:null),[sectionsAvailable,setSectionsAvailable]=useState(false);
 const [assignments,setAssignments]=useState<TeamAssignment[]>([]),[audit,setAudit]=useState<TeamAssignmentAudit[]>([]),[sections,setSections]=useState<OrganizationalSection[]>([]);
 const [departmentFilter,setDepartmentFilter]=useState('');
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

 // La membresía de sección se toma directamente de profiles.section_id.
 // No se deduce del jefe ni de las vigencias de revisión.
 const eligible=useMemo(()=>profiles.filter(p=>p.active&&p.approval_status==='approved'&&p.department_id&&['jefe','supervisor'].includes(p.role)),[profiles]);
 const supervisors=eligible.filter(p=>p.role==='supervisor');
 const chiefs=eligible.filter(p=>p.role==='jefe');
 const todayValue=today();
 const activeAssignments=assignments.filter(a=>a.valid_from<=todayValue&&(!a.valid_until||a.valid_until>todayValue));
 const reservedAssignments=assignments.filter(a=>!a.valid_until||a.valid_until>todayValue);
 const assignedIds=new Set(reservedAssignments.map(a=>a.supervisor_id));
 const unassigned=supervisors.filter(p=>!assignedIds.has(p.id));
 const unsectionedPeople=eligible.filter(p=>!p.section_id&&(!departmentFilter||p.department_id===departmentFilter));
 const unassignedWithSection=unassigned.filter(p=>Boolean(p.section_id&&sections.some(s=>s.id===p.section_id&&s.department_id===p.department_id&&s.active)));
 const unassignedWithoutSection=unassigned.filter(p=>!p.section_id);
 const name=(id:string)=>profiles.find(p=>p.id===id)?.full_name||id;
 const dept=(id:string|null|undefined)=>departments.find(d=>d.id===id)?.name||'Departamento no disponible';
 const sectionName=(id:string|null|undefined)=>sections.find(s=>s.id===id)?.name||'Sin sección';
 const departmentsInView=useMemo(()=>departments.filter(d=>(!departmentFilter||d.id===departmentFilter)&&(
  eligible.some(p=>p.department_id===d.id)||sections.some(s=>s.department_id===d.id)
  )),[departments,departmentFilter,eligible,sections]);
 const structure=useMemo(()=>departmentsInView.map(d=>{
  const people=eligible.filter(p=>p.department_id===d.id);
  const departmentSections=sections.filter(s=>s.department_id===d.id).sort((a,b)=>a.name.localeCompare(b.name,'es'));
  return {
   id:d.id,name:d.name,
   chiefs:people.filter(p=>p.role==='jefe').length,
   supervisors:people.filter(p=>p.role==='supervisor').length,
   activeSections:departmentSections.filter(s=>s.active).length,
   sections:departmentSections.map(section=>({
    ...section,
    chiefs:people.filter(p=>p.role==='jefe'&&p.section_id===section.id),
    supervisors:people.filter(p=>p.role==='supervisor'&&p.section_id===section.id)
   }))
  };
 }),[departmentsInView,eligible,sections]);
 const selectedSupervisor=supervisors.find(p=>p.id===supervisor);
 const chiefsForSelected=selectedSupervisor?.section_id?chiefs.filter(p=>
  p.department_id===selectedSupervisor.department_id&&p.section_id===selectedSupervisor.section_id
 ):[]; 
 const selectedChief=chiefsForSelected.find(p=>p.id===chief);
 const selectedSectionIsActive=Boolean(selectedSupervisor?.section_id&&sections.some(s=>
  s.id===selectedSupervisor.section_id&&s.department_id===selectedSupervisor.department_id&&s.active
 ));
 const unsectionedByDepartment=departmentsInView.map(d=>({
  id:d.id,name:d.name,people:unsectionedPeople.filter(p=>p.department_id===d.id)
 })).filter(d=>d.people.length>0);
 const totalChiefs=structure.reduce((sum,d)=>sum+d.chiefs,0);
 const totalSupervisors=structure.reduce((sum,d)=>sum+d.supervisors,0);
 const totalSections=structure.reduce((sum,d)=>sum+d.activeSections,0);

 async function create(){
  if(!confirm){setConfirm(true);return}
  if(busy)return;
  if(!selectedSupervisor?.section_id||!selectedSectionIsActive){
   setError('Asigna primero una sección activa al supervisor desde Administración de usuarios → Revisar usuario.');return;
  }
  if(!selectedChief||selectedChief.section_id!==selectedSupervisor.section_id){
   setError('Selecciona un jefe responsable de revisión de la misma sección del supervisor.');return;
  }
  if(from>todayValue){setError('La asignación entra en vigor cuando comienza; no se permiten fechas futuras.');return}
  setBusy(true);setError('');
  try{
   await createTeamAssignment(supervisor,chief,from,reason.trim());
   setNotice('Vínculo de revisión registrado. La sección del supervisor se mantuvo sin cambios.');
   setConfirm(false);setReason('');setSupervisor('');setChief('');await refresh();onAccessCheck();
  }catch(e){setError(e instanceof Error?e.message:'No se pudo registrar el vínculo de revisión.')}
  finally{setBusy(false)}
 }
 async function runAutoAssignment(){
  if(autoBusy)return;setAutoBusy(true);setError('');setAutoResult(null);
  try{
   const result=await autoAssignUnambiguousTeams();setAutoResult(result);
   setNotice(result.assigned_count
    ?'Se crearon '+result.assigned_count+' vínculos de revisión en secciones con un único jefe. No se modificó la sección de ningún usuario.'
    :'No se creó ningún vínculo automático. Las secciones de los usuarios no fueron modificadas; revisa los casos omitidos.');
   await refresh();onAccessCheck();
  }catch(e){setError(e instanceof Error?e.message:'No se pudieron completar los vínculos de revisión inequívocos.')}
  finally{setAutoBusy(false)}
 }
 async function close(){
  if(!closing||busy)return;setBusy(true);setError('');
  try{
   await closeTeamAssignment(closing,until,closeReason.trim());
   setNotice('Vigencia de revisión cerrada; el historial y la sección del supervisor se conservan.');
   setClosing(null);setCloseReason('');await refresh();onAccessCheck();
  }catch(e){setError(e instanceof Error?e.message:'No se pudo cerrar la vigencia.')}
  finally{setBusy(false)}
 }

 if(demo)return <section className="personnel-admin"><h2>Equipos</h2><p className="hint">La estructura organizacional y los vínculos de revisión requieren cuentas verificadas en Supabase.</p></section>;
 if(available===null)return <section className="personnel-admin"><h2>Equipos</h2><p role="status">Comprobando administración de equipos…</p></section>;
 if(!available)return <section className="personnel-admin"><h2>Equipos</h2><p className="hint">La administración de equipos aún no está activada.</p></section>;

 return <section className="personnel-admin team-admin" aria-label="Equipos por sección">
  <div className="personnel-admin-heading team-admin-heading">
   <div><h2>Equipos por sección</h2><p>Cada jefe y supervisor pertenece directamente a una sección. Si cambia el jefe, los supervisores permanecen en su sección; los vínculos de revisión se administran por separado.</p></div>
   <div className="team-admin-toolbar">
    <select aria-label="Filtrar departamento de equipos" value={departmentFilter} onChange={e=>setDepartmentFilter(e.target.value)}>
     <option value="">Todos los departamentos</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}
    </select>
    <button className="btn light" disabled={busy} onClick={()=>void refresh()}>Actualizar estructura</button>
   </div>
  </div>
  {error&&<p className="validation" role="alert">{error}</p>}{notice&&<p className="success-banner" role="status">{notice}</p>}
  {!sectionsAvailable&&<p className="hint">La estructura de secciones todavía no está activada.</p>}

  <div className="team-structure-summary" aria-label="Resumen organizacional">
   <article><span>Departamentos</span><strong>{structure.length}</strong></article>
   <article><span>Secciones activas</span><strong>{totalSections}</strong></article>
   <article><span>Jefes activos</span><strong>{totalChiefs}</strong></article>
   <article><span>Supervisores activos</span><strong>{totalSupervisors}</strong></article>
   <article className={unsectionedPeople.length?'has-warning':''}><span>Personal sin sección</span><strong>{unsectionedPeople.length}</strong></article>
  </div>

  <div className="team-departments">
   {!structure.length&&<p className="empty">No hay departamentos con jefes o supervisores activos para mostrar.</p>}
   {structure.map(department=><section className="team-department" key={department.id}>
    <header className="team-department-header">
     <div><h3>{department.name}</h3><p>{department.activeSections} secciones activas · {department.chiefs} jefes · {department.supervisors} supervisores</p></div>
     <div className="team-department-counts"><span>{department.chiefs} jefes</span><span>{department.supervisors} supervisores</span></div>
    </header>
    {!department.sections.length&&<p className="team-empty-section">Este departamento todavía no tiene secciones registradas.</p>}
    <div className="team-section-grid">
     {department.sections.map(section=><article className={'team-section-card '+(section.active?'':'is-inactive')} key={section.id}>
      <header className="team-section-header">
       <h4>{section.name}</h4><span className={'team-section-status '+(section.active?'is-active':'')}>{section.active?'Activa':'Inactiva'}</span>
      </header>
      <div className="team-section-metrics">
       <div><span>Jefes</span><strong>{section.chiefs.length}</strong></div>
       <div><span>Supervisores</span><strong>{section.supervisors.length}</strong></div>
      </div>
      <div className="team-section-chief">
       <span className="team-group-label">Responsable(s) de la sección</span>
       {!section.chiefs.length?<p className="team-missing">Sin jefe asignado</p>:section.chiefs.map(person=><p key={person.id}><strong>{person.full_name}</strong></p>)}
       {section.chiefs.length>1&&<p className="team-missing">Hay varios jefes en esta sección; revisa quién es el responsable actual.</p>}
      </div>
      <details className="team-section-supervisors">
       <summary>Ver supervisores ({section.supervisors.length})</summary>
       {section.supervisors.length?<ul>{section.supervisors.map(person=><li key={person.id}>{person.full_name}</li>)}</ul>:<p>Sin supervisores asignados.</p>}
      </details>
     </article>)}
    </div>
   </section>)}
  </div>

  {unsectionedPeople.length>0&&<section className="team-unsectioned" aria-label="Personal sin sección">
   <header><div><h3>Personal sin sección asignada</h3><p>Asigna la sección desde Administración de usuarios → Revisar usuario. Esta pantalla no hereda ni cambia secciones.</p></div><strong>{unsectionedPeople.length}</strong></header>
   {unsectionedByDepartment.map(group=><div className="team-unsectioned-group" key={group.id}>
    <strong>{group.name}</strong>
    {group.people.map(person=><div className="team-unsectioned-person" key={person.id}>
     <span>{person.full_name}</span><small>{roleName(person.role)}</small>
    </div>)}
   </div>)}
  </section>}

  <details className="personnel-panel team-review-management">
   <summary>Vínculos de revisión entre supervisores y jefes ({assignments.length} históricos · {activeAssignments.length} vigentes)</summary>
   <p>Este vínculo determina qué jefe puede revisar los registros del supervisor. No asigna, hereda ni modifica la sección de ninguno de los dos.</p>
   <div className="team-review-summary">
    <article><span>Supervisores sin vínculo vigente</span><strong>{unassigned.length}</strong></article>
    <article><span>Con sección lista para vincular</span><strong>{unassignedWithSection.length}</strong></article>
    <article><span>Sin sección asignada</span><strong>{unassignedWithoutSection.length}</strong></article>
   </div>
   {unassignedWithSection.length>0&&<div className="team-auto-link">
    <div><strong>Completar vínculos inequívocos</strong><p>Solo vincula supervisores con el único jefe activo de su misma sección. Nunca modifica las secciones.</p></div>
    <button className="btn primary" disabled={autoBusy||busy} onClick={()=>void runAutoAssignment()}>{autoBusy?'Procesando…':'Completar vínculos'}</button>
   </div>}
   {autoResult&&(autoResult.skipped_departments.length>0||autoResult.skipped_supervisors.length>0)&&<details className="team-skipped-cases">
    <summary>Casos que requieren revisión manual ({autoResult.skipped_departments.length+autoResult.skipped_supervisors.length})</summary>
    {autoResult.skipped_departments.map((item,i)=><p key={'d'+i}><strong>{item.department}:</strong> {item.reason}</p>)}
    {autoResult.skipped_supervisors.map((item,i)=><p key={'s'+i}><strong>{item.department} · {name(item.supervisor_id)}:</strong> {item.reason}</p>)}
   </details>}
   <div className="team-assignment-form">
    <h3>Nuevo vínculo de revisión</h3>
    <div className="personnel-form">
     <label>Supervisor sin vínculo vigente<select aria-label="Supervisor de equipo" value={supervisor} onChange={e=>{setSupervisor(e.target.value);setChief('');setConfirm(false);setError('')}}>
      <option value="">Seleccionar supervisor</option>{unassigned.map(p=><option key={p.id} value={p.id}>{p.full_name} · {dept(p.department_id)} · {sectionName(p.section_id)}</option>)}
     </select></label>
     <label>Jefe responsable de revisión (misma sección)<select aria-label="Jefe asignado" value={chief} onChange={e=>{setChief(e.target.value);setConfirm(false);setError('')}} disabled={!selectedSupervisor?.section_id||!selectedSectionIsActive}>
      <option value="">Seleccionar jefe</option>{chiefsForSelected.map(p=><option key={p.id} value={p.id}>{p.full_name} · {sectionName(p.section_id)}</option>)}
     </select></label>
     {selectedSupervisor&&!selectedSupervisor.section_id&&<p className="team-missing">Primero asigna una sección a este supervisor desde Administración de usuarios → Revisar usuario.</p>}
     {selectedSupervisor?.section_id&&!selectedSectionIsActive&&<p className="team-missing">La sección del supervisor está inactiva o no pertenece a su departamento. Corrígela desde Administración de usuarios.</p>}
     {selectedSupervisor?.section_id&&selectedSectionIsActive&&!chiefsForSelected.length&&<p className="team-missing">No hay un jefe activo en la misma sección. Asigna primero al responsable desde Administración de usuarios.</p>}
     {selectedChief&&selectedSupervisor&&<p className="hint">Ambos pertenecen a <strong>{sectionName(selectedSupervisor.section_id)}</strong>. Este vínculo de revisión no modifica la sección.</p>}
     <label>Inicio de vigencia<input aria-label="Inicio de vigencia" type="date" max={todayValue} value={from} onChange={e=>{setFrom(e.target.value);setConfirm(false)}}/></label>
     <label>Evidencia de verificación<textarea aria-label="Evidencia de asignación" maxLength={1000} value={reason} onChange={e=>{setReason(e.target.value);setConfirm(false)}} placeholder="Referencia de autorización independiente del nombre"/></label>
     {confirm&&<p role="alert">Confirmar vínculo de revisión de {name(supervisor)} con {name(chief)} desde {from}. La sección del supervisor se conserva.</p>}
     <button className="btn primary" disabled={busy||!supervisor||!chief||!from||from>todayValue||reason.trim().length<10||!selectedSectionIsActive||selectedChief?.section_id!==selectedSupervisor?.section_id} onClick={()=>void create()}>{confirm?'Confirmar vínculo':'Revisar vínculo'}</button>
    </div>
   </div>
   <details className="personnel-panel" aria-label="Consultar asignaciones">
    <summary>Consultar asignaciones ({assignments.length}) · {activeAssignments.length} vigentes</summary>
    {!assignments.length&&<p>No hay asignaciones verificadas.</p>}
    {assignments.map(a=><article className="personnel-row" key={a.id}><div><strong>{name(a.supervisor_id)} → {name(a.chief_id)}</strong><small>{dept(a.department_id)} · {sectionName(a.section_id)} · {a.valid_from} a {a.valid_until||'vigente'} · revisión {a.revision}</small></div>{!a.valid_until&&<button className="btn light" disabled={busy} onClick={()=>{setClosing(a);setUntil(todayValue);setCloseReason('')}}>Cerrar vigencia</button>}</article>)}
   </details>
   <details className="personnel-panel"><summary>Auditoría de asignaciones</summary>{audit.map(a=><p key={a.id}>{a.changed_at} · {name(a.actor_id||'')} · {a.assignment_id} · {a.before_data?'cierre':'alta'}</p>)}</details>
  </details>

  {closing&&<div className="overlay"><section className="personnel-dialog" role="dialog" aria-modal="true" aria-label="Cerrar asignación"><h2>Cerrar vigencia</h2><p>{name(closing.supervisor_id)} → {name(closing.chief_id)}</p><div className="personnel-form"><label>Último día de vigencia (exclusivo)<input type="date" aria-label="Fin de vigencia" value={until} min={closing.valid_from} onChange={e=>setUntil(e.target.value)}/></label><label>Motivo de cierre<textarea aria-label="Motivo de cierre de equipo" maxLength={1000} value={closeReason} onChange={e=>setCloseReason(e.target.value)}/></label></div><div className="personnel-actions"><button className="btn light" disabled={busy} onClick={()=>setClosing(null)}>Cancelar</button><button className="btn primary" disabled={busy||until<=closing.valid_from||closeReason.trim().length<10} onClick={()=>void close()}>Confirmar cierre</button></div></section></div>}
 </section>;
}
