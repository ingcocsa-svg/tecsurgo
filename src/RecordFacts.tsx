import type {ReactNode} from 'react';

type Fact = [label:string, value:ReactNode];

// Long text should wrap in full when reviewing a report, even on a phone.
export default function RecordFacts({items,layout=''}:{items:Fact[];layout?:string}){
 if(items.every(([,value])=>value==null||value===''))return null;
 return <dl className={'record-facts '+layout}>
  {items.map(([label,value])=><div key={label}>
   <dt>{label}</dt><dd>{value==null||value===''?'—':value}</dd>
  </div>)}
 </dl>;
}

export function clockText(time?:string|null,nextDay=false){
 return time ? time.slice(0,5)+(nextDay?' (+1 día)':'') : '—';
}
