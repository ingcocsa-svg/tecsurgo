import {userError} from './userMessages';
import {useEffect,useMemo,useRef,useState} from 'react';
import type {Department,Profile} from './types';
import {diagnoseTables,readDiagnosticFile} from './importDiagnostics';
import type {ImportDiagnostic} from './importDiagnostics';
import {prepareCatalogImport} from './catalogImportPlan';
import {activityPairsAvailable,importActivityPairs,listActivityPairs} from './activityPairsApi';
import './personnel-administration.css';

type Props={currentUser:Profile;departments:Department[];demo:boolean};
export default function ActivityImportPanel({currentUser,departments,demo}:Props){
 const [available,setAvailable]=useState<boolean|null>(demo?false:null);
 const [diagnostic,setDiagnostic]=useState<ImportDiagnostic|null>(null);
 const [mapping,setMapping]=useState<Record<string,string>>({});
 const [reason,setReason]=useState(''),[confirm,setConfirm]=useState(false);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [existingCount,setExistingCount]=useState(0);
 const version=useRef(0),inFlight=useRef(false);
 useEffect(()=>{
  if(demo)return;
  let live=true;
  void activityPairsAvailable().then(async enabled=>{if(!live)return;setAvailable(enabled);if(enabled){const rows=await listActivityPairs();if(live)setExistingCount(rows.length)}})
   .catch(e=>{if(live){setAvailable(false);setError(e instanceof Error?e.message:'No se pudo comprobar el catálogo de pares.')}});
  return()=>{live=false};
 },[demo]);
 const review=useMemo(()=>diagnostic?{
  sourceHash:diagnostic.sourceHash,
  departments:Object.entries(mapping).filter(([,id])=>id).map(([referenceId,targetDepartmentId])=>({referenceId,targetDepartmentId,reviewedBy:currentUser.id,reason}))
 }:undefined,[diagnostic,mapping,currentUser.id,reason]);
 const plan=useMemo(()=>diagnostic?prepareCatalogImport(diagnostic,review):null,[diagnostic,review]);
 const sourceDepartments=diagnostic?.references.filter(r=>r.kind==='department')||[];
 const activeDepartments=departments.filter(d=>d.active!==false);
 async function choose(file?:File){
  if(!file)return;
  const current=++version.current;setBusy(true);setError('');setNotice('');setDiagnostic(null);setMapping({});setConfirm(false);
  try{
   if(!/\.xlsx$/i.test(file.name))throw new Error('Selecciona el Excel depurado con hojas DEPARTAMENTOS y ACTIVIDADES.');
   const parsed=await readDiagnosticFile(file);
   const tables=parsed.tables.filter(t=>['DEPARTAMENTOS','ACTIVIDADES'].includes(t.name.trim().toUpperCase()));
   if(tables.length!==2)throw new Error('Faltan las hojas DEPARTAMENTOS o ACTIVIDADES.');
   const result=await diagnoseTables(tables,parsed.sourceHash);
   if(current===version.current)setDiagnostic(result);
  }catch(e){if(current===version.current)setError(e instanceof Error?e.message:'No se pudo analizar el archivo.');}
  finally{if(current===version.current)setBusy(false)}
 }
 async function commit(){
  if(!confirm||!plan||plan.status!=='ready_for_review'||!available||demo||inFlight.current)return;
  inFlight.current=true;setBusy(true);setError('');
  try{
   const rows=plan.activities.map(a=>({source_key:a.sourceId,department_id:a.departmentId!,control_name:a.control,operation_name:a.operation}));
   const result=await importActivityPairs(plan.sourceHash,rows);
   setNotice(`Registro guardado correctamente. ${result.created} pares creados y ${result.existing} ya existentes.`);
   setExistingCount((await listActivityPairs()).length);
   setConfirm(false);
  }catch(e){setError(e instanceof Error?e.message:'No se pudo importar el lote.');}
  finally{inFlight.current=false;setBusy(false)}
 }
 if(currentUser.role!=='admin'||!currentUser.active)return null;
 return <section className="personnel-admin" aria-label="Importación de actividades"><div className="personnel-panel">
  <h2>Importar actividades de control y operativas</h2>
  <p>Selecciona el Excel depurado, vincula visualmente cada departamento de origen con uno existente y revisa los pares antes de confirmar. El archivo no crea departamentos, cuentas ni asignaciones.</p>
  {available===null&&<p role="status">Comprobando catálogo de pares…</p>}
  {available===false&&<p className="hint">La importación de pares aún no está disponible. Puedes revisar el archivo; la confirmación quedará deshabilitada.</p>}
  {available&&<p>{existingCount} pares registrados actualmente.</p>}
  {demo&&<p className="hint">La demostración permite revisar el Excel sin guardar datos.</p>}
  <div className="personnel-form"><label>Excel depurado (.xlsx)<input type="file" accept=".xlsx" disabled={busy} onChange={e=>void choose(e.target.files?.[0])}/></label></div>
  {busy&&<p role="status">{confirm?'Guardando lote…':'Analizando archivo…'}</p>}
  {error&&<p role="alert" className="validation">{userError(error,'No se pudo completar la importación. Inténtalo nuevamente.')}</p>}
  {notice&&<p role="status" className="success-banner">{notice}</p>}
  {diagnostic&&plan&&<><div className="personnel-preview"><strong>{plan.activities.length} pares únicos · {sourceDepartments.length} departamentos de origen</strong></div>
   <h3>Correspondencia de departamentos</h3>
   {!activeDepartments.length&&<p className="hint">Todavía no hay departamentos activos en el sistema. Créelos en el panel Departamentos y vuelve a esta importación.</p>}
   <div className="activity-mapping">{sourceDepartments.map(source=>{
    const count=plan.activities.filter(a=>a.departmentSourceId===source.id).length;
    return <label key={source.id}>{source.fields.SUBGERENCIA} / {source.fields.DEPARTAMENTO} · {count} pares
     <select aria-label={`Destino para ${source.fields.DEPARTAMENTO}`} value={mapping[source.id]||''} disabled={busy} onChange={e=>{setMapping({...mapping,[source.id]:e.target.value});setConfirm(false)}}>
      <option value="">{count?'Seleccionar departamento existente':'Sin actividades; correspondencia opcional'}</option>
      {activeDepartments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}
     </select></label>})}</div>
   <div className="personnel-form"><label>Motivo de la correspondencia<textarea maxLength={1000} value={reason} disabled={busy} onChange={e=>{setReason(e.target.value);setConfirm(false)}} placeholder="Cómo se verificó cada correspondencia con el departamento real"/></label></div>
   <h3>Vista previa de pares</h3><div className="activity-preview" role="region" aria-label="Pares de actividades del archivo">
    <table><thead><tr><th>Departamento origen → destino</th><th>Actividad de control</th><th>Actividad operativa</th></tr></thead><tbody>{plan.activities.map(a=>{
     const dep=sourceDepartments.find(d=>d.id===a.departmentSourceId);
     return <tr key={a.sourceId}><td>{dep?.fields.DEPARTAMENTO||'Sin correspondencia'} → {departments.find(d=>d.id===a.departmentId)?.name||'Pendiente'}</td><td>{a.control}</td><td>{a.operation}</td></tr>
    })}</tbody></table></div>
   {plan.issues.length>0&&<div className="personnel-preview" role="alert"><strong>Antes de importar</strong><ul>{plan.issues.map((issue,i)=><li key={i}>{issue}</li>)}</ul></div>}
   <button className="btn primary" disabled={busy||demo||!available||plan.status!=='ready_for_review'} onClick={()=>setConfirm(true)}>Revisar confirmación</button>
   {confirm&&<div role="alertdialog" aria-label="Confirmar importación de actividades" className="user-confirmation"><h3>Confirmar importación</h3><p>Se enviarán {plan.activities.length} pares con control y operación separados. Se usarán las correspondencias de departamentos que seleccionaste. Una validación fallida revierte el lote completo.</p><p>No se crearán personas, permisos ni departamentos.</p><div className="personnel-actions"><button className="btn light" disabled={busy} onClick={()=>setConfirm(false)}>Volver a revisar</button><button className="btn primary" disabled={busy} onClick={()=>void commit()}>{busy?'Guardando…':'Confirmar importación'}</button></div></div>}
  </>}
 </div></section>;
}
