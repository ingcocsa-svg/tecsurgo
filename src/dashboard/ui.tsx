import {useEffect,useRef,type ReactNode} from 'react'
import {X} from 'lucide-react'
import {csv, pct, sum,dur} from './metrics'

export const colors=['#1665d8','#008578','#7950c9','#de9023','#c34570','#91a5bd']
export type Sheet={title:string,head:string[],rows:(string|number)[][],note?:string}
export type Open=(s:Sheet)=>void
export function download(sheet:Sheet){
 const url=URL.createObjectURL(new Blob([csv([sheet.head,...sheet.rows])],{type:'text/csv;charset=utf-8'}))
 const a=document.createElement('a')
 a.href=url;a.download='TecsurGo '+sheet.title+'.csv';a.click()
 setTimeout(()=>URL.revokeObjectURL(url),1000)
}
export function Options({items,value,set}:{items:string[],value:number,set:(i:number)=>void}){
 return <div className="d-options">{items.map((s,i)=><button key={s} aria-pressed={value===i} onClick={()=>set(i)}>{s}</button>)}</div>
}
export function Table({sheet}:{sheet:Sheet}){
 return <><div className="d-scroll"><table><thead><tr>{sheet.head.map((x,i)=><th key={i}>{x}</th>)}</tr></thead>
 <tbody>{sheet.rows.map((r,i)=><tr key={i}>{r.map((v,k)=><td key={k}>{v}</td>)}</tr>)}</tbody></table></div>
 {!sheet.rows.length&&<p>Sin registros para esta selección.</p>}</>
}
export function Modal({title,children,close}:{title:string,children:ReactNode,close:()=>void}){
 const ref=useRef<HTMLDialogElement>(null)
 useEffect(()=>{const d=ref.current!;if(d.showModal)d.showModal();else d.open=true;return ()=>d.close?.()},[])
 return <dialog ref={ref} aria-label={title} onCancel={close} onClick={e=>{if(e.target===ref.current)close()}}>
 <div><div className="d-row"><h2>{title}</h2><button onClick={close} aria-label="Cerrar detalle"><X size={18}/></button></div>{children}</div></dialog>
}
export function Bars({names,values,pick,count=false}:{names:string[],values:number[],pick?:(i:number)=>void,count?:boolean}){
 const total=sum(values)
 return total?<div>{values.map((x,i)=><button key={i} className="d-bar" disabled={!pick} onClick={()=>pick?.(i)}>
 <span>{names[i]}</span><span className="d-track"><i style={{width:x*100/total+'%',background:colors[i%6]}}/></span>
 <b>{count?x:dur(x)}</b><small>{pct(x*100/total)}</small></button>)}</div>:<p>Sin datos para esta selección.</p>
}
