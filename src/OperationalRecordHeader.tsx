import {Building2,CalendarDays,Layers3,UserRound} from 'lucide-react';
import type {Department,Profile,Report} from './types';
import {peruNow} from './tareoExecution';

type Props={
 value:Partial<Report>;
 owner:Profile|undefined;
 department:Department|undefined;
 onDateChange:(date:string)=>void;
};

export default function OperationalRecordHeader({value,owner,department,onDateChange}:Props){
 const section=owner?.section_name?.trim();
 const isSalida=value.kind==='salida';
 const isAcompanamiento=value.kind==='acompanamiento';
 return <section className={'record-header-card wide '+(isSalida?'record-header-salida':isAcompanamiento?'record-header-acomp':'')} aria-label={isAcompanamiento?"Datos de fecha y asignación de la visita":isSalida?"Datos del reporte":"Datos del registro"}>
  {!isAcompanamiento&&<div className="record-header-title"><div>{!isSalida&&<span className="eyebrow">CABECERA GENERAL</span>}<h3 id="record-header-title">{isSalida?'Datos del reporte':'Datos del registro'}</h3></div><span className={'status '+(value.status||'borrador')}>{value.status||'borrador'}</span></div>}
  <div className="record-header-grid">
   <label className="header-data editable"><span><CalendarDays size={16}/> {isAcompanamiento?'Fecha del acompañamiento':'Fecha'}</span><input type="date" aria-label="Fecha" value={value.work_date||''} max={value.kind==='tareo'||isAcompanamiento?peruNow().date:undefined} disabled={value.kind==='tareo'&&Boolean(value.id)&&value.execution_version===1} onChange={event=>onDateChange(event.target.value)}/></label>
   <div className="header-data"><span><UserRound size={16}/> Supervisor</span><strong>{owner?.full_name||'Perfil no disponible'}</strong></div>
   <div className={'header-data '+(!department?'missing':'')}><span><Building2 size={16}/> Departamento</span><strong>{department?.name||'No configurado en el perfil'}</strong></div>
   <div className={'header-data '+(!section?'missing':'')}><span><Layers3 size={16}/> Sección</span><strong>{section||'No configurada en Supabase'}</strong></div>
  </div>
  {!section&&<p className="record-header-warning">El perfil autenticado no tiene una Sección disponible en el modelo actual. No se ha sustituido por Unidad, cargo ni información ficticia.</p>}
 </section>;
}
