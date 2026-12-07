import {AlertTriangle, Clock3, MapPin, Plus, ShieldCheck, Trash2, Truck, Users} from 'lucide-react';
import type {Catalog,Report} from './types';
import {parameters} from './types';
import {duration,emptyCrew,emptyDisplacement,formatDuration,minutes,salidaDisplacements} from './utils';
import Time24Input from './Time24Input';
import TareoExecutionFields from './TareoExecutionFields';

type Validation=ReturnType<typeof import('./tareoExecution').assessActivity>;
type Props={
 value:Partial<Report>; records:Report[]; catalog:Catalog[]; onChange:(value:Partial<Report>)=>void;
 executionReady:boolean; reservationRecords:Report[]; planningTasks:string[]; onPlanningChange:(items:string[])=>void;
 validation:Validation|null; reservationState:'loading'|'ready'|'error'; reservationError:string;
};

const Field=({title,children,wide=false,hint}:{title:string;children:React.ReactNode;wide?:boolean;hint?:string})=><label className={'field '+(wide?'wide':'')}><span>{title}</span>{children}{hint&&<small>{hint}</small>}</label>;
const list=(catalog:Catalog[],kind:string)=>catalog.filter(item=>item.active&&item.kind===kind);
const clockDelta=(scheduled:string|undefined,start:string|undefined,nextDay=false)=>{
 const match=scheduled?.match(/([01]\d|2[0-3]):[0-5]\d/),actual=minutes(start||null);
 if(!match||actual===null)return null;
 const expected=minutes(match[0]);if(expected===null)return null;
 return actual+(nextDay?1440:0)-expected;
};

