import RecordFacts,{clockText} from './RecordFacts';
import DepartmentActivity from './DepartmentActivity';
import {ClipboardList,Clock3,Plus,Trash2} from 'lucide-react';
import type {ReactNode} from 'react';
import type {Catalog,Report} from './types';
import {parameters} from './types';
import {assessActivity,mergeJourneyActivity,nextJourneyBlock,updateJourneyTime,datePlus,normalizeTareoReference,tareoReferenceInfo} from './tareoExecution';
import {formatDuration} from './utils';
import Time24Input from './Time24Input';

type Props={readOnly?:boolean;header:Partial<Report>;activities:Partial<Report>[];records:Report[];catalog:Catalog[];onChange:(rows:Partial<Report>[])=>void;reservationReady:boolean;departmentName?:string};
const Field=({title,children,hint}:{title:ReactNode;children:ReactNode;hint?:string})=><label className="field"><span title={hint}>{title}</span>{children}{hint&&<small>{hint}</small>}</label>;
const guidance:Record<string,{detail:string;placeholder:string;comment:string}>={
 A:{detail:'Describe qué frente, cuadrilla o labor supervisaste.',placeholder:'Ej. Supervisión del avance de la cuadrilla en el frente de trabajo',comment:'Ej. Se detectó falta de señalización en el área.'},
 B:{detail:'Indica el punto de salida y el destino del traslado.',placeholder:'Ej. TECSUR – Surco',comment:'Ej. Llanta pinchada durante el traslado.'},
 C:{detail:'Indica el documento, coordinación o gestión que realizaste.',placeholder:'Ej. Elaboración del informe diario de avance',comment:'Ej. Se retrasó el informe por falta de información.'},
 D:{detail:'Indica el tema tratado o el propósito de la reunión/actividad.',placeholder:'Ej. Reunión de coordinación con Operaciones',comment:'Ej. La reunión se reprogramó por ausencia de un responsable.'},
 E:{detail:'Indica la inspección, charla, hallazgo o gestión QHSE realizada.',placeholder:'Ej. Inspección de seguridad en zona de trabajo',comment:'Ej. Se identificó un EPP deteriorado.'},
 F:{detail:'El parámetro F se registra automáticamente como almuerzo.',placeholder:'Almuerzo',comment:'Ej. Tiempo de espera adicional durante el almuerzo.'}
};

