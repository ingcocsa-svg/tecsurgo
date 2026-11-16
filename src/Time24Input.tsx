// Text plus numeric keyboard avoids Android's native time dialog and clipped buttons.
export default function Time24Input({label,value,onChange}:{label:string;value:string;onChange:(value:string)=>void}){
 return <input aria-label={label} type="text" inputMode="numeric" autoComplete="off" placeholder="HH:MM" maxLength={5} value={value.slice(0,5)}
  onChange={e=>{const raw=e.target.value;if(/^[0-9:]{0,5}$/.test(raw))onChange(raw)}}
  onBlur={()=>{if(/^\d{4}$/.test(value))onChange(value.slice(0,2)+':'+value.slice(2));else if(/^\d{1}:\d{2}$/.test(value))onChange('0'+value)}} pattern="([01][0-9]|2[0-3]):[0-5][0-9]"/>;
}
