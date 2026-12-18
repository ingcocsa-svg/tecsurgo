import RecordFacts,{clockText} from './RecordFacts';
import {returnMetrics} from './operationalRecords';
import DepartmentActivity from './DepartmentActivity';
import {AlertTriangle, Clock3, MapPin, Plus, Trash2, Truck, Users} from 'lucide-react';
import type {AccompanimentData,AccompanimentInterval,Catalog,Report} from './types';
import {parameters} from './types';
import {duration,emptyCrew,emptyDisplacement,formatDuration,minutes,salidaDisplacements} from './utils';
import Time24Input from './Time24Input';
import TareoExecutionFields from './TareoExecutionFields';

type Validation=ReturnType<typeof import('./tareoExecution').assessActivity>;
type Props={
 readOnly?:boolean;
 departmentName?:string;
 value:Partial<Report>; records:Report[]; catalog:Catalog[]; onChange:(value:Partial<Report>)=>void;
 executionReady:boolean; reservationRecords:Report[]; planningTasks:string[]; onPlanningChange:(items:string[])=>void;
 validation:Validation|null; reservationState:'loading'|'ready'|'error'; reservationError:string;
};

const Field=({title,children,wide=false,hint}:{title:string;children:React.ReactNode;wide?:boolean;hint?:string})=><label className={'field '+(wide?'wide':'')}><span title={hint}>{title}</span>{children}{hint&&<small>{hint}</small>}</label>;
const list=(catalog:Catalog[],kind:string)=>catalog.filter(item=>item.active&&item.kind===kind);
const clockDelta=(scheduled:string|undefined,start:string|undefined,nextDay=false)=>{
 const match=scheduled?.match(/([01]\d|2[0-3]):[0-5]\d/),actual=minutes(start||null);
 if(!match||actual===null)return null;
 const expected=minutes(match[0]);if(expected===null)return null;
 return actual+(nextDay?1440:0)-expected;
};
const ACOMP_TYPE_OPTIONS=['TRABAJO OPERATIVO','CHARLA DE SEGURIDAD','VERIFICACIÓN','TRASLADO','ESPERA','OTROS'] as const;
const ACOMP_ROLE_FIELDS:Array<[string,string]>=[['capataz','CAPATAZ'],['operario','OPERARIO'],['conductor','CONDUCTOR'],['empalmador','EMPALMADOR'],['conductor_grua','CONDUCTOR DE GRÚA'],['tecnico','TÉCNICO'],['ayudante','AYUDANTE'],['otro','OTRO']];
const emptyAcompInterval=():AccompanimentInterval=>({type:'TRABAJO OPERATIVO',start_time:'',end_time:'',start_next_day:false,end_next_day:false,description:'',incident:''});
const parseSsts=(value:string)=>{
 const seen=new Set<string>();
 return value.split(/[\r\n,;]+/).map(item=>item.trim()).filter(item=>{
  const key=item.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').toLocaleUpperCase('es');
  if(!key||seen.has(key))return false;
  seen.add(key);return true;
 });
};
const normalizeAcompData=(value:Partial<Report>):AccompanimentData=>{
 const saved=value.accompaniment_data;
 if(saved&&Object.keys(saved).length){
  const details=Array.isArray(saved.details)&&saved.details.length?saved.details.map(item=>({...emptyAcompInterval(),...item})):[emptyAcompInterval()];
  return {...saved,base:saved.base||'',work:saved.work||'',activity:saved.activity||'',activity_catalog_id:saved.activity_catalog_id??null,activity_department_id:saved.activity_department_id??null,ssts:parseSsts(Array.isArray(saved.ssts)?saved.ssts.join('\n'):''),details};
 }
 const start=value.start_time||'',end=value.end_time||'';
 return {base:'',work:'',activity:'',activity_catalog_id:null,activity_department_id:null,ssts:parseSsts(value.sst||''),details:[{...emptyAcompInterval(),start_time:start,end_time:end,end_next_day:Boolean(start&&end&&end.slice(0,5)<start.slice(0,5)),description:value.task_detail||'',incident:value.comments||''}],incidents:[]};
};
const acompIntervalMinutes=(item:AccompanimentInterval)=>{
 const start=minutes(item.start_time||null),end=minutes(item.end_time||null);
 if(start===null||end===null)return null;
 const elapsed=end+(item.end_next_day?1440:0)-start-(item.start_next_day?1440:0);
 return elapsed>0?elapsed:null;
};
const normalizeAcompCatalog=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toLocaleLowerCase('es');


