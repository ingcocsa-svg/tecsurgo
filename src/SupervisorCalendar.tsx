import {useEffect,useMemo,useState} from 'react';
import {CalendarDays,Check,ChevronDown,ChevronLeft,ChevronRight,RefreshCw,Search} from 'lucide-react';
import type {Department,Profile,Report} from './types';
import {supabase} from './supabase';
import type {Data} from './goals360';
import {calendarDays,moduleNames,states,hasRecord,type ModuleFilter} from './calendarDays';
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