export default function OperationalModuleFields(props:Props){
 const {value,catalog,onChange}=props,set=(patch:Partial<Report>)=>onChange({...value,...patch});
 const elapsed=duration(value.start_time||null,value.end_time||null);
 if(value.kind==='tareo')return <>
  <section className="operational-section wide" aria-labelledby="tareo-activity-title">
   <div className="operational-section-head"><div className="operational-icon blue"><Clock3/></div><div><h3 id="tareo-activity-title">Actividad de la jornada</h3><p>Registra el tramo real. Los horarios ocupados se validan antes de guardar.</p></div><div className="metric-chip"><b>{formatDuration(props.validation?.prepared?.duration_minutes??elapsed)}</b><span>tiempo registrado</span></div></div>
   <div className="module-grid">
    <Field title="Parámetro de tiempo"><select value={value.parameter||'A'} onChange={e=>set({parameter:e.target.value})}>{parameters.map(([code,name])=><option key={code} value={code}>{code} · {name}</option>)}</select></Field>
    <Field title="SST / Orden" hint="Usa el identificador operativo real, si corresponde."><input value={value.sst||''} onChange={e=>set({sst:e.target.value})} placeholder="Número de servicio"/></Field>
   </div>
   {props.executionReady?<TareoExecutionFields value={value} records={props.reservationRecords} catalog={catalog} selected={props.planningTasks} onSelect={props.onPlanningChange} onChange={onChange} validation={props.validation!} reservationState={props.reservationState} reservationError={props.reservationError}/>:<div className="module-grid timing-grid"><Field title="Inicio"><Time24Input label="Inicio" value={value.start_time||''} onChange={start_time=>set({start_time})}/></Field><Field title="Fin"><Time24Input label="Fin" value={value.end_time||''} onChange={end_time=>set({end_time})}/></Field></div>}
  </section>
  <section className="operational-section wide"><div className="operational-section-head compact"><div className="operational-icon slate"><MapPin/></div><div><h3>Resultado de la actividad</h3><p>Describe lo ejecutado de forma breve y verificable.</p></div></div><Field title="Detalle de la tarea *" wide><textarea rows={3} value={value.task_detail||''} onChange={e=>set({task_detail:e.target.value})} placeholder="Qué se hizo, dónde y cuál fue el resultado"/></Field><Field title="Comentarios e incidencias" wide><textarea rows={2} value={value.comments||''} onChange={e=>set({comments:e.target.value})} placeholder="Novedades, restricciones o información para la revisión"/></Field></section>
 </>;

 if(value.kind==='acompanamiento'){
  const crew=value.crew||emptyCrew(),total=Object.values(crew).reduce<number>((sum,item)=>sum+Number(item||0),0);
  return <>
   <section className="operational-section wide" aria-labelledby="acomp-context-title"><div className="operational-section-head"><div className="operational-icon teal"><Users/></div><div><h3 id="acomp-context-title">Cuadrilla y seguridad</h3><p>Identifica a la empresa, responsables y referencia SST de la visita.</p></div><div className="metric-chip"><b>{total}</b><span>personas</span></div></div><div className="module-grid">
    <Field title="Contratista *"><input list="contractors" value={value.contractor||''} onChange={e=>set({contractor:e.target.value})}/><datalist id="contractors">{list(catalog,'contratista').map(c=><option key={c.id} value={c.name}/>)}</datalist></Field>
    <Field title="Capataz"><input list="foremen" value={value.foreman||''} onChange={e=>set({foreman:e.target.value})}/><datalist id="foremen">{list(catalog,'capataz').map(c=><option key={c.id} value={c.name}/>)}</datalist></Field>
    <Field title="SST / Orden" hint="Referencia de seguridad u orden asociada."><input value={value.sst||''} onChange={e=>set({sst:e.target.value})} placeholder="Número de SST u orden"/></Field>
   </div><div className="crew-panel"><div className="crew-panel-head"><b>Composición de cuadrilla</b><span>Total automático: {total}</span></div><div className="crew-grid">{Object.entries(crew).map(([key,count])=><Field title={key.replaceAll('_',' ')} key={key}><input type="number" min="0" max="99" value={count} onChange={e=>set({crew:{...crew,[key]:Math.min(99,Math.max(0,Number(e.target.value)||0))}})}/></Field>)}</div></div></section>
   <section className="operational-section wide"><div className="operational-section-head"><div className="operational-icon green"><ShieldCheck/></div><div><span className="section-kicker">INTERVALO 01</span><h3>Intervalo de acompañamiento</h3><p>El intervalo se contrasta con otros acompañamientos del supervisor.</p></div><div className="metric-chip"><b>{formatDuration(elapsed)}</b><span>acompañamiento</span></div></div><div className="module-grid timing-grid"><Field title="Inicio"><Time24Input label="Inicio" value={value.start_time||''} onChange={start_time=>set({start_time})}/></Field><Field title="Fin"><Time24Input label="Fin" value={value.end_time||''} onChange={end_time=>set({end_time})}/></Field></div><Field title="Actividad y ubicación *" wide><textarea rows={3} value={value.task_detail||''} onChange={e=>set({task_detail:e.target.value})} placeholder="Actividad observada, ubicación y resultado del acompañamiento"/></Field><Field title="Hallazgos / incidencias" wide><textarea rows={2} value={value.comments||''} onChange={e=>set({comments:e.target.value})} placeholder="Condiciones relevantes, compromisos o medidas adoptadas"/></Field><button type="button" className="btn light backend-pending-action" disabled title="Requiere aprobación de la migración accompaniment_intervals"><Plus size={16}/> Agregar intervalo</button><small className="backend-pending-note">El registro actual persiste un intervalo. Los intervalos múltiples se habilitarán después de aprobar la migración aditiva.</small></section>
  </>;
 }

 const displacements=salidaDisplacements(value);
 const scoped=(kind:string)=>list(catalog,kind).filter(item=>!item.department_id||item.department_id===value.department_id);
 const contractors=scoped('contratista'),foremen=scoped('capataz');
 const activities=catalog.filter(item=>item.active&&['actividad','servicio'].includes(item.kind)&&(!item.department_id||item.department_id===value.department_id));
 const salidaElapsed=(item:typeof displacements[number])=>{
  const start=minutes(item.start_time||null),end=minutes(item.end_time||null);
  if(start===null||end===null)return null;
  const total=end+(item.arrival_next_day?1440:0)-start-(item.start_next_day?1440:0);
  return total>=0?total:null;
 };
 const updateDisplacements=(items:typeof displacements)=>{
  const normalized=items.map(item=>({...item,incidents:item.comments??item.incidents??''}));
  const first=normalized[0],primary=normalized.find(item=>item.status==='REALIZADA'&&item.start_time&&item.end_time)||first,activity=normalized.find(item=>item.activity?.trim())||first,contractor=normalized.find(item=>item.contractor?.trim())?.contractor||'',sst=normalized.find(item=>item.sst?.trim())?.sst||'';
  set({displacements:normalized,contractor,foreman:first?.foreman||normalized.find(item=>item.foreman?.trim())?.foreman||'',sst,task_detail:activity?.activity||'',start_time:primary?.start_time||null,end_time:primary?.end_time||null,duration_minutes:primary?salidaElapsed(primary):null,comments:value.journey_comment||null});
 };
 const changeDisplacement=(index:number,patch:Partial<(typeof displacements)[number]>)=>updateDisplacements(displacements.map((item,i)=>i===index?{...item,...patch}:item));
 const setStatus=(index:number,status:'REALIZADA'|'CANCELADA'|'REPROGRAMADA'|'NO REALIZADA')=>{
  const patch:Partial<(typeof displacements)[number]>={status};
  if(status==='REALIZADA'){patch.status_reason='';patch.reschedule_at='';}
  else{patch.start_time='';patch.end_time='';patch.start_next_day=false;patch.arrival_next_day=false;patch.delay_reason='';if(status!=='REPROGRAMADA')patch.reschedule_at='';}
  changeDisplacement(index,patch);
 };
 const normalize=(text:string)=>text.trim().toLocaleLowerCase('es');
 return <>
  <section className="operational-section wide salida-v9" aria-labelledby="salida-context-title">
   <div className="operational-section-head"><div className="operational-icon orange"><Truck/></div><div><h3 id="salida-context-title">Desplazamientos de cuadrillas</h3><p>Una sola cabecera para todos los desplazamientos del día.</p></div><div className="metric-chip"><b>{displacements.length}</b><span>desplazamientos</span></div></div>
   <div className="salida-v9-note"><Truck size={16}/><span>El estado operativo de cada desplazamiento es independiente del estado de revisión del reporte. Puedes guardar un borrador incompleto; para enviarlo se requiere contratista y responsable por desplazamiento, además de al menos un SST en el reporte.</span></div>
   <datalist id="salida-contractors">{contractors.map(item=><option key={item.id} value={item.name}/>)}</datalist>
   <datalist id="salida-foremen">{foremen.map(item=><option key={item.id} value={item.name}/>)}</datalist>
   <datalist id="salida-activities">{activities.map(item=><option key={item.id} value={item.name}/>)}</datalist>
   <div className="journey-cards salida-v9-cards">{displacements.map((item,index)=>{
    const status=item.status||'REALIZADA',travel=salidaElapsed(item),delay=clockDelta(item.scheduled_time||undefined,item.start_time||undefined,Boolean(item.start_next_day));
    const showDelay=status==='REALIZADA'&&delay!==null&&delay>0;
    const activityMatch=activities.find(option=>normalize(option.name)===normalize(item.activity||''));
    return <article className="journey-card salida-v9-card" key={index}>
     <header><div><span>DESPLAZAMIENTO {String(index+1).padStart(2,'0')}</span><strong>Detalle de salida</strong></div><div className="journey-card-tools"><b className={'salida-status-badge '+status.toLowerCase().replaceAll(' ','-')}>{status}</b><button type="button" aria-label={`Eliminar desplazamiento ${index+1}`} disabled={displacements.length===1} onClick={()=>updateDisplacements(displacements.filter((_,i)=>i!==index))}><Trash2 size={16}/></button></div></header>
     <div className="salida-primary-grid">
      <Field title="Contratista *" hint="Obligatorio al enviar el reporte."><input list="salida-contractors" required value={item.contractor||''} onChange={e=>changeDisplacement(index,{contractor:e.target.value})} placeholder="Buscar contratista"/></Field>
      <Field title="Capataz / responsable *" hint="Obligatorio al enviar; si no corresponde, indica SIN CAPATAZ."><input list="salida-foremen" required value={item.foreman||''} onChange={e=>changeDisplacement(index,{foreman:e.target.value})} placeholder="Nombre o SIN CAPATAZ"/></Field>
      <Field title="SST asociado" hint="Al menos un desplazamiento debe incluir SST para enviar el reporte."><input value={item.sst||''} onChange={e=>changeDisplacement(index,{sst:e.target.value})} placeholder="Número SST (opcional)"/></Field>
     </div>
     <div className="salida-activity-grid">
      <Field title="Actividad operativa"><input list="salida-activities" value={item.activity||''} onChange={e=>{const match=activities.find(option=>normalize(option.name)===normalize(e.target.value));changeDisplacement(index,{activity:e.target.value,activity_catalog_id:match?.id||null,activity_department_id:match?.department_id??null})}} placeholder="Buscar actividad (opcional)"/></Field>
      <p className="salida-field-hint">Opcional. Se muestran actividades y servicios activos del catálogo autorizado para tu departamento.</p>
     </div>
     <div className={'salida-time-grid '+(status==='REALIZADA'?'is-realizada':'is-other')}>
      <Field title="Hora programada"><Time24Input label={`Hora programada ${index+1}`} value={item.scheduled_time||''} onChange={scheduled_time=>changeDisplacement(index,{scheduled_time})}/></Field>
      {status==='REALIZADA'&&<Field title="Salida real *"><div className="salida-time-control"><Time24Input label={`Salida real ${index+1}`} value={item.start_time||''} onChange={start_time=>changeDisplacement(index,{start_time})}/><span className="salida-next-day"><input aria-label={`Salida día siguiente ${index+1}`} type="checkbox" checked={Boolean(item.start_next_day)} onChange={e=>changeDisplacement(index,{start_next_day:e.target.checked})}/>Día siguiente</span></div></Field>}
      {status==='REALIZADA'&&<Field title="Llegada al primer punto *"><div className="salida-time-control"><Time24Input label={`Llegada real ${index+1}`} value={item.end_time||''} onChange={end_time=>changeDisplacement(index,{end_time})}/><span className="salida-next-day"><input aria-label={`Llegada día siguiente ${index+1}`} type="checkbox" checked={Boolean(item.arrival_next_day)} onChange={e=>changeDisplacement(index,{arrival_next_day:e.target.checked})}/>Día siguiente</span></div></Field>}
      <Field title="Estado operativo"><select className="salida-status-select" value={status} onChange={e=>setStatus(index,e.target.value as 'REALIZADA'|'CANCELADA'|'REPROGRAMADA'|'NO REALIZADA')}><option value="REALIZADA">REALIZADA</option><option value="CANCELADA">CANCELADA</option><option value="REPROGRAMADA">REPROGRAMADA</option><option value="NO REALIZADA">NO REALIZADA</option></select></Field>
     </div>
     {status!=='REALIZADA'&&<div className="salida-conditional-grid">
      <Field title="Motivo del estado *"><input value={item.status_reason||''} onChange={e=>changeDisplacement(index,{status_reason:e.target.value})} placeholder="Motivo de cancelación, reprogramación o no realización"/></Field>
      {status==='REPROGRAMADA'&&<Field title="Nueva fecha y hora *"><input type="datetime-local" value={item.reschedule_at||''} onChange={e=>changeDisplacement(index,{reschedule_at:e.target.value})}/></Field>}
     </div>}
     {showDelay&&<Field title="Motivo de demora (opcional)" wide><input value={item.delay_reason||''} onChange={e=>changeDisplacement(index,{delay_reason:e.target.value})} placeholder="Explica la demora frente al horario programado"/></Field>}
     <Field title="Comentarios del desplazamiento" wide><textarea rows={2} value={item.comments??item.incidents??''} onChange={e=>changeDisplacement(index,{comments:e.target.value,incidents:e.target.value})} placeholder="Observaciones particulares de este desplazamiento"/></Field>
     <div className="salida-metrics"><span>Tiempo de traslado: <b>{formatDuration(travel)}</b></span><span>Retraso frente a lo programado: <b>{delay===null?'—':delay>0?`${delay} min`:'A tiempo'}</b></span></div>
     {status==='REALIZADA'&&travel===0&&<div className="inline-warning"><AlertTriangle size={16}/><span>El tiempo de traslado es cero minutos. Verifica las horas o marca Día siguiente.</span></div>}
     {activityMatch&&<small className="salida-catalog-match">Actividad vinculada al catálogo: {activityMatch.name}</small>}{item.activity?.trim()&&!activityMatch&&<small className="salida-catalog-warning">Selecciona una actividad vigente del catálogo de tu departamento o deja el campo vacío</small>}
    </article>;
   })}</div>
   <button type="button" className="btn light journey-add" onClick={()=>updateDisplacements([...displacements,emptyDisplacement()])}><Plus size={16}/> Agregar desplazamiento</button>
   <p className="salida-catalog-note">Contratistas y capataces se consultan del catálogo de TECSUR Go. Puedes guardar el borrador con campos pendientes. Al enviar, cada desplazamiento requiere contratista y capataz/responsable, y el reporte debe incluir al menos un SST.</p>
  </section>
  <section className="operational-section wide salida-general-section">
   <div className="operational-section-head compact"><div className="operational-icon slate"><MapPin/></div><div><h3>Observaciones generales del reporte</h3><p>Comentarios que aplican a todos los desplazamientos.</p></div></div>
   <Field title="Observaciones generales" wide><textarea rows={3} value={value.journey_comment||''} onChange={e=>set({journey_comment:e.target.value})} placeholder="Comentarios generales del reporte de Salidas"/></Field>
  </section>
  {value.review_comment&&<div className="salida-review-comment"><b>Observación del revisor</b><span>{value.review_comment}</span></div>}
 </>;

}
