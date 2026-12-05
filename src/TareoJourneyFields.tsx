import {Clock3,Plus,Trash2} from 'lucide-react';
import type {Catalog,Report} from './types';
import {parameters} from './types';
import {assessActivity,datePlus} from './tareoExecution';
import {formatDuration} from './utils';
import Time24Input from './Time24Input';

type Props={header:Partial<Report>;activities:Partial<Report>[];records:Report[];catalog:Catalog[];onChange:(rows:Partial<Report>[])=>void;reservationReady:boolean};
const Field=({title,children,hint}:{title:string;children:React.ReactNode;hint?:string})=><label className="field"><span>{title}</span>{children}{hint&&<small>{hint}</small>}</label>;

export default function TareoJourneyFields({header,activities,records,catalog,onChange,reservationReady}:Props){
 const jornada=header.jornada_date||header.work_date||'';
 const rows=activities.length?activities:[header];
 const update=(index:number,patch:Partial<Report>)=>onChange(rows.map((row,i)=>i===index?{...row,...patch}:row));
 const add=(parameter='A')=>onChange([...rows,{kind:'tareo',owner_id:header.owner_id,department_id:header.department_id,work_date:jornada,jornada_date:jornada,end_date:jornada,status:header.status||'borrador',unit_name:header.unit_name||'',service_name:'',sst:'',parameter,task_detail:parameter==='F'?'Almuerzo':'',start_time:'',end_time:'',comments:'',journey_comment:rows[0]?.journey_comment??header.journey_comment??null,review_comment:header.review_comment||null,client_request_id:crypto.randomUUID()}]);
 const canEdit=['borrador','observado'].includes(header.status||'borrador')&&!header.journey_status_mixed;
 const remove=(index:number)=>{const row=rows[index];if(!canEdit||rows.length===1||(row.id&&row.execution_version!==1))return;onChange(rows.filter((_,i)=>i!==index))};
 const checks=rows.map(row=>assessActivity(records,{...header,...row,kind:'tareo',jornada_date:jornada,work_date:jornada,status:header.status||'borrador'}));
 const total=checks.reduce((sum,item)=>sum+(item.prepared?.duration_minutes||0),0);
 return <section className="journey-editor wide" aria-labelledby="journey-title">
  <div className="journey-heading"><div><span className="eyebrow">JORNADA COMPLETA</span><h3 id="journey-title">Actividades A–F</h3><p>Agrega una tarjeta cuando cambie el tipo de actividad, horario o SST/orden.</p></div><div className="journey-total"><b>{formatDuration(total)}</b><span>{rows.length} actividad{rows.length===1?'':'es'} · total de jornada</span></div></div>
  {header.journey_status_mixed&&<div className="journey-warning" role="alert"><b>Jornada con estados históricos mixtos</b><span>Se conserva cada estado original. Esta jornada no puede modificarse ni aprobarse en bloque hasta regularizarse.</span></div>}
  {header.review_comment&&<div className="journey-observation" role="status"><b>Observación del jefe</b><span>{header.review_comment}</span></div>}
  <div className="journey-quick"><span>Agregar:</span>{parameters.map(([code,name])=><button type="button" key={code} onClick={()=>add(code)}><b>{code}</b><span>{name.replace('Supervisión efectiva en campo','Campo').replace('Trabajo de oficina y coordinación','Oficina').replace('Gestión QHSE','QHSE')}</span></button>)}</div>
  <div className="journey-cards">{rows.map((row,index)=>{const check=checks[index],minutes=check.prepared?.duration_minutes??null;return <article className={'journey-card '+(check.problem||check.conflict?'has-error':'')} key={row.id||row.client_request_id||index}>
   <header><div><span>Actividad {String(index+1).padStart(2,'0')}</span><strong>{row.parameter||'A'} · {parameters.find(([code])=>code===(row.parameter||'A'))?.[1]}</strong></div><div className="journey-card-tools"><b>{formatDuration(minutes)}</b><button type="button" disabled={!canEdit||rows.length===1||(Boolean(row.id)&&row.execution_version!==1)} title={!canEdit?'Solo se quitan actividades de borradores u observados.':rows.length===1?'La jornada debe conservar al menos una actividad.':row.id&&row.execution_version!==1?'La actividad histórica no se elimina desde este formulario.':'Quitar actividad'} onClick={()=>remove(index)}><Trash2 size={16}/></button></div></header>
   <div className="module-grid journey-time"><Field title="Inicio"><Time24Input label={`Inicio actividad ${index+1}`} value={row.start_time||''} onChange={start_time=>update(index,{start_time,work_date:jornada})}/></Field><Field title="Fin"><Time24Input label={`Fin actividad ${index+1}`} value={row.end_time||''} onChange={end_time=>update(index,{end_time})}/></Field><label className="next-day-toggle"><input type="checkbox" checked={Boolean(row.end_date&&row.end_date!==jornada)} onChange={e=>update(index,{end_date:e.target.checked?datePlus(jornada):jornada})}/><span>Finaliza al día siguiente</span></label></div>
   <div className="module-grid"><Field title="Parámetro"><select value={row.parameter||'A'} onChange={e=>update(index,{parameter:e.target.value,task_detail:e.target.value==='F'?'Almuerzo':row.task_detail})}>{parameters.map(([code,name])=><option key={code} value={code}>{code} · {name}</option>)}</select></Field><Field title="Actividad operativa"><input list="journey-services" value={row.service_name||''} onChange={e=>update(index,{service_name:e.target.value})} placeholder="Selecciona o escribe"/></Field><Field title="SST / Orden"><input value={row.sst||''} onChange={e=>update(index,{sst:e.target.value})} placeholder="Referencia operativa"/></Field></div>
   <div className="module-grid journey-detail"><Field title="Detalle de la tarea"><textarea rows={2} value={row.task_detail||''} readOnly={row.parameter==='F'} onChange={e=>update(index,{task_detail:e.target.value})} placeholder="Qué se hizo, dónde y resultado"/></Field><Field title="Comentarios / incidencias"><textarea rows={2} value={row.comments||''} onChange={e=>update(index,{comments:e.target.value})} placeholder="Opcional"/></Field></div>
   {(check.problem||check.conflict)&&<p className="journey-error">{check.conflict||check.problem}</p>}{!reservationReady&&<p className="journey-note">Comprobando horarios existentes…</p>}
  </article>})}</div><datalist id="journey-services">{catalog.filter(c=>c.active&&['actividad','servicio'].includes(c.kind)).map(c=><option key={c.id} value={c.name}/>)}</datalist>
  <button type="button" className="btn light journey-add" onClick={()=>add()}><Plus size={16}/> Agregar otra actividad</button>
  <div className="journey-summary"><Clock3 size={17}/><div><b>Resumen de jornada</b><span>{rows.filter(r=>r.start_time&&r.end_time).length} actividades con horario · {formatDuration(total)} registradas</span></div></div>
  <label className="field journey-general"><span>Observación general de la jornada</span><textarea rows={2} value={rows[0]?.journey_comment??header.journey_comment??''} onChange={e=>onChange(rows.map(row=>({...row,journey_comment:e.target.value}))) } placeholder="Incidencia o aclaración aplicable a toda la jornada"/></label>
 </section>;
}
