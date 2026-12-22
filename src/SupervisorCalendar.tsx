import {useEffect,useMemo,useState} from 'react';
import {CalendarDays,Check,ChevronDown,ChevronLeft,ChevronRight,RefreshCw,Search} from 'lucide-react';
import type {Department,Profile,Report,Kind} from './types';
import {supabase} from './supabase';
import {calculate,type Data} from './goals360';
import {calendarDays,moduleNames,states,hasRecord,isMissing,needsReview,type ModuleFilter} from './calendarDays';
import './supervisorCalendar.css';

type Props={
  people:Profile[];records:Report[];deps:Department[];today:string;anchor:string;
  busy:boolean;refresh:()=>void;showRecords:(id:string,day:string)=>void;
};
const monthLabel=new Intl.DateTimeFormat('es-PE',{month:'long',year:'numeric',timeZone:'UTC'});
const dateLabel=new Intl.DateTimeFormat('es-PE',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'});
const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const numberDay=(s:string)=>Number(s.slice(-2));
type Mode='missing'|'review'|'registered'|'complete'|'all';

function useCalendarGoals(month:string,records:Report[]){
  const [result,setResult]=useState<{month:string;data?:Data}>();
  useEffect(()=>{
    const controller=new AbortController();
    let active=true;
    setResult(undefined);
    const timer=window.setTimeout(()=>controller.abort(),15000);
    async function read(){
      try{
        if(!supabase) throw Error();
        const {data,error}=await supabase.rpc('read_goals360',{p_month:month+'-01'}).abortSignal(controller.signal);
        if(error||!Array.isArray(data?.people)||!Array.isArray(data.entries)||!Array.isArray(data.days)) throw Error();
        if(active)setResult({month,data});
      }catch{
        if(active)setResult({month});
      }finally{window.clearTimeout(timer)}
    }
    void read();
    return ()=>{active=false;window.clearTimeout(timer);controller.abort()};
  },[month,records]);
  return result?.month===month?result:undefined;
}

export default function SupervisorCalendar(props:Props){
  const [open,setOpen]=useState(false);
  return <div className="sc">
    <div className="sc-head">
      <button type="button" className="sc-toggle" aria-expanded={open} aria-controls="supervisor-month" onClick={()=>setOpen(!open)}>
        <span className="sc-icon"><CalendarDays size={22}/></span>
        <span><strong>Seguimiento por supervisor</strong><small>{props.people.length} supervisores · {open?'Ocultar calendario':'Ver calendario y registros pendientes'}</small></span>
        <ChevronDown size={19}/>
      </button>
      <button type="button" className="sc-refresh" aria-label="Actualizar datos" title="Actualizar datos" disabled={props.busy} onClick={props.refresh}>
        <RefreshCw size={16}/><span>Actualizar datos</span>
      </button>
    </div>
    <div id="supervisor-month" hidden={!open}>{open&&<Month {...props}/>}</div>
  </div>
}

function Month({people,records,deps,today,anchor,showRecords}:Props){
  const [selected,select]=useState(anchor);
  const [filter,setFilter]=useState<ModuleFilter>('both');
  const [mode,setMode]=useState<Mode>('missing');
  const [query,search]=useState('');
  useEffect(()=>{select(anchor)},[anchor]);
  const month=selected.slice(0,7);
  const result=useCalendarGoals(month,records);
  const goals=result?.data;
  const roster=useMemo(()=>people.filter(p=>normalize(p.full_name).includes(normalize(query)))
    .sort((a,b)=>a.full_name.localeCompare(b.full_name,'es')),[people,query]);
  const days=useMemo(()=>calendarDays(month,today,roster,records,goals,filter),[month,today,roster,records,goals,filter]);
  const gapsById=new Map<string,typeof days>();
  for(const d of days) for(const r of d.rows) if(r.missing){
    const gaps=gapsById.get(r.person.id)||[];
    gaps.push(d);
    gapsById.set(r.person.id,gaps);
  }
  const current=days.find(d=>d.day===selected) || days[0];
  const first=new Date(month+'-01');
  const offset=(first.getUTCDay()+6)%7;
  const quarterly=filter==='acompanamiento';
  const unverified=goals?roster.filter(p=>!goals.people.some(g=>g.id===p.id)).length:roster.length;
  const tabs:[Mode,string,number][]=[
    ...(!quarterly&&goals?[[ 'missing','Sin registro',current.missing] as [Mode,string,number]]:[]),
    ['review','Por corregir',current.review],
    quarterly||!goals?['registered','Con registro',current.registered]:['complete','Completos',current.complete],
    ['all','Todos',current.rows.length]
  ];
  const preferred=tabs.find(([key])=>key===mode);
  const active=preferred?.[2]?mode:tabs.find(([, ,count])=>count)?.[0]||'all';
  const listing=current.rows.filter(r=>active==='all'||r[active]);
  function move(step:number){
    const end=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+step+1,0)).toISOString().slice(0,10);
    select(end>today?today:end);
  }
  return <div className="sc-body">
    <div className="sc-toolbar">
      <div className="sc-nav">
        <button type="button" aria-label="Mes anterior" onClick={()=>move(-1)} disabled={month<='2000-01'}><ChevronLeft size={18}/></button>
        <strong aria-live="polite">{monthLabel.format(first)}</strong>
        <button type="button" aria-label="Mes siguiente" onClick={()=>move(1)} disabled={month>=today.slice(0,7)}><ChevronRight size={18}/></button>
        <button type="button" onClick={()=>select(today)}>Hoy</button>
      </div>
      <select aria-label="Módulo del calendario" value={filter} onChange={e=>{setFilter(e.target.value as ModuleFilter);setMode('missing')}}>
        <option value="both">Tareo y Salidas</option>
        {Object.entries(moduleNames).map(([key,name])=><option key={key} value={key}>{name}</option>)}
      </select>
      <label className="sc-search"><Search size={16}/><input type="search" aria-label="Buscar supervisor en el calendario" placeholder="Buscar supervisor" value={query} onChange={e=>search(e.target.value)}/></label>
    </div>
    {!result?<p role="status">Consultando el calendario laboral…</p>:<>
      {!goals?<p role="alert">No se pudieron validar las metas. Solo se muestran registros disponibles. Usa Actualizar datos para reintentar.</p>:
        unverified>0&&<p role="status">Sin meta verificable para {unverified} de {roster.length} supervisores. Se omiten sus faltantes.</p>}
      <div className="sc-layout">
        <div className="sc-month">
          <div className="sc-grid">
            {['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'].map(d=><span key={d}>{d}</span>)}
            {days.map(({day,laborable,missing,review,registered,complete},i)=>{
              const future=day>today;
              const count=quarterly||!goals?registered:missing;
              const detail=quarterly||!goals?'con registro':'sin registro';
              const label=dateLabel.format(new Date(day))+(day===today?', hoy':'')+(future?', fecha futura':
                (!laborable?', no laborable':'')+', '+count+' '+detail+', '+review+' por corregir');
              const tone=future?'future':quarterly||!goals?(count?'record':'off'):missing?'gap':review?'attention':complete&&unverified===0?'done':'off';
              return <button type="button" key={day} data-date={day} className={'sc-day '+tone}
                style={!i?{gridColumnStart:offset+1}:undefined} aria-label={label} title={label} aria-pressed={day===selected}
                aria-current={day===today?'date':undefined} disabled={future} onClick={()=>{select(day);setMode('missing')}}>
                <span>{numberDay(day)}</span>
                {!future&&<b>{count|| (tone==='done'?<Check size={16}/>:tone==='attention'?'!':'–')}{count>0&&review>0&&<i aria-hidden="true">!</i>}</b>}
              </button>
            })}
          </div>
          <div className="sc-key">{quarterly||!goals?<span><b>#</b> Con registro</span>:<>
            <span><b className="gap">#</b> Sin registro</span><span><b className="attention">!</b> Por corregir</span>
            <span><b className="done"><Check size={13}/></b> Completo</span></>}
            <span><b>–</b> {quarterly||!goals?'Sin registros':'Sin exigencia diaria'}</span>
          </div>
          <small>{!goals?'Se muestran personas con registros visibles.':quarterly?'El número indica supervisores con registro. La meta es trimestral.':
            'La cifra indica a cuántos supervisores les falta registrar. Las metas reducidas figuran en Todos.'}</small>
        </div>
        <div className="sc-detail">
          <div className="sc-date"><strong>{dateLabel.format(new Date(selected))}</strong>
            {selected===today?<span>En curso</span>:!current.laborable&&<span>No laborable</span>}</div>
          <div className="sc-tabs">
            {tabs.map(([key,title,count])=><button type="button" key={key} disabled={!count} aria-pressed={active===key} onClick={()=>setMode(key)}>{title} <b>{count}</b></button>)}
          </div>
          <div className="sc-list" key={[active,selected,filter,query].join('|')}>
            {selected===today&&current.missing>0&&<small className="sc-today">Los registros de hoy aún pueden completarse.</small>}
            {!listing.length&&<p>No hay supervisores con estos filtros.</p>}
            {listing.map(({person,items})=>{
              const gaps=gapsById.get(person.id)||[];
              return <details key={person.id} className="sc-person">
                <summary><span><strong>{person.full_name}</strong>
                  <small>{[deps.find(dep=>dep.id===person.department_id)?.name,person.section_name].filter(Boolean).join(' · ')}</small>
                  <span className="sc-badges">{items.map(i=><span key={i.kind} className={i.state}>{moduleNames[i.kind]} · {states[i.state]}</span>)}</span>
                  {items.map(i=>i.progress&&<small key={i.kind}>{moduleNames[i.kind]} · {i.progress}</small>)}
                </span><ChevronDown size={16}/></summary>
                <div className="sc-more">
                  {!!gaps.length&&<><strong>Días sin registro en el mes</strong><div>{gaps.map(d=>
                    <button type="button" key={d.day} aria-label={'Ver '+dateLabel.format(new Date(d.day))} onClick={()=>{select(d.day);setMode('missing')}}>{numberDay(d.day)}</button>)}</div></>}
                  {items.some(hasRecord)&&
                    <button type="button" onClick={()=>showRecords(person.id,selected)}>Ver registros del día <ChevronRight size={14}/></button>}
                  {!gaps.length&&!items.some(hasRecord)&&<small>Sin registros para esta fecha.</small>}
                </div>
              </details>
            })}
          </div>
        </div>
      </div>
      <small className="sc-note">El calendario usa los filtros de departamento, sección y supervisor. Por corregir incluye borradores, observados y estados mixtos.</small>
    </>}
  </div>
}