export default function OperationalModuleFields(props:Props){
 const {value,catalog,onChange,readOnly}=props,set=(patch:Partial<Report>)=>onChange({...value,...patch});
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
  const crew:Record<string,number>=value.crew||emptyCrew(),data=normalizeAcompData(value);
  const total=Object.values(crew).reduce<number>((sum,item)=>sum+Number(item||0),0);
  const contractors=list(catalog,'contratista').filter(item=>!item.department_id||item.department_id===value.department_id);
  const foremen=list(catalog,'capataz').filter(item=>!item.department_id||item.department_id===value.department_id);
  const activities=catalog.filter(item=>item.active&&['actividad','servicio'].includes(item.kind)&&(!!item.department_id&&item.department_id===value.department_id));
  const activityMatch=activities.find(item=>normalizeAcompCatalog(item.name)===normalizeAcompCatalog(data.activity));
  const totalMinutes=data.details.reduce((sum,item)=>sum+(acompIntervalMinutes(item)||0),0);
  const timeline=data.details.map(item=>{
   const start=minutes(item.start_time||null),end=minutes(item.end_time||null);
   if(start===null||end===null)return null;
   const absoluteStart=start+(item.start_next_day?1440:0),absoluteEnd=end+(item.end_next_day?1440:0);
   return absoluteEnd>absoluteStart?{start:absoluteStart,end:absoluteEnd}:null;
  }).filter((item):item is {start:number;end:number}=>Boolean(item)).sort((a,b)=>a.start-b.start);
  const clockLabel=(value:number)=>`${String(Math.floor((value%1440)/60)).padStart(2,'0')}:${String(value%60).padStart(2,'0')}${value>=1440?' (+1 día)':''}`;
  const coverage=timeline.length?`${clockLabel(timeline[0].start)} – ${clockLabel(timeline[timeline.length-1].end)}`:'Pendiente de horarios';
  const setData=(patch:Partial<AccompanimentData>)=>set({accompaniment_data:{...data,...patch}});
  const changeDetail=(index:number,patch:Partial<AccompanimentInterval>)=>setData({details:data.details.map((item,i)=>i===index?{...item,...patch}:item)});
  const updateCrew=(key:string,raw:string)=>set({crew:{...crew,[key]:Math.min(99,Math.max(0,Math.trunc(Number(raw)||0))) }});
  return <>
   <section className="operational-section wide acomp-v9" aria-labelledby="acomp-v9-context-title">
    <div className="operational-section-head"><div className="operational-icon teal"><Users/></div><div><h3 id="acomp-v9-context-title">Cuadrilla y visita</h3><p>Datos comunes de la cuadrilla y de la visita. Se registran una sola vez.</p></div></div>
    {readOnly?<RecordFacts layout="facts-visit" items={[
     ['Contratista',value.contractor],['Capataz / responsable',value.foreman],
     ['Ubicación base',data.base],['Zona de trabajo',data.work],['Actividad operativa',data.activity],
     [`SST atendidas (${data.ssts.length})`,data.ssts.join(', ')]
    ]}/>:<>
    <datalist id="acomp-contractors">{contractors.map(item=><option key={item.id} value={item.name}/>)}</datalist>
    <datalist id="acomp-foremen">{foremen.map(item=><option key={item.id} value={item.name}/>)}</datalist>
    <div className="module-grid acomp-v9-header-grid">
     <Field title="Contratista *" hint="Selecciona una contratista existente o escribe un nombre nuevo."><input list="acomp-contractors" value={value.contractor||''} maxLength={150} onChange={e=>set({contractor:e.target.value})} placeholder="Seleccionar o escribir contratista"/></Field>
     <Field title="Capataz / responsable *"><input list="acomp-foremen" value={value.foreman||''} onChange={e=>set({foreman:e.target.value})} placeholder="Buscar responsable"/></Field>
     <Field title="Ubicación base"><input value={data.base} onChange={e=>setData({base:e.target.value})} placeholder="Base de salida de la cuadrilla"/></Field>
     <Field title="Zona de trabajo"><input value={data.work} onChange={e=>setData({work:e.target.value})} placeholder="Zona o sector de trabajo"/></Field>
    </div>
    <div className="module-grid acomp-v9-common-grid">
     <Field title="Actividad operativa *" hint={activityMatch&&data.activity_catalog_id===activityMatch.id?'Actividad vinculada al catálogo autorizado.':'Selecciona o escribe una actividad.'}><DepartmentActivity listId="acomp-activities" catalog={catalog} departmentId={value.department_id} label="Actividad operativa" department={props.departmentName||''} value={data.activity} onPick={selected=>{const match=activities.find(item=>normalizeAcompCatalog(item.name)===normalizeAcompCatalog(selected));setData({activity:selected,activity_catalog_id:match?.id||null,activity_department_id:match?.department_id??null})}}/></Field>
     <Field title={`SST atendidas (${data.ssts.length})`} hint="Opcional. Separa los identificadores con coma, punto y coma o salto de línea."><textarea rows={3} value={data.ssts.join('\n')} onChange={e=>setData({ssts:parseSsts(e.target.value)})} placeholder="Ej.: 5040887, 5040888, 5040889"/></Field>
    </div>
    </>}
    {value.id&&(!value.accompaniment_data||!Array.isArray(value.accompaniment_data.details))&&<div className="inline-warning"><AlertTriangle size={16}/><span>Este registro fue creado con el formato anterior. Su información histórica se conserva; completa la actividad operativa y revisa los intervalos antes de reenviarlo.</span></div>}
   </section>
   <section className="operational-section wide acomp-v9">
    <div className="operational-section-head"><div className="operational-icon blue"><Users/></div><div><h3>Composición de la cuadrilla</h3><p>Indica una sola vez cuántas personas de cada rol acompañaste.</p></div><div className="metric-chip"><b>{total}</b><span>{total===1?'persona':'personas'}</span></div></div>
    {readOnly?<RecordFacts layout="facts-crew" items={ACOMP_ROLE_FIELDS.map(([key,label])=>[label,Number(crew[key]||0)])}/>:
    <div className="crew-panel acomp-v9-crew"><div className="crew-grid">{ACOMP_ROLE_FIELDS.map(([key,label])=><Field title={label} key={key}><input type="number" min="0" max="99" step="1" value={Number(crew[key]||0)} onChange={e=>updateCrew(key,e.target.value)}/></Field>)}</div></div>}
   </section>
   <section className="operational-section wide acomp-v9">
    <div className="operational-section-head"><div className="operational-icon green"><Clock3/></div><div><h3>Cronología de la visita</h3><p>Una tarjeta por intervalo o hito observado durante el día. La actividad operativa se hereda de la cabecera.</p></div><div className="metric-chip"><b>{data.details.length}</b><span>{data.details.length===1?'intervalo':'intervalos'}</span></div></div>
    <div className="acomp-v9-details">{data.details.map((item,index)=>{
     const elapsed=acompIntervalMinutes(item);
     if(readOnly)return <article key={index} className="record-line">
      <RecordFacts layout="facts-interval" items={[
       [`Intervalo ${String(index+1).padStart(2,'0')}`,item.type],
       ['Inicio',clockText(item.start_time,item.start_next_day)],
       ['Fin',clockText(item.end_time,item.end_next_day)],
       ['Duración',formatDuration(elapsed)],
       ['Actividad observada',item.description],['Incidencias',item.incident]
      ]}/>
     </article>;
     return <article className="journey-card acomp-v9-detail" key={index}>
      <header className="acomp-v9-interval-head"><div><span>INTERVALO {String(index+1).padStart(2,'0')}</span></div>{data.details.length>1&&<div className="journey-card-tools"><button type="button" aria-label={`Eliminar intervalo ${index+1}`} onClick={()=>setData({details:data.details.filter((_,i)=>i!==index)})}><Trash2 size={16}/></button></div>}</header>
      <div className="module-grid acomp-v9-detail-grid">
       <Field title="Tipo de registro *"><select value={item.type} onChange={e=>changeDetail(index,{type:e.target.value})}>{ACOMP_TYPE_OPTIONS.map(type=><option key={type} value={type}>{type}</option>)}</select></Field>
       <Field title="Hora de inicio *"><Time24Input label={`Inicio intervalo ${index+1}`} value={item.start_time||''} onChange={start_time=>changeDetail(index,{start_time})}/></Field>
       <label className="next-day-toggle acomp-v9-next-day"><input type="checkbox" aria-label={`Inicio al día siguiente, intervalo ${index+1}`} checked={Boolean(item.start_next_day)} onChange={e=>changeDetail(index,{start_next_day:e.target.checked})}/>Día siguiente</label>
       <Field title="Hora de fin *"><Time24Input label={`Fin intervalo ${index+1}`} value={item.end_time||''} onChange={end_time=>changeDetail(index,{end_time})}/></Field>
       <label className="next-day-toggle acomp-v9-next-day"><input type="checkbox" aria-label={`Fin al día siguiente, intervalo ${index+1}`} checked={Boolean(item.end_next_day)} onChange={e=>changeDetail(index,{end_next_day:e.target.checked})}/>Día siguiente</label>
       <Field title="Duración"><input value={formatDuration(elapsed)} readOnly aria-label={`Duración del intervalo ${index+1}`}/></Field>
      </div>
      <div className="module-grid acomp-v9-description-grid">
       <Field title="Descripción de la actividad observada *"><textarea rows={3} value={item.description} onChange={e=>changeDetail(index,{description:e.target.value})} placeholder="Trabajo realizado o avance"/></Field>
       <Field title="Incidencias operativas"><textarea rows={3} value={item.incident} onChange={e=>changeDetail(index,{incident:e.target.value})} placeholder="Novedades o hallazgos"/></Field>
      </div>
     </article>;
    })}</div>
    {!readOnly&&<button type="button" className="btn light journey-add acomp-v9-add" onClick={()=>setData({details:[...data.details,emptyAcompInterval()]})}><Plus size={16}/> Agregar intervalo</button>}
    <div className="journey-summary acomp-v9-summary"><Clock3 size={18}/><div><b>{data.details.length} {data.details.length===1?'intervalo registrado':'intervalos registrados'}</b><span>Tiempo total documentado: {formatDuration(totalMinutes||null)} · Tramo acompañado: {coverage} · No se suman estos intervalos al módulo Tareo.</span></div></div>
   </section>
   {readOnly?<RecordFacts items={[['Observaciones generales del acompañamiento',value.comments]]}/>:
   <section className="operational-section wide acomp-v9">
    <div className="operational-section-head compact"><div className="operational-icon slate"><MapPin/></div><div><h3>Observaciones generales</h3><p>Comentarios que aplican a toda la visita, no a un intervalo específico.</p></div></div>
    <Field title="Observaciones generales del acompañamiento" wide><textarea rows={3} value={value.comments||''} onChange={e=>set({comments:e.target.value})} placeholder="Comentarios generales, compromisos o medidas adoptadas."/></Field>
   </section>}
  </>;
 }
 const displacements=salidaDisplacements(value);
 const scoped=(kind:string)=>list(catalog,kind).filter(item=>!item.department_id||item.department_id===value.department_id);
 const contractors=scoped('contratista'),foremen=scoped('capataz');
 const activities=catalog.filter(item=>item.active&&['actividad','servicio'].includes(item.kind)&&(!!item.department_id&&item.department_id===value.department_id));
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
  else{patch.start_time='';patch.end_time='';patch.start_next_day=false;patch.arrival_next_day=false;patch.site_exit='';patch.base_arrival='';patch.site_exit_next_day=false;patch.base_arrival_next_day=false;patch.delay_reason='';if(status!=='REPROGRAMADA')patch.reschedule_at='';}
  changeDisplacement(index,patch);
 };
 const normalize=(text:string)=>text.trim().toLocaleLowerCase('es');
 return <>
  <section className="operational-section wide salida-v9" aria-label="Desplazamientos de cuadrillas">

   <datalist id="salida-contractors">{contractors.map(item=><option key={item.id} value={item.name}/>)}</datalist>
   <datalist id="salida-foremen">{foremen.map(item=><option key={item.id} value={item.name}/>)}</datalist>
   <div className="journey-cards salida-v9-cards">{displacements.map((item,index)=>{
    const status=item.status||'REALIZADA',travel=salidaElapsed(item),delay=clockDelta(item.scheduled_time||undefined,item.start_time||undefined,Boolean(item.start_next_day));
    const {stay,back,total,away}=returnMetrics(item);
    const showDelay=status==='REALIZADA'&&delay!==null&&delay>0;
    const activityMatch=activities.find(option=>normalize(option.name)===normalize(item.activity||''));
    return <article className="journey-card salida-v9-card" key={index}>
     <header className="salida-v9-card-head"><div><span>Desplazamiento {String(index+1).padStart(2,'0')} de {String(displacements.length).padStart(2,'0')}</span></div><div className="journey-card-tools">{!readOnly&&displacements.length>1&&<button type="button" aria-label={`Eliminar desplazamiento ${index+1}`} onClick={()=>updateDisplacements(displacements.filter((_,i)=>i!==index))}><Trash2 size={16}/></button>}</div></header>
     {readOnly?<>
      <RecordFacts layout="facts-trip" items={[
       ['Contratista',item.contractor],['Capataz / responsable',item.foreman],['SST asociado',item.sst],
       ['Actividad operativa',item.activity],['Estado operativo',status]
      ]}/>
      {status==='REALIZADA'?<RecordFacts layout="facts-hours" items={[
       ['Hora programada de salida de base',item.scheduled_time],
       ['Salida de base',clockText(item.start_time,item.start_next_day)],
       ['Llegada a obra (inicio)',clockText(item.end_time,item.arrival_next_day)],
       ['Salida de obra (fin)',clockText(item.site_exit,item.site_exit_next_day)],
       ['Llegada a base',clockText(item.base_arrival,item.base_arrival_next_day)]
      ]}/>:<RecordFacts layout="facts-reason" items={[
       ['Hora programada de salida de base',item.scheduled_time],['Motivo del estado',item.status_reason],
       ['Nueva fecha y hora',item.reschedule_at?.replace('T',' ')]
      ]}/>}
      <RecordFacts layout="facts-notes" items={[
       ['Motivo de demora',item.delay_reason],['Comentarios del desplazamiento',item.comments??item.incidents]
      ]}/>
     </>:<>
     {index===0&&<div className="salida-v9-note"><Truck size={16}/><span>Para enviar, indica contratista y responsable por desplazamiento y al menos un SST por reporte. Si corresponde, escribe SIN CAPATAZ.</span></div>}
     <div className="salida-primary-grid">
      <Field title="Contratista *" hint="Obligatorio al enviar el reporte."><input list="salida-contractors" required value={item.contractor||''} onChange={e=>changeDisplacement(index,{contractor:e.target.value})} placeholder="Buscar contratista"/></Field>
      <Field title="Capataz / responsable *" hint="Obligatorio al enviar; si no corresponde, indica SIN CAPATAZ."><input list="salida-foremen" required value={item.foreman||''} onChange={e=>changeDisplacement(index,{foreman:e.target.value})} placeholder="Nombre del capataz"/></Field>
     </div>
     <div className="salida-activity-grid">
      <Field title="SST asociado" hint="Al menos un desplazamiento debe incluir SST para enviar el reporte."><input value={item.sst||''} onChange={e=>changeDisplacement(index,{sst:e.target.value})} placeholder="N.º SST"/></Field>
      <Field title="Actividad operativa" hint="Opcional. Selecciona una actividad del catálogo de tu departamento."><DepartmentActivity listId={index===0?"salida-activities":undefined} catalog={catalog} departmentId={value.department_id} label="Actividad operativa" department={props.departmentName||''} value={item.activity||''} onPick={selected=>{const match=activities.find(option=>normalize(option.name)===normalize(selected));changeDisplacement(index,{activity:selected,activity_catalog_id:match?.id||null,activity_department_id:match?.department_id??null})}}/></Field>
     </div>
     <div className="salida-time-heading"><Clock3 size={16}/><strong>Horario del desplazamiento</strong></div>
      <div className={'salida-time-grid '+(status==='REALIZADA'?'is-realizada':'is-other')}>
      <Field title="Hora programada de salida de base"><Time24Input label={`Hora programada de salida de base ${index+1}`} value={item.scheduled_time||''} onChange={scheduled_time=>changeDisplacement(index,{scheduled_time})}/></Field>
      {status==='REALIZADA'&&<Field title="Salida de base *"><div className="salida-time-control"><Time24Input label={`Salida de base ${index+1}`} value={item.start_time||''} onChange={start_time=>changeDisplacement(index,{start_time})}/><span className="salida-next-day"><input aria-label={`Salida día siguiente ${index+1}`} type="checkbox" checked={Boolean(item.start_next_day)} onChange={e=>changeDisplacement(index,{start_next_day:e.target.checked})}/>Día siguiente</span></div></Field>}
      {status==='REALIZADA'&&<Field title="Llegada a obra (inicio) *"><div className="salida-time-control"><Time24Input label={`Llegada a obra (inicio) ${index+1}`} value={item.end_time||''} onChange={end_time=>changeDisplacement(index,{end_time})}/><span className="salida-next-day"><input aria-label={`Llegada día siguiente ${index+1}`} type="checkbox" checked={Boolean(item.arrival_next_day)} onChange={e=>changeDisplacement(index,{arrival_next_day:e.target.checked})}/>Día siguiente</span></div></Field>}
      {status==='REALIZADA'&&<Field title="Salida de obra (fin)"><div className="salida-time-control"><Time24Input label={`Salida de obra (fin) ${index+1}`} value={item.site_exit||''} onChange={site_exit=>changeDisplacement(index,{site_exit})}/><span className="salida-next-day"><input aria-label={`Salida de obra (fin) día siguiente ${index+1}`} type="checkbox" checked={Boolean(item.site_exit_next_day)} onChange={e=>changeDisplacement(index,{site_exit_next_day:e.target.checked})}/>Día siguiente</span></div></Field>}
      {status==='REALIZADA'&&<Field title="Llegada a base"><div className="salida-time-control"><Time24Input label={`Llegada a base ${index+1}`} value={item.base_arrival||''} onChange={base_arrival=>changeDisplacement(index,{base_arrival})}/><span className="salida-next-day"><input aria-label={`Llegada a base día siguiente ${index+1}`} type="checkbox" checked={Boolean(item.base_arrival_next_day)} onChange={e=>changeDisplacement(index,{base_arrival_next_day:e.target.checked})}/>Día siguiente</span></div></Field>}
      <Field title="Estado operativo"><select className="salida-status-select" value={status} onChange={e=>setStatus(index,e.target.value as 'REALIZADA'|'CANCELADA'|'REPROGRAMADA'|'NO REALIZADA')}><option value="REALIZADA">REALIZADA</option><option value="CANCELADA">CANCELADA</option><option value="REPROGRAMADA">REPROGRAMADA</option><option value="NO REALIZADA">NO REALIZADA</option></select></Field>
     </div>
     {status!=='REALIZADA'&&<div className="salida-conditional-grid">
      <Field title="Motivo del estado *"><input value={item.status_reason||''} onChange={e=>changeDisplacement(index,{status_reason:e.target.value})} placeholder="Motivo de cancelación, reprogramación o no realización"/></Field>
      {status==='REPROGRAMADA'&&<Field title="Nueva fecha y hora *"><input type="datetime-local" value={item.reschedule_at||''} onChange={e=>changeDisplacement(index,{reschedule_at:e.target.value})}/></Field>}
     </div>}
     {showDelay&&<Field title="Motivo de demora (opcional)" wide><input value={item.delay_reason||''} onChange={e=>changeDisplacement(index,{delay_reason:e.target.value})} placeholder="Motivo de la demora"/></Field>}
     <Field title="Comentarios del desplazamiento" wide><textarea rows={2} value={item.comments??item.incidents??''} onChange={e=>changeDisplacement(index,{comments:e.target.value,incidents:e.target.value})} placeholder="Observaciones del desplazamiento"/></Field>
     </>}
     <div className="salida-metrics"><span>Traslado de ida: <b>{formatDuration(travel)}</b></span><span>Retraso frente a lo programado: <b>{delay===null?'—':delay>0?`${delay} min`:'A tiempo'}</b></span>
      {status==='REALIZADA'&&(item.site_exit||item.base_arrival)&&<>
       <span>Permanencia en campo: <b>{formatDuration(stay)}</b></span>
       <span>Retorno: <b>{formatDuration(back)}</b></span>
       <span>Traslado total (ida y retorno): <b>{formatDuration(total)}</b></span>
       <span>Fuera de base: <b>{formatDuration(away)}</b></span>
      </>}
     </div>
     {status==='REALIZADA'&&travel===0&&<div className="inline-warning"><AlertTriangle size={16}/><span>El tiempo de traslado es cero minutos. Verifica las horas o marca Día siguiente.</span></div>}
     {!readOnly&&activityMatch&&<small className="salida-catalog-match">Actividad vinculada al catálogo: {activityMatch.name}</small>}
    </article>;
   })}</div>
   {!readOnly&&<button type="button" className="btn light journey-add" onClick={()=>updateDisplacements([...displacements,emptyDisplacement()])}><Plus size={16}/> Agregar desplazamiento</button>}
  </section>
  {readOnly?<RecordFacts items={[['Observaciones generales del reporte',value.journey_comment]]}/>:
  <section className="operational-section wide salida-general-section">
   <div className="operational-section-head compact"><div className="operational-icon slate"><MapPin/></div><div><h3>Observaciones generales del reporte</h3><p>Comentarios que aplican a todos los desplazamientos.</p></div></div>
   <Field title="Observaciones generales" wide><textarea rows={3} value={value.journey_comment||''} onChange={e=>set({journey_comment:e.target.value})} placeholder="Comentarios generales del reporte de Salidas"/></Field>
  </section>}
  {value.review_comment&&<div className="salida-review-comment"><b>Observación del revisor</b><span>{value.review_comment}</span></div>}
 </>;

}
