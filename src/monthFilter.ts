export type MonthFilterRecord={
 kind:string;
 work_date:string;
 jornada_date?:string|null;
};
export type MonthFilterOption={value:string;label:string};
const validMonth=(value:string)=>/^\d{4}-(0[1-9]|1[0-2])$/.test(value);

/** Builds a descending month list from available work dates through the current Peru month. */
export function buildMonthFilterOptions(records:readonly MonthFilterRecord[],currentMonth:string):MonthFilterOption[]{
 const current=validMonth(currentMonth)?currentMonth:'';
 if(!current)return [];
 const months=new Set<string>();
 for(const record of records){
  const workDate=record.kind==='tareo'?(record.jornada_date||record.work_date):record.work_date;
  const month=String(workDate||'').slice(0,7);
  if(validMonth(month))months.add(month);
 }
 const first=[...months].sort()[0]||current;
 let cursor=first;
 while(cursor<=current){
  months.add(cursor);
  const [year,month]=cursor.split('-').map(Number);
  cursor=month===12?String(year+1).padStart(4,'0')+'-01':String(year).padStart(4,'0')+'-'+String(month+1).padStart(2,'0');
 }
 months.add(current);
 return [...months].sort((a,b)=>b.localeCompare(a)).map(value=>{
  const label=new Intl.DateTimeFormat('es-PE',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(value+'-01T00:00:00.000Z'));
  return {value,label:label.charAt(0).toLocaleUpperCase('es-PE')+label.slice(1)};
 });
}