type PersonalProps={
  person:Profile;records:Report[];today:string;busy:boolean;refresh:()=>void;
  edit:(kind:Kind,day:string)=>void;
};
export function PersonalCalendar(props:PersonalProps){
  const [open,toggle]=useState(false);
  const own=useMemo(()=>props.records.filter(r=>r.owner_id===props.person.id),[props.records,props.person.id]);
  return <section className="sc sc-self" aria-label="Mi calendario de envíos">
    <div className="sc-head">
      <button className="sc-toggle" type="button" aria-expanded={open} aria-controls="personal-month" onClick={()=>toggle(!open)}>
        <span className="sc-icon"><CalendarDays size={22}/></span>
        <span><strong>Mi calendario de envíos</strong><small>{open?'Ocultar calendario':'Ver mi avance y fechas pendientes'}</small></span>
        <ChevronDown size={19}/>
      </button>
      {open&&<button type="button" className="sc-refresh" aria-label="Actualizar mi calendario" disabled={props.busy} onClick={props.refresh}>
        <RefreshCw size={16}/><span>Actualizar</span>
      </button>}
    </div>
    <div id="personal-month" hidden={!open}>{open&&<PersonalMonth {...props} records={own}/>}</div>
  </section>
}

function PersonalMonth({person,records,today,busy,edit}:PersonalProps){
  const [selected,select]=useState(today);
  const [filter,choose]=useState<ModuleFilter>('both');
  const month=selected.slice(0,7);
  const result=useCalendarGoals(month,records);
  const goals=result?.data;
  const first=new Date(month+'-01');
  const days=calendarDays(month,today,[person],records,goals,filter);
  const current=days.find(d=>d.day===selected)!;
  const pending=days.filter(d=>d.missing||d.review);
  const metrics=goals && calculate({...goals,people:goals.people.filter(p=>p.id===person.id)},month+'-01',today)[0]?.metrics;
  const label=(state:keyof typeof states)=>state==='enviado'?'Enviado':state==='missing'?'Sin registrar':states[state];
  function shift(step:number){
    const end=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+step+1,0)).toISOString().slice(0,10);
    select(end>today?today:end);
  }
  return <div className="sc-body">
    <div className="sc-toolbar">
      <div className="sc-nav">
        <button type="button" aria-label="Mes anterior" disabled={month<='2000-01'} onClick={()=>shift(-1)}><ChevronLeft size={18}/></button>
        <strong aria-live="polite">{monthLabel.format(first)}</strong>
        <button type="button" aria-label="Mes siguiente" disabled={month>=today.slice(0,7)} onClick={()=>shift(1)}><ChevronRight size={18}/></button>
        <button type="button" onClick={()=>select(today)}>Hoy</button>
      </div>
      <select aria-label="Módulo de mis envíos" value={filter} onChange={e=>choose(e.target.value as ModuleFilter)}>
        <option value="both">Tareo y Salidas</option>
        {Object.entries(moduleNames).map(([id,name])=><option key={id} value={id}>{name}</option>)}
      </select>
    </div>
    {!result?<p role="status">Consultando mis envíos…</p>:<>
      {!metrics&&<p role="alert">No se pudo validar tu meta. Solo se muestran registros disponibles. Pulsa Actualizar para reintentar.</p>}
      {metrics&&<div className="sc-progress">{(['tareo','salida','acompanamiento'] as const).map((k,i)=>{
        const m=metrics[i];
        return <span key={k}>{moduleNames[k]} <b>{m.sent} {m.goal?'de '+m.goal:'· sin meta'}</b> {i===2?'en el trimestre':'en el mes'}</span>;
      })}</div>}
      <div className="sc-layout">
        <div className="sc-month">
          <div className="sc-grid">
            {['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'].map(d=><span key={d}>{d}</span>)}
            {days.map(({day,rows,review,missing,registered},i)=>{
              const future=day>today;
              const tone=future?'future':missing?'gap':review?'attention':registered?'done':'off';
              const info=rows[0]?.items.map(item=>moduleNames[item.kind]+' '+label(item.state)).join(', ');
              return <button key={day} type="button" className={'sc-day '+tone} data-date={day}
                aria-label={dateLabel.format(new Date(day))+', '+(info||'fecha futura')} title={info}
                style={!i?{gridColumnStart:(first.getUTCDay()+6)%7+1}:undefined}
                aria-current={day===today?'date':undefined} aria-pressed={day===selected} disabled={future} onClick={()=>select(day)}>
                <span>{numberDay(day)}</span>
                {!future&&<b>{missing?'×':review?'!':registered?<Check size={16}/>:'–'}</b>}
              </button>;
            })}
          </div>
          <div className="sc-key"><span><b className="gap">×</b> Sin registrar</span>
            <span><b className="attention">!</b> Por enviar o revisar</span>
            <span><b className="done"><Check size={13}/></b> Enviado</span><span>– Sin exigencia diaria</span>
          </div>
          <small>{filter==='acompanamiento'?'La meta de Acompañamiento es trimestral.':'Las metas reducidas sin fechas fijas se controlan por cantidad.'}</small>
        </div>
        <div className="sc-detail">
          <div className="sc-date"><strong>{dateLabel.format(new Date(selected))}</strong>{selected===today&&<span>En curso</span>}</div>
          {current.rows[0]?.items.map(item=>{
            const action=isMissing(item)?'Registrar':item.state==='borrador'?'Continuar':item.state==='observado'?'Corregir':null;
            return <div className="sc-line" key={item.kind}>
              <div><strong>{moduleNames[item.kind]}</strong><span className="sc-badges"><span className={item.state}>{label(item.state)}</span></span></div>
              {action&&<button type="button" aria-label={action+' '+moduleNames[item.kind]} disabled={busy} onClick={()=>edit(item.kind,selected)}>{action}<ChevronRight size={15}/></button>}
              {item.state==='mixed'&&<small>Solicita la revisión de esta jornada.</small>}
            </div>;
          })}
          <div className="sc-more">
            <strong>{metrics?'Fechas pendientes':'Fechas por revisar'} · {pending.length}</strong>
            <div>{pending.map(d=>{
              const detail=d.rows[0].items.filter(i=>isMissing(i)||needsReview(i)).map(i=>moduleNames[i.kind]+' '+label(i.state)).join(', ');
              return <button type="button" key={d.day} aria-label={dateLabel.format(new Date(d.day))+', '+detail}
                title={detail} aria-pressed={d.day===selected} onClick={()=>select(d.day)}>{numberDay(d.day)}</button>;
            })}</div>
            <small>{pending.length?'Elige un día para ver qué te falta enviar.':metrics?'Sin envíos pendientes con fecha asignada.':'No se pudieron calcular faltantes.'}</small>
          </div>
        </div>
      </div>
    </>}
  </div>;
}
