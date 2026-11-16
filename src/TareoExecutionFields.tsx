import type {Catalog,Report} from './types';
import {assessActivity,executionLabels,executionState,peruNow,suggestedStart} from './tareoExecution';
import {formatDuration} from './utils';
import Time24Input from './Time24Input';
import {userError} from './userMessages';

export default function TareoExecutionFields({value,records,catalog,selected,onSelect,onChange,validation,reservationState,reservationError}:{value:Partial<Report>;records:Report[];catalog:Catalog[];selected:string[];onSelect:(tasks:string[])=>void;onChange:(r:Partial<Report>)=>void;validation:ReturnType<typeof assessActivity>;reservationState:'loading'|'ready'|'error';reservationError:string}){
 const now=peruNow(),suggestion=suggestedStart(records,value),minutes=validation.prepared?.duration_minutes??null;
 const set=(patch:Partial<Report>)=>onChange({...value,...patch});
 return <div className="execution-fields wide">
  <strong>Actividad: {executionLabels[executionState(value)]}</strong>
  <p>Fecha de ejecución: {value.work_date||'Pendiente'} · Estado de aprobación: {value.status||'borrador'}</p>
  <p>Registro creado: {value.created_at?new Date(value.created_at).toLocaleString('es-PE',{timeZone:'America/Lima'}):'Al guardar'} · Última modificación: {value.updated_at?new Date(value.updated_at).toLocaleString('es-PE',{timeZone:'America/Lima'}):'Al guardar'}</p>
  <p>Planifica sin horas, registra durante la ejecución o completa una fecha anterior. Horario de Perú, 24 horas: puedes escribir 0430 o 04:30.</p>
  {value.status==='borrador'&&<p>El detalle y las horas pueden completarse después. Para enviar, ambos son obligatorios.</p>}
  <div className="form-grid">
   <label className="field"><span>Jornada iniciada el</span><input aria-label="Jornada iniciada el" type="date" value={value.jornada_date||value.work_date||''} onChange={e=>set({jornada_date:e.target.value})}/></label>
   <label className="field"><span>Inicio</span><Time24Input label="Inicio (HH:MM)" value={value.start_time||''} onChange={start_time=>set({start_time})}/></label>
   <label className="field"><span>Fecha de fin</span><input aria-label="Fecha de fin" type="date" value={value.end_date||value.work_date||''} onChange={e=>set({end_date:e.target.value})}/></label>
   <label className="field"><span>Fin</span><Time24Input label="Fin (HH:MM)" value={value.end_time||''} onChange={end_time=>set({end_time})}/></label>
  </div>
  <div className="execution-actions">
   {!value.start_time&&value.work_date===now.date&&<button type="button" className="btn light" onClick={()=>set({start_time:now.time,end_date:now.date})}>Iniciar con hora actual</button>}
   {value.start_time&&!value.end_time&&value.work_date===now.date&&<button type="button" className="btn light" onClick={()=>set({end_time:now.time,end_date:now.date})}>Finalizar con hora actual</button>}
  </div>
  {reservationState==='loading'&&<p role="status">Comprobando reservas del supervisor…</p>}
  {reservationState==='error'&&<p role="alert" className="activity-conflict">{userError(reservationError,'No se pudieron comprobar las reservas. Intenta abrir el formulario de nuevo.')}</p>}
  {reservationState==='ready'&&validation.conflict&&<div role="alert" className="activity-conflict"><strong>Horario ocupado</strong><p>{validation.conflict}</p>{validation.next?<><p>Siguiente intervalo libre sugerido para la misma duración: {validation.next.startDate} {validation.next.startTime} – {validation.next.endDate} {validation.next.endTime}. Confirma que esas horas fueron las realmente ejecutadas.</p><button type="button" className="btn danger" onClick={()=>set({work_date:validation.next!.startDate,start_time:validation.next!.startTime,end_date:validation.next!.endDate,end_time:validation.next!.endTime})}>Usar siguiente horario disponible</button></>:<p>No hay un intervalo posterior compatible antes de la hora actual. Corrige el horario o deja Fin vacío para mantener la actividad En ejecución.</p>}</div>}
  <p>{suggestion?`Inicio disponible sugerido: ${suggestion.date} ${suggestion.time}. Puedes cambiarlo.`:'Indica las horas reales manualmente; una actividad abierta debe finalizarse antes de comenzar otra.'}</p>
  {value.work_date!==now.date&&<p>Fecha distinta de hoy: no se asigna la hora actual automáticamente.</p>}
  <p aria-live="polite">Duración: {formatDuration(minutes)}{validation.problem?` · ${validation.problem}`:''}</p>
  {!value.id&&!value.start_time&&<details><summary>Planificar varias actividades de esta fecha</summary><p>Marca actividades del catálogo. Puedes añadir otra en el detalle de la tarea o guardar un borrador incompleto.</p><div className="planning-options">{[...new Set(catalog.filter(c=>c.active&&['actividad','servicio'].includes(c.kind)).map(c=>c.name))].map(name=><label key={name}><input type="checkbox" checked={selected.includes(name)} onChange={e=>onSelect(e.target.checked?[...selected,name]:selected.filter(x=>x!==name))}/><span>{name}</span></label>)}</div><small>{selected.length} actividades seleccionadas</small></details>}
 </div>;
}
