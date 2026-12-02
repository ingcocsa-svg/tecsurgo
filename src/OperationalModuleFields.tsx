import {AlertTriangle, Clock3, MapPin, Plus, ShieldCheck, Truck, Users} from 'lucide-react';
import type {Catalog,Report} from './types';
import {parameters} from './types';
import {duration,emptyCrew,formatDuration,minutes} from './utils';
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
const clockDelta=(scheduled:string|undefined,start:string|undefined)=>{
 const match=scheduled?.match(/([01]\d|2[0-3]):[0-5]\d/),actual=minutes(start||null);
 if(!match||actual===null)return null;
 const expected=minutes(match[0]);if(expected===null)return null;
 let value=actual-expected;if(value>720)value-=1440;if(value<-720)value+=1440;return value;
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

 const delay=clockDelta(value.shift||undefined,value.start_time||undefined);
 return <>
  <section className="operational-section wide" aria-labelledby="salida-context-title"><div className="operational-section-head"><div className="operational-icon orange"><Truck/></div><div><h3 id="salida-context-title">Cuadrilla y desplazamiento</h3><p>Registra responsables, orden y actividad vinculada a la salida.</p></div>{delay!==null&&<div className={'metric-chip '+(delay>0?'warning':'good')}><b>{delay>0?`+${delay} min`:delay<0?`${delay} min`:'A tiempo'}</b><span>respecto al horario</span></div>}</div><div className="module-grid">
   <Field title="Contratista *"><input list="contractors" value={value.contractor||''} onChange={e=>set({contractor:e.target.value})}/><datalist id="contractors">{list(catalog,'contratista').map(c=><option key={c.id} value={c.name}/>)}</datalist></Field>
   <Field title="Capataz"><input list="foremen" value={value.foreman||''} onChange={e=>set({foreman:e.target.value})}/><datalist id="foremen">{list(catalog,'capataz').map(c=><option key={c.id} value={c.name}/>)}</datalist></Field>
   <Field title="SST / Orden *"><input value={value.sst||''} onChange={e=>set({sst:e.target.value})} placeholder="Número de servicio"/></Field>
  </div><Field title="Actividad / destino *" wide><textarea rows={3} value={value.task_detail||''} onChange={e=>set({task_detail:e.target.value})} placeholder="Actividad, origen, destino y objetivo del desplazamiento"/></Field></section>
  <section className="operational-section wide"><div className="operational-section-head"><div className="operational-icon amber"><Clock3/></div><div><span className="section-kicker">DESPLAZAMIENTO 01</span><h3>Horario programado y real</h3><p>La duración y la diferencia con el horario programado se calculan automáticamente.</p></div><div className="metric-chip"><b>{formatDuration(elapsed)}</b><span>duración real</span></div></div><div className="module-grid timing-grid"><Field title="Salida real"><Time24Input label="Salida real" value={value.start_time||''} onChange={start_time=>set({start_time})}/></Field><Field title="Llegada real"><Time24Input label="Llegada real" value={value.end_time||''} onChange={end_time=>set({end_time})}/></Field></div>{delay!==null&&delay>0&&<div className="inline-warning"><AlertTriangle size={17}/><span>Demora calculada: <b>{delay} minutos</b>. Registra el motivo en observaciones.</span></div>}<Field title="Motivo, reprogramación o incidencias" wide><textarea rows={3} value={value.comments||''} onChange={e=>set({comments:e.target.value})} placeholder="Explica demoras, cancelaciones o cambios de programación"/></Field><button type="button" className="btn light backend-pending-action" disabled title="Requiere aprobación de la migración salida_movements"><Plus size={16}/> Agregar desplazamiento</button><small className="backend-pending-note">El registro actual persiste un desplazamiento. Los desplazamientos múltiples se habilitarán después de aprobar la migración aditiva.</small></section>
 </>;
}
