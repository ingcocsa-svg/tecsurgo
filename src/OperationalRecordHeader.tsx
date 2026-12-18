import {Building2,CalendarDays,Layers3,UserRound} from 'lucide-react';
import type {Department,Profile,Report} from './types';
import {peruNow} from './tareoExecution';

type Props={
 readOnly?:boolean;
 value:Partial<Report>;
 owner:Profile|undefined;
 department:Department|undefined;
 onDateChange:(date:string)=>void;
};

export default function OperationalRecordHeader({readOnly,value,owner,department,onDateChange}:Props){
 const section=owner?.section_name?.trim();
 const isSalida=value.kind==='salida';
 const isAcompanamiento=value.kind==='acompanamiento';
 return <section className={'record-header-card wide '+(isSalida?'record-header-salida':isAcompanamiento?'record-header-acomp':'')} aria-label={isAcompanamiento?"Datos de fecha y asignación de la visita":isSalida?"Datos del reporte":"Datos del registro"}>
  <div className="record-header-grid">
   {readOnly?<div className="header-data"><span><CalendarDays size={16}/> Fecha</span><strong>{value.work_date?.split('-').reverse().join('/')||'—'}</strong></div>:
   <label className="header-data editable"><span><CalendarDays size={16}/> Fecha</span><input type="date" aria-label="Fecha" value={value.work_date||''} max={value.kind==='tareo'||isAcompanamiento?peruNow().date:undefined} disabled={value.kind==='tareo'&&Boolean(value.id)&&value.execution_version===1} onChange={event=>onDateChange(event.target.value)}/></label>}
   <div className="header-data"><span><UserRound size={16}/> Supervisor</span><strong>{owner?.full_name||'Perfil no disponible'}</strong></div>
   <div className={'header-data '+(!department?'missing':'')}><span><Building2 size={16}/> Departamento</span><strong>{department?.name||'No configurado en el perfil'}</strong></div>
   <div className={'header-data '+(!section?'missing':'')}><span><Layers3 size={16}/> Sección</span><strong>{section||'No configurada en Supabase'}</strong></div>
  </div>
  {!section&&<p className="record-header-warning">El perfil autenticado no tiene una Sección disponible en el modelo actual. No se ha sustituido por Unidad, cargo ni información ficticia.</p>}
 </section>;
}
