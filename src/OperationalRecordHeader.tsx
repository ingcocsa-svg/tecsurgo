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
 return <section className="record-header-card wide" aria-labelledby="record-header-title">
  <div className="record-header-title"><div><span className="eyebrow">{value.kind==='salida'?'CABECERA DEL REPORTE':value.kind==='acompanamiento'?'CABECERA DEL ACOMPAÑAMIENTO':'CABECERA GENERAL'}</span><h3 id="record-header-title">{value.kind==='salida'?'Datos del reporte':value.kind==='acompanamiento'?'Cabecera del acompañamiento':'Datos del registro'}</h3></div><span className={'status '+(value.status||'borrador')}>{value.status||'borrador'}</span></div>
  <div className="record-header-grid">
   <label className="header-data editable"><span><CalendarDays size={16}/> {value.kind==='acompanamiento'?'Fecha del acompañamiento':'Fecha'}</span><input type="date" aria-label="Fecha" value={value.work_date||''} max={value.kind==='tareo'||value.kind==='acompanamiento'?peruNow().date:undefined} disabled={value.kind==='tareo'&&Boolean(value.id)&&value.execution_version===1} onChange={event=>onDateChange(event.target.value)}/></label>
   <div className="header-data"><span><UserRound size={16}/> Supervisor</span><strong>{owner?.full_name||'Perfil no disponible'}</strong></div>
   <div className={'header-data '+(!department?'missing':'')}><span><Building2 size={16}/> Departamento</span><strong>{department?.name||'No configurado en el perfil'}</strong></div>
   <div className={'header-data '+(!section?'missing':'')}><span><Layers3 size={16}/> Sección</span><strong>{section||'No configurada en Supabase'}</strong></div>
  </div>
  {!section&&<p className="record-header-warning">El perfil autenticado no tiene una Sección disponible en el modelo actual. No se ha sustituido por Unidad, cargo ni información ficticia.</p>}
 </section>;
}
