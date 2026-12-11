import {useEffect,useMemo,useState} from 'react';
import {Activity,CalendarDays,CheckCircle2,Download,FileSpreadsheet,Filter,Users,X} from 'lucide-react';
import type {Department,Kind,Profile} from './types';
import type {ReportExportSelection} from './reportExport';

type Props={
 open:boolean;
 busy:boolean;
 error:string;
 departments:Department[];
 profiles:Profile[];
 supervisors:Profile[];
 initial:Partial<ReportExportSelection>;
 onClose:()=>void;
 onExport:(selection:ReportExportSelection)=>void;
};
const MODULES:Array<{value:Kind;title:string;description:string;icon:typeof Activity}>= [
 {value:'tareo',title:'Tareo diario',description:'Jornadas, parámetros, horarios, SST y comentarios.',icon:CalendarDays},
 {value:'salida',title:'Salidas de cuadrillas',description:'Cada desplazamiento, contratista, responsable y estado operativo.',icon:Activity},
 {value:'acompanamiento',title:'Acompañamiento',description:'Cuadrilla, cargos, SST e intervalos de trabajo.',icon:Users}
];

export default function ReportExportCenter({open,busy,error,departments,profiles,supervisors,initial,onClose,onExport}:Props){
 const [modules,setModules]=useState<Kind[]>(['tareo','salida','acompanamiento']);
 const [period,setPeriod]=useState<ReportExportSelection['period']>('todo');
 const [date,setDate]=useState('');
 const [month,setMonth]=useState('');
 const [from,setFrom]=useState('');
 const [to,setTo]=useState('');
 const [departmentId,setDepartmentId]=useState('');
 const [sectionId,setSectionId]=useState('');
 const [supervisorId,setSupervisorId]=useState('');
 const [status,setStatus]=useState<ReportExportSelection['status']>('todos');

 useEffect(()=>{
  if(!open)return;
  setModules(['tareo','salida','acompanamiento']);
  setPeriod(initial.period||'todo');
  setDate(initial.date||'');
  setMonth(initial.month||initial.date?.slice(0,7)||'');
  setFrom(initial.from||'');
  setTo(initial.to||'');
  setDepartmentId(initial.departmentId||'');
  setSectionId(initial.sectionId||'');
  setSupervisorId(initial.supervisorId||'');
  setStatus(initial.status||'todos');
 },[open]);

 const sections=useMemo(()=>{
  const values=new Map<string,string>();
  profiles.forEach(person=>{
   if(person.section_id&&person.section_name&&(!departmentId||person.department_id===departmentId))values.set(person.section_id,person.section_name);
  });
  return [...values].map(([id,name])=>({id,name})).sort((a,b)=>a.name.localeCompare(b.name,'es'));
 },[profiles,departmentId]);
 const supervisorOptions=useMemo(()=>supervisors.filter(person=>
  (!departmentId||person.department_id===departmentId)&&(!sectionId||person.section_id===sectionId)
 ),[supervisors,departmentId,sectionId]);
 const invalidRange=period==='rango'&&(!from||!to||from>to);
 const invalidPeriod=(period==='dia'&&!date)||(period==='mes'&&!/^\\d{4}-(0[1-9]|1[0-2])$/.test(month));
 const canSubmit=modules.length>0&&!invalidRange&&!invalidPeriod&&!busy;

 if(!open)return null;
 const toggleModule=(kind:Kind,checked:boolean)=>setModules(previous=>checked?[...previous,kind]:previous.filter(item=>item!==kind));
 const submit=()=>onExport({modules,period,date,month,from,to,departmentId,sectionId,supervisorId,status});

 return <div className="report-export-overlay" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget&&!busy)onClose()}} onKeyDown={event=>{if(event.key==='Escape'&&!busy)onClose()}}>
  <section className="report-export-dialog" role="dialog" aria-modal="true" aria-labelledby="report-export-title">
   <header className="report-export-header">
    <div className="report-export-title-icon"><FileSpreadsheet size={24}/></div>
    <div><span className="eyebrow">CENTRO DE EXPORTACIÓN</span><h2 id="report-export-title">Preparar Excel operativo</h2><p>Configura qué información deseas consolidar.</p></div>
    <button type="button" className="report-export-close" aria-label="Cerrar exportación" disabled={busy} onClick={onClose}><X size={20}/></button>
   </header>
   <div className="report-export-content">
    <section className="report-export-section">
     <div className="report-export-section-heading"><div><span className="report-export-step">01</span><h3>Módulos que se incluirán</h3></div><small>{modules.length} de 3 seleccionados</small></div>
     <div className="report-export-modules">
      {MODULES.map(item=>{
       const Icon=item.icon,checked=modules.includes(item.value);
       return <label key={item.value} className={'report-export-module '+(checked?'selected':'')}>
        <input type="checkbox" checked={checked} onChange={event=>toggleModule(item.value,event.target.checked)}/>
        <span className="report-export-module-icon"><Icon size={20}/></span>
        <span className="report-export-module-copy"><strong>{item.title}</strong><small>{item.description}</small></span>
        <CheckCircle2 size={19} className="report-export-module-check"/>
       </label>;
      })}
     </div>
     {!modules.length&&<p className="report-export-error">Selecciona al menos un módulo para continuar.</p>}
    </section>

    <section className="report-export-section">
     <div className="report-export-section-heading"><div><span className="report-export-step">02</span><h3>Periodo y filtros</h3></div><Filter size={17}/></div>
     <div className="report-export-grid">
      <label className="report-export-field"><span>Periodo</span><select value={period} onChange={event=>setPeriod(event.target.value as ReportExportSelection['period'])}>
       <option value="dia">Día seleccionado</option><option value="mes">Mes</option><option value="rango">Rango personalizado</option><option value="todo">Todo el historial</option>
      </select></label>
      {period==='dia'&&<label className="report-export-field"><span>Fecha</span><input type="date" value={date} onChange={event=>setDate(event.target.value)}/></label>}
      {period==='mes'&&<label className="report-export-field"><span>Mes y año</span><input type="month" value={month} onChange={event=>setMonth(event.target.value)}/></label>}
      {period==='rango'&&<>
       <label className="report-export-field"><span>Desde</span><input type="date" value={from} onChange={event=>setFrom(event.target.value)}/></label>
       <label className="report-export-field"><span>Hasta</span><input type="date" value={to} min={from||undefined} onChange={event=>setTo(event.target.value)}/></label>
      </>}
      <label className="report-export-field"><span>Departamento</span><select value={departmentId} onChange={event=>{setDepartmentId(event.target.value);setSectionId('');setSupervisorId('')}}><option value="">Todos los autorizados</option>{departments.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label className="report-export-field"><span>Sección</span><select value={sectionId} disabled={!sections.length} onChange={event=>{setSectionId(event.target.value);setSupervisorId('')}}><option value="">Todas las secciones</option>{sections.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label className="report-export-field"><span>Supervisor</span><select value={supervisorId} onChange={event=>setSupervisorId(event.target.value)}><option value="">Todos los supervisores autorizados</option>{supervisorOptions.map(item=><option key={item.id} value={item.id}>{item.full_name}</option>)}</select></label>
      <label className="report-export-field"><span>Estado de revisión</span><select value={status} onChange={event=>setStatus(event.target.value as ReportExportSelection['status'])}>
       <option value="todos">Todos los estados</option><option value="borrador">Borrador</option><option value="enviado">Enviado</option><option value="observado">Observado</option><option value="aprobado">Aprobado</option>
      </select></label>
     </div>
     {invalidRange&&<p className="report-export-error">Indica las dos fechas y verifica que «Desde» no sea posterior a «Hasta».</p>}
     {invalidPeriod&&<p className="report-export-error">Selecciona una fecha o un mes válido para continuar.</p>}
    </section>

    <section className="report-export-integrity">
     <span><CheckCircle2 size={19}/></span>
     <div><strong>Exportación completa de datos</strong><p>El archivo incluirá automáticamente una hoja de datos originales con todos los campos, incluidos identificadores, estados, revisiones y estructuras de cuadrillas, desplazamientos e intervalos. Los datos detallados también estarán organizados por módulo.</p></div>
    </section>
    <p className="report-export-security">Solo se exportarán los registros que tu cuenta tiene autorización para consultar. Esta operación no modifica información en la plataforma.</p>
    {error&&<p className="report-export-error" role="alert">{error}</p>}
   </div>
   <footer className="report-export-footer">
    <button type="button" className="btn subtle" disabled={busy} onClick={onClose}>Cancelar</button>
    <button type="button" className="btn primary" disabled={!canSubmit} onClick={submit}><Download size={17}/>{busy?'Preparando archivo…':'Generar Excel completo'}</button>
   </footer>
  </section>
 </div>;
}
