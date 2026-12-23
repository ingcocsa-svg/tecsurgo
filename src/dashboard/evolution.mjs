const names=['Tareo','Salidas','Acompañamiento']
const colors=['#155ed1','#008477','#7746ca']
const short=['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Set','Oct','Nov','Dic']
const fmt=n=>n.toLocaleString('es-PE',{maximumFractionDigits:1})
const pct=n=>n==null?'—':fmt(n)+' %'
const stamp=k=>12*+k.slice(0,4)+Number(k.slice(-2))-1
const label=k=>short[stamp(k)%12]+' '+k.slice(0,4)
const q=k=>Math.floor(stamp(k)/3)
const valid=k=>/^20\d\d-(0[1-9]|1[0-2])$/.test(k)
const amount=x=>x&&x.goal>0?Math.min(120,x.real*100/x.goal):null
function prior(k,n){let d=stamp(k)-n;return Math.floor(d/12)+'-'+String(d%12+1).padStart(2,'0')}
export function window53(history,end,range){
 const data=new Map(history.map(r=>[r.month,r]))
 if(!history.length||!valid(end)||!['3','6','12','year'].includes(range)||history.some(r=>!valid(r.month)||!['partial','open','closed','missing'].includes(r.state)||r.values.length!==3||r.values.some(x=>x!=null&&(!Number.isFinite(x.goal)||!Number.isFinite(x.real)||x.real<0||x.goal<0)))||history.length!==data.size)throw Error('Historial inválido')
 const length=range==='year'?Number(end.slice(-2)):+range
 const months=Array.from({length},(_,i)=>prior(end,length-i-1))
 const first=history.map(x=>x.month).sort()[0];if(first>end)throw Error('Sin meses en el periodo')
 return months.filter(k=>!first||k>=first).map(month=>data.get(month)||{month,state:'missing',values:[null,null,null]})
}
export function delta53(rows,i,j){
 const a=rows[i],b=rows[i-1]
 if(!b||a.state!=='closed'||b.state!=='closed'||(j===2&&q(a.month)!==q(b.month)))return null
 const x=amount(a.values[j]),y=amount(b.values[j])
 return x==null||y==null?null:Math.round((x-y)*10)/10
}
const style=`
:host{display:block;min-width:0;width:100%;color:#122f51;font:13px/1.4 Inter,Arial,sans-serif;font-variant-numeric:tabular-nums}
*{box-sizing:border-box}button,select{font:inherit;cursor:pointer;color:inherit;background:none;border:none;padding:0}button:focus-visible,select:focus-visible{outline:2px solid #2474dd;outline-offset:2px}button:hover{color:#105dbd}.row,.key,nav{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.row{justify-content:space-between}h2{font-size:16px;letter-spacing:-.4px;margin:0}.sub,small{font-size:11px;color:#526d88}select{border:1px solid #d9e2ef;font-size:11px;padding:6px;border-radius:7px;background:white}.key{gap:5px;font-size:11px;font-weight:550;padding:5px 0}.key i{width:9px;height:9px;border-radius:50%;background:var(--color)}.key[aria-pressed=false]{text-decoration:line-through;color:#718297}.key[aria-pressed=false] i{background:#c3d0df}nav{gap:4px 14px;margin-top:6px}.big{padding:3px 7px;border:1px solid #d9e2ef;border-radius:7px;font-size:17px}svg{width:100%;display:block;overflow:visible}svg text{font:10px Inter,Arial,sans-serif;fill:#55708b}.grid{stroke:#e3ebf5}.curve{fill:none;stroke-width:2.6;stroke-linecap:round}.hit{cursor:pointer}.hit:focus-visible{outline:none;stroke:#83b2ec}.info{margin:4px 0;background:#f2f6fc;border-radius:9px;padding:8px 10px}.info b{font-size:12px}.info button{display:grid;grid-template-columns:minmax(108px,1fr) 1fr .7fr 14px;align-items:center;gap:5px;font-size:11px;text-align:right;width:100%;padding:4px 1px;border-bottom:1px solid #e1e9f3}.info button:last-child{border:none}.info button:disabled{cursor:default}.info button span:first-child{text-align:left;font-weight:600}.info button:hover:not(:disabled){background:#fff}.info em{font-style:normal;color:#56728e;font-size:10px}.info strong{font-size:12px}.info small{display:block}.tip{font-size:10.5px;color:#516986;margin-top:6px}.meta{margin-left:auto;font-size:10px;color:#425e7e}.option{font-size:11px;color:#185cb7;font-weight:600}.partial{fill:#996513}.pt{transition:r .15s}.plot{min-width:0}.tag{font-size:10px;font-weight:600;color:#915714}.show .curve{animation:ink .57s ease-out both}.show .pt{animation:fade .38s ease-out both}@keyframes ink{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0)}}@keyframes fade{from{opacity:0}to{opacity:1}}@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}@media(min-width:410px) and (max-height:900px){.key{padding:2px 0}.info{padding:5px 10px}.info button{padding:2px}.tip{margin-top:4px}}@media print{button.big,select{display:none}.curve,.pt{animation:none!important}}
`
export function mountEvolution(host,config){
 const root=host.shadowRoot||host.attachShadow({mode:'open'})
 let state=config.state||{range:'6',visible:[0,1,2]},rows,index,width
 const val=(i,j)=>rows[i]?.state==='missing'?null:amount(rows[i]?.values[j])
 function detail(){
  let r=rows[index],date=r.month
  const box=root.querySelector('.info')
  box.innerHTML='<div class="row"><b>'+label(date)+' · '+({closed:'Cerrado',open:'En curso',partial:'Provisional',missing:'Sin datos'})[r.state]+'</b><small>Real / meta '+(config.full?'completa':'al corte')+'</small></div>'+names.map((name,j)=>{
   if(!state.visible.includes(j))return ''
   const a=r.values[j],p=val(index,j),d=delta53(rows,index,j)
   return '<button data-open="'+j+'" '+(p==null?'disabled':'')+'><span style="color:'+colors[j]+'">'+name+'</span><span>'+(p==null?'—':fmt(a.real)+' / '+fmt(a.goal))+'</span><strong>'+pct(p)+(d==null?'':'<small>'+(d>0?'+':'')+fmt(d)+' pp</small>')+'</strong><em>'+(p==null?'':'›')+'</em></button>'
  }).join('')
  root.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>config.onDetail?.(date,+b.dataset.open))
  root.querySelectorAll('.pt').forEach(p=>p.setAttribute('r',+p.dataset.idx===index?4.8:3.3))
  root.querySelector('.cursor').setAttribute('x',root.querySelectorAll('.hit')[index].getAttribute('x'))
 }
 function paint(animate=false){
  width=Math.max(248,Math.floor(host.clientWidth));let w=width,h=config.large?255:(window.innerHeight<=900&&width>=400?147:Math.max(165,Math.min(195,Math.round(w*.335)))),left=35,right=w-8,top=12,bottom=h-24,n=rows.length,step=(right-left)/n
  const x=i=>left+step*(i+.5),y=v=>bottom-v*(bottom-top)/120
  let svg='<rect class="cursor" y="3" width="'+step+'" height="'+(bottom+1)+'" rx="6" fill="#f5f8fd"/>'
  for(let k of [0,30,60,90,120]){
   svg+='<path class="grid" d="M'+left+' '+y(k)+'H'+right+'"/><text x="'+(left-5)+'" y="'+(y(k)+3)+'" text-anchor="end">'+k+'%</text>'
  }
  svg+='<path d="M'+left+' '+y(100)+'H'+right+'" stroke="#627e99" stroke-dasharray="5 4"/>'
  rows.forEach((r,i)=>{
   if(i&&q(rows[i-1].month)!==q(r.month)&&state.visible.includes(2))svg+='<path d="M'+(x(i)-step/2)+' 8V'+bottom+'" stroke="#ad90d7" stroke-dasharray="2 3"/>'
   if(i===n-1||step>=31||i%2===0&&i!==n-2)svg+='<text x="'+x(i)+'" y="'+(h-6)+'" text-anchor="middle">'+(step>57?label(r.month):short[stamp(r.month)%12])+'</text>'
  })
  for(const j of state.visible){
   for(let i=0;i<n;i++){
    const v=val(i,j),prev=val(i-1,j);if(v==null)continue
    if(prev!=null&&(j!==2||q(rows[i-1].month)===q(rows[i].month))){
     const cx=(x(i)+x(i-1))/2,curve=n>=3?'C'+cx+' '+y(prev)+' '+cx+' '+y(v)+' '+x(i)+' '+y(v):'L'+x(i)+' '+y(v)
     svg+='<path class="curve" d="M'+x(i-1)+' '+y(prev)+curve+'" stroke="'+colors[j]+'" '+(rows[i].state!=='closed'||rows[i-1].state!=='closed'?'stroke-dasharray="6 5"':'')+'/>'
    }
    svg+='<circle class="pt" data-idx="'+i+'" cx="'+x(i)+'" cy="'+y(v)+'" fill="'+(rows[i].state==='closed'?colors[j]:'#fff')+'" stroke="'+colors[j]+'" stroke-width="2" r="4"/>'
   }
  }
  rows.forEach((r,i)=>{svg+='<rect class="hit" data-i="'+i+'" tabindex="0" role="button" aria-label="'+label(r.month)+'" x="'+(x(i)-step/2)+'" y="0" width="'+step+'" height="'+h+'" fill="transparent"/>'})
  root.querySelector('.plot').innerHTML='<svg class="'+(animate?'show':'')+'" viewBox="0 0 '+w+' '+h+'" aria-label="Cumplimiento por mes, escala hasta 120 %">'+svg+'</svg>'
  root.querySelectorAll('.hit').forEach(b=>{
   let i=+b.dataset.i
   const set=()=>{if(index!==i){index=i;state.month=rows[i].month;detail()}}
   b.onpointerenter=b.onfocus=set
   b.onclick=()=>{set();config.onDetail?.(rows[i].month,state.visible.length===1?state.visible[0]:null)}
   b.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();b.onclick()}}
  })
  detail()
 }
 function render(){
  rows=window53(config.history,config.end,state.range)
  index=rows.findIndex(x=>x.month===state.month);if(index<0)index=rows.length-1
  root.innerHTML='<style>'+style+'</style><div class="row"><h2>Evolución del cumplimiento</h2><div class="row"><select aria-label="Ventana de meses">'+['3','6','12','year'].map(k=>'<option value="'+k+'" '+(k===state.range?'selected':'')+'>'+(k==='year'?'Año en curso':'Últimos '+k+' meses')+'</option>').join('')+'</select>'+(config.expand?'<button class="big" title="Ampliar gráfico" aria-label="Ampliar gráfico">⤢</button>':'')+'</div></div><nav>'+names.map((name,j)=>'<button class="key" style="--color:'+colors[j]+'" aria-pressed="'+state.visible.includes(j)+'"><i></i>'+name+'</button>').join('')+'<span class="meta">┄ Meta 100 %</span></nav><div class="plot"></div><div class="info"></div><div class="tip">'+(rows.some(x=>x.state==='partial')?rows.filter(x=>x.state==='partial').map(x=>label(x.month)).join(', ')+' sin cierre confirmado. ':'')+'Trazo discontinuo para cortes abiertos o parciales. Acompañamiento es trimestral.</div><div class="between row tip"><span>'+rows.filter(x=>x.state!=='missing').length+(rows.filter(x=>x.state!=='missing').length===1?' mes con datos · ':' meses con datos · ')+label(rows[0].month)+' – '+label(rows.at(-1).month)+'</span><button class="option">Ver historial</button></div>'
  if(config.expand)root.querySelector('.big').onclick=config.expand
  root.querySelector('select').onchange=e=>{state.range=e.target.value;render()}
  root.querySelector('.option').onclick=()=>config.onHistory?.(rows,state.visible)
  root.querySelectorAll('.key').forEach((b,j)=>b.onclick=()=>{
   if(state.visible.includes(j)){if(state.visible.length===1)return;state.visible=state.visible.filter(x=>x!==j)}else state.visible=[...state.visible,j].sort()
   render()
  })
  paint(true)
 }
 render()
 if(typeof ResizeObserver==="undefined")return ()=>root.replaceChildren()
 let frame=0;const observer=new ResizeObserver(()=>{if(host.clientWidth&&Math.max(248,Math.floor(host.clientWidth))!==width){cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>paint())}})
 observer.observe(host)
 return ()=>{cancelAnimationFrame(frame);observer.disconnect();root.replaceChildren()}
}
