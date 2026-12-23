import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from 'esbuild'
const result=await build({entryPoints:['src/dashboard/metrics.ts'],bundle:true,platform:'node',format:'esm',write:false})
const {score,total,journeys,trips,visits,category,csv,historyPoint,monthsTo}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'))
const data={people:[{id:'A'},{id:'B'}],entries:[],days:[[],[],[]],closed:[]}
test('Un día por módulo, a la fecha de corte y con acompañamiento trimestral',()=>{
 const d={...data,days:[[['A','acompanamiento','2026-10-19']],[['A','tareo','2026-11-02'],['A','tareo','2026-11-02']],[['A','acompanamiento','2026-12-01']]]}
 const rows=score(d,'2026-11','2026-12-23',true)
 assert.deepEqual(rows[0].scores.map(x=>x.real),[1,0,1])
 assert.equal(rows[0].scores[2].goal,12)
 assert.equal(score(d,'2026-12','2026-12-23',false)[0].scores[2].real,2)
 assert.equal(score(d,'2026-12','2026-12-23',false)[0].scores[0].goal,15)
 assert.equal(historyPoint('2026-11',data,rows,'2026-12-23').state,'missing')
 assert.equal(monthsTo('2027-01','2024-01').length,12)
})
test('Excedentes no compensan brechas individuales y se excluyen metas cero',()=>{
 const t=total([[40,10],[2,10],[20,0]].map(([real,goal])=>({scores:[{real,goal}]})),0)
 assert.deepEqual(t,{rate:120,real:42,goal:20,n:2,ok:1,zero:0,gap:8})
})
test('Tareo agrupa por fecha de jornada y omite tiempos inválidos',()=>{
 const r={owner_id:'A',kind:'tareo',work_date:'2026-12-11',parameter:'A',duration_minutes:120}
 const j=journeys([r,{...r,work_date:'2026-12-12',jornada_date:r.work_date,parameter:'F',duration_minutes:30},{...r,owner_id:'B',duration_minutes:0}])
 assert.equal(j.excluded,1);assert.equal(j.rows[0].all,150)
})
test('Salidas excluye ciclos incompletos y calcula el retorno al día siguiente',()=>{
 const x={status:'REALIZADA',scheduled_time:'20:00',start_time:'20:30',end_time:'21:30',site_exit:'00:30',site_exit_next_day:true,base_arrival:'01:00',base_arrival_next_day:true}
 const t=trips([{kind:'salida',displacements:[x,{...x,base_arrival:''},{...x,status:'CANCELADA'}]}])
 assert.equal(t.items.length,2);assert.equal(t.rows.length,1);assert.equal(t.rows[0].delay,30)
 assert.deepEqual(t.rows[0].minutes,[60,180,30])
})
test('Anotaciones y esperas con cambio de día y CSV seguro',()=>{
 assert.equal(category('Sin incidencias.'),'')
 assert.equal(category('Falla de equipo'),'Fallas y equipos')
 const v=visits([{kind:'acompanamiento',accompaniment_data:{details:[{type:'ESPERA',start_time:'23:00',end_time:'00:30',end_next_day:true,incident:'Demora'}]}}])
 assert.equal(v[0].all,90);assert.equal(v[0].parts[0].group,'Demoras y esperas')
 assert.ok(csv([['=SUM(1)']]).includes("'=SUM"))
})