export default function TareoJourneyFields({readOnly,header,activities,records,catalog,onChange,reservationReady,departmentName}:Props){
 const jornada=header.jornada_date||header.work_date||'';
 const rows=activities.length?activities:[header];
 const reference=tareoReferenceInfo(departmentName);
 const canEdit=['borrador','observado'].includes(header.status||'borrador')&&!header.journey_status_mixed;
 const update=(index:number,patch:Partial<Report>)=>onChange(updateJourneyTime(rows,index,patch,jornada));
 const add=(parameter='A')=>onChange([...rows,{kind:'tareo',owner_id:header.owner_id,department_id:header.department_id,...nextJourneyBlock(rows[rows.length-1],jornada),status:header.status||'borrador',unit_name:header.unit_name||'',service_name:'',sst:'',parameter,task_detail:parameter==='F'?'Almuerzo':'',comments:'',journey_comment:rows[0]?.journey_comment??header.journey_comment??null,review_comment:header.review_comment||null,client_request_id:crypto.randomUUID()}]);
 const changeParameter=(index:number,parameter:string)=>{
  const row=rows[index];
  update(index,{parameter,task_detail:parameter==='F'?'Almuerzo':row.task_detail==='Almuerzo'?'':row.task_detail,service_name:parameter==='F'?'':row.service_name||'',sst:parameter==='F'?'':normalizeTareoReference(row.sst,reference.type)});
 };
 const remove=(index:number)=>{const row=rows[index];if(!canEdit||rows.length===1||(row.id&&row.execution_version!==1))return;onChange(rows.filter((_,i)=>i!==index))};
 const preparedRows=rows.map((row,index)=>{
  const draft={...mergeJourneyActivity(header,row),kind:'tareo' as const,jornada_date:jornada,work_date:row.work_date||jornada,status:header.status||'borrador'};
  const prepared=assessActivity([],draft).prepared;
  return prepared?{index,record:{...prepared,id:row.id||row.client_request_id||`local-${index}`} as Report}:null;
 }).filter((item):item is {index:number;record:Report}=>item!==null);
 const checks=rows.map((row,index)=>{
  const peers=preparedRows.filter(item=>item.index!==index).map(item=>item.record);
  return assessActivity([...records,...peers],{...mergeJourneyActivity(header,row),kind:'tareo',jornada_date:jornada,work_date:row.work_date||jornada,status:header.status||'borrador'});
 });
 const total=checks.reduce((sum,item)=>sum+(item.prepared?.duration_minutes||0),0);
 const intervals=checks.flatMap(item=>{
  const prepared=item.prepared;
  if(!prepared?.execution_start||!prepared.execution_end)return [];
  const start=Date.parse(prepared.execution_start),end=Date.parse(prepared.execution_end);
  return Number.isFinite(start)&&Number.isFinite(end)&&end>start?[{start,end}]:[];
 }).sort((a,b)=>a.start-b.start);
 let coveredUntil=Number.NEGATIVE_INFINITY,gapMinutes=0;
 for(const interval of intervals){if(Number.isFinite(coveredUntil)&&interval.start>coveredUntil)gapMinutes+=Math.round((interval.start-coveredUntil)/60000);coveredUntil=Math.max(coveredUntil,interval.end)}

 return <section className="journey-editor wide" aria-label="Parámetros de la jornada">
  {header.journey_status_mixed&&<div className="journey-warning" role="alert"><b>Jornada con estados históricos mixtos</b><span>Se conserva cada estado original. Esta jornada no puede modificarse ni aprobarse en bloque hasta regularizarse.</span></div>}
  {header.review_comment&&<div className="journey-observation" role="status"><b>Observación del jefe</b><span>{header.review_comment}</span></div>}
  <div className="journey-cards">{rows.map((row,index)=>{
   const check=checks[index],parameter=row.parameter||'A',detail=guidance[parameter]||guidance.A;
   const startDate=row.work_date||jornada;
   const endOtherDate=Boolean(row.end_date&&row.end_date!==startDate);
   const endDateValue=endOtherDate?row.end_date:(startDate?datePlus(startDate):'');
   if(readOnly){
    const ref=normalizeTareoReference(row.sst,reference.type);
    const dateLabel=(date:string)=>date.split('-').reverse().join('/');
    return <article className="record-line" key={row.id||row.client_request_id||index}>
     <RecordFacts layout="facts-task" items={[
      [`Parámetro ${String(index+1).padStart(2,'0')}`,parameter+' · '+(parameters.find(([code])=>code===parameter)?.[1]||'')],
      ['Horario',`${startDate!==jornada?dateLabel(startDate)+' ':''}${clockText(row.start_time)} – ${clockText(row.end_time)}${endOtherDate?' · '+dateLabel(endDateValue||''):''}`],
      ['Duración',formatDuration(check.prepared?.duration_minutes??null)],
      [reference.label,ref?reference.prefix+ref:''],
      ['Actividad operativa',row.service_name],
      ['Detalle de la tarea',row.task_detail],
      ['Comentarios / incidencias',row.comments]
     ]}/>
     {(check.problem||check.conflict)&&<p className="journey-error">{check.conflict||check.problem}</p>}
    </article>;
   }
   return <article className={'journey-card '+(check.problem||check.conflict?'has-error':'')} key={row.id||row.client_request_id||index}>
    <header className="journey-card-header"><div className="journey-card-heading"><span>Parámetro {String(index+1).padStart(2,'0')}</span><strong><ClipboardList size={20}/> Parámetro</strong></div><div className="journey-card-tools"><b>{formatDuration(check.prepared?.duration_minutes??null)}</b><button type="button" disabled={!canEdit||rows.length===1||(Boolean(row.id)&&row.execution_version!==1)} title={!canEdit?'Solo se quitan parámetros de borradores u observados.':rows.length===1?'La jornada debe conservar al menos un parámetro.':row.id&&row.execution_version!==1?'El parámetro histórico no se elimina desde este formulario.':'Quitar parámetro'} aria-label={`Quitar parámetro ${index+1}`} onClick={()=>remove(index)}><Trash2 size={16}/></button></div></header>
    <div className="journey-card-body">
    <div className="module-grid journey-time">
     <Field title="Parámetro *"><select aria-label={`Parámetro actividad ${index+1}`} value={parameter} onChange={e=>changeParameter(index,e.target.value)}>{parameters.map(([code,name])=><option key={code} value={code}>{code} · {name}</option>)}</select></Field>
     <Field title="Hora de inicio *"><Time24Input label={`Inicio actividad ${index+1}`} value={row.start_time||''} onChange={start_time=>update(index,{start_time})}/></Field>
     <Field title="Hora de fin *"><Time24Input label={`Fin actividad ${index+1}`} value={row.end_time||''} onChange={end_time=>update(index,{end_time})}/></Field>
     <label className="next-day-toggle"><input type="checkbox" aria-label={`Finaliza en otra fecha actividad ${index+1}`} checked={endOtherDate} onChange={e=>update(index,{end_date:e.target.checked?endDateValue:startDate})}/><span>Finaliza en otra fecha</span></label>
     {endOtherDate&&<Field title="Fecha de fin *"><input type="date" aria-label={`Fecha de fin actividad ${index+1}`} min={startDate||undefined} value={endDateValue} onChange={e=>update(index,{end_date:e.target.value})}/></Field>}
    </div>
    <div className="module-grid journey-metadata">
     {parameter!=='F'&&<Field title={reference.label} hint={reference.hint}><div className="journey-reference-control">{reference.prefix&&<span className="journey-reference-prefix">{reference.prefix}</span>}<input aria-label={`${reference.label} actividad ${index+1}`} value={normalizeTareoReference(row.sst,reference.type)} onChange={e=>update(index,{sst:normalizeTareoReference(e.target.value,reference.type)})} placeholder={reference.placeholder} maxLength={100}/></div></Field>}
     {parameter!=='F'&&<Field title={parameter==='A'?'Actividad operativa *':'Actividad operativa'} hint={parameter==='A'?'Obligatoria al enviar la jornada.':'Opcional según el tipo de actividad.'}><DepartmentActivity catalog={catalog} departmentId={header.department_id} label={`Actividad operativa ${index+1}`} department={departmentName||''} value={row.service_name||''} onPick={service_name=>update(index,{service_name})} required={parameter==='A'}/></Field>}
    </div>
    <div className="module-grid journey-detail">
     {parameter!=='F'?<Field title="Detalle de la tarea *" hint={detail.detail}><textarea required rows={2} value={row.task_detail||''} onChange={e=>update(index,{task_detail:e.target.value})} placeholder={detail.placeholder}/></Field>:<div className="journey-lunch-note"><b>Almuerzo</b><span>El detalle se registra automáticamente. No requiere actividad ni SST/INC.</span></div>}
     <Field title="Comentarios / incidencias" hint="Opcional. Registra novedades o dificultades si ocurrieron."><textarea rows={2} value={row.comments||''} onChange={e=>update(index,{comments:e.target.value})} placeholder={detail.comment}/></Field>
    </div>
    {(check.problem||check.conflict)&&<p className="journey-error">{check.conflict||check.problem}</p>}{!reservationReady&&<p className="journey-note">Comprobando horarios existentes…</p>}
    </div>
   </article>;
  })}</div>
  {!readOnly&&<button type="button" className="btn light journey-add" disabled={!canEdit} onClick={()=>add()}><Plus size={18}/> Agregar otro parámetro</button>}
  <div className="journey-summary"><Clock3 size={17}/><div><b>Resumen de jornada</b><span>{rows.filter(r=>r.start_time&&r.end_time).length} parámetros con horario · {formatDuration(total)} registrados</span></div></div>
  {gapMinutes>0&&<div className="journey-gap-warning" role="status">Hay {formatDuration(gapMinutes)} entre bloques sin clasificar. Revisa si corresponde agregar un parámetro, por ejemplo almuerzo (F).</div>}
  {readOnly?<RecordFacts items={[['Observación general de la jornada',rows[0]?.journey_comment??header.journey_comment]]}/>:<label className="field journey-general"><span>Observación general de la jornada</span><textarea rows={2} value={rows[0]?.journey_comment??header.journey_comment??''} onChange={e=>onChange(rows.map(row=>({...row,journey_comment:e.target.value}))) } placeholder="Incidencia o aclaración aplicable a toda la jornada"/></label>}
 </section>;
}
