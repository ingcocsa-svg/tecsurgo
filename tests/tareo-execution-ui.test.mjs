import {test,before} from 'node:test';
process.env.TZ='America/Lima';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {JSDOM,VirtualConsole} from 'jsdom';
import fs from 'node:fs/promises';
import path from 'node:path';
let code;
before(async()=>{const b=await build({entryPoints:['src/main.tsx'],bundle:true,write:false,format:'iife',platform:'browser',loader:{'.css':'empty'},define:{'import.meta.env.DEV':'true','process.env.NODE_ENV':'"production"','__APP_BUILD_VERSION__':'"abcdef123456"'},plugins:[{name:'local-only',setup(b){b.onLoad({filter:/[\\/]src[\\/]App\.tsx$/},async args=>({loader:'tsx',resolveDir:path.dirname(args.path),contents:(await fs.readFile(args.path,'utf8')).replace(/const demoRecords:Report\[\]=.*?;\r?\n/,'const demoRecords:Report[]=[];\n')}));b.onLoad({filter:/[\\/]src[\\/]supabase\.ts$/},()=>({loader:'js',contents:'export const configured=false;export const supabase=null;'}))}}]});code=b.outputFiles[0].text});
const pause=()=>new Promise(r=>setTimeout(r,100));
async function until(predicate){for(let n=0;n<150;n++){if(predicate())return;await pause()}throw new Error('No llegó el estado esperado')}
async function setup(){
 const errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
 const dom=new JSDOM('<div id="root"></div>',{url:'http://localhost:4173',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});const w=dom.window;
 // jsdom 27 lacks native dialog methods. Keep the open state observable in tests.
 const dialog=w.HTMLDialogElement.prototype;
 if(!dialog.showModal)dialog.showModal=function(){this.open=true};
 if(!dialog.close)dialog.close=function(){this.open=false};
 w.TextEncoder=TextEncoder;w.TextDecoder=TextDecoder;w.structuredClone=structuredClone;let uuidCounter=0;if(typeof w.crypto.randomUUID!=='function')Object.defineProperty(w.crypto,'randomUUID',{configurable:true,value:()=>`00000000-0000-4000-8000-${String(++uuidCounter).padStart(12,'0')}`});w.fetch=()=>{throw new Error('Sin red en pruebas')};w.eval(code);
 const click=async text=>{let target=text;if(text==='Agregar otra actividad')target='Agregar otro parámetro';if(text==='Guardar registro'){const state=[...w.document.querySelectorAll('label.field')].find(l=>l.querySelector('span')?.textContent==='Estado')?.querySelector('select');target=state?.value==='enviado'?'Enviar a revisión':'Guardar borrador'}const b=[...w.document.querySelectorAll('button')].find(x=>x.textContent.trim()===target);assert.ok(b,target);b.click();await pause();if(text==='Enviar a revisión'){await until(()=>w.document.querySelector('.submit-confirm-dialog'));const confirm=[...w.document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Sí, enviar a revisión');assert.ok(confirm);confirm.click();await pause()}};
 const fill=async(label,value)=>{const aliases={'Inicio (HH:MM)':'Inicio actividad 1','Fin (HH:MM)':'Fin actividad 1','Detalle de la tarea *':'Detalle de la tarea *'},resolved=aliases[label]||label;const input=w.document.querySelector(`[aria-label="${resolved}"]`)||[...w.document.querySelectorAll('label')].find(l=>l.querySelector('span')?.textContent===resolved)?.querySelector('input,textarea,select');assert.ok(input,resolved);const proto=input.tagName==='SELECT'?w.HTMLSelectElement.prototype:input.tagName==='TEXTAREA'?w.HTMLTextAreaElement.prototype:w.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);input.dispatchEvent(new w.Event(input.tagName==='SELECT'?'change':'input',{bubbles:true}));await pause()};
 await until(()=>w.document.querySelector('.demo-roles'));await click('Supervisor');await until(()=>w.document.querySelector('.app-shell'));
 const dateFilter=w.document.querySelector('.date-wrap input');if(dateFilter){const peruDate=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Lima',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(dateFilter,peruDate);dateFilter.dispatchEvent(new w.Event('input',{bubbles:true}));await pause()}
 const newButton=()=>[...w.document.querySelectorAll('.quick-card')].find(b=>b.textContent.includes('Tareo diario'))||[...w.document.querySelectorAll('.head-tools button')].find(b=>b.textContent.includes('Nuevo'));
 const openNew=async()=>{const button=newButton();assert.ok(button);button.click();await until(()=>Boolean(w.document.querySelector('.record-header-card')))};
 const openNewBlocked=async()=>{const button=newButton();assert.ok(button);button.click();await until(()=>/Ya existe un Tareo enviado/i.test(w.document.querySelector('.validation')?.textContent||''))};
 const openFirstRecord=async()=>{const tile=w.document.querySelector('.record-tile');assert.ok(tile);tile.click();await until(()=>w.document.querySelector('[aria-label="Editar registro"]')&&w.document.querySelector('[aria-label="Inicio actividad 1"]'))};
 return {w,errors,click,fill,openNew,openNewBlocked,openFirstRecord,close:()=>dom.window.close()};
}
test('Tareo inicia con fecha de Perú y conserva una fecha retroactiva elegida',async()=>{
 const source=await fs.readFile('src/App.tsx','utf8'),start=source.indexOf('async function newEditor(kind:Kind)'),end=source.indexOf('const nav:',start),block=source.slice(start,end);
 assert.ok(source.includes("[date,setDate]=useState(peruNow().date)"));
 assert.ok(block.includes('const recordDate=date'));
 assert.ok(block.includes('tareoJourneyDateProblem(recordDate)'));
 assert.ok(block.includes('work_date:recordDate,jornada_date:recordDate'));
 assert.ok(block.includes('blank(kind,recordDate,profile.id'));
 assert.ok(!block.includes('setDate(recordDate)'));
 const ui=await setup();const {w}=ui;
 try{
  const filter=w.document.querySelector('.date-wrap input');assert.ok(filter);
  Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(filter,'2025-03-01');
  filter.dispatchEvent(new w.Event('input',{bubbles:true}));filter.dispatchEvent(new w.Event('change',{bubbles:true}));await pause();
  await ui.openNew();
  assert.equal(w.document.querySelector('[aria-label="Fecha"]').value,'2025-03-01');
 }finally{ui.close()}
});

test('la verificación de acceso sigue siendo ligera y la sincronización de gestión está acotada',async()=>{
 const source=await fs.readFile('src/App.tsx','utf8'),start=source.indexOf('async function load(checkOnly=false,refreshRecords=false)'),light=source.indexOf('if(checkOnly){',start),full=source.indexOf("client.from('profiles').select('*')",light);
 assert.ok(start>=0&&light>start&&full>light);
 const lightweight=source.slice(light,full);
 assert.match(lightweight,/setProfile\(real\);setAccessState\('active'\);/);
 assert.match(lightweight,/if\(refreshRecords&&!accessChanged\)/);
 assert.match(lightweight,/if\(await workRecordsChanged\(client,records\)&&current\(\)\)/);
 assert.match(lightweight,/await readWorkRecords\(client,current\)/);
 assert.match(lightweight,/previous===records\?fresh:previous/);
 assert.match(source,/loadInFlight\.current/);assert.match(source,/\.abortSignal\(signal\)/);assert.match(source,/canStartAccessCheck\(started,lastAccessCheck\.current,accessRetryAt\.current/);
 assert.equal((source.match(/load\(true,refresh\)/g)||[]).length,1);
 assert.match(source,/const manager=\['admin','jefe','asistente_operativo'\]/);
 assert.match(source,/const refresh=manager&&!editor&&!catalogEditor.*now-lastRecordsCheck\.current>=RECORD_REFRESH_INTERVAL/);
 assert.match(source,/document\.visibilityState!=='visible'\|\|busy\|\|exportBusy/);
 assert.match(source,/select\('id,active,approval_status,role,department_id,section_id,revision'\)/);assert.doesNotMatch(lightweight,/from\('departments'\)|from\('catalog_items'\)|from\('work_records'\)/);
 assert.match(source,/accessFailures\.current=0;accessRetryAt\.current=0/);assert.match(source,/!invalidSession&&profile/);assert.match(source,/accessState!=='active'\|\|!profile\?\.active/);assert.doesNotMatch(source,/setAccessState\('active'\);setAuthWarning/);
});
test('una pantalla planifica varias actividades y completa el mismo registro retroactivo',async()=>{
 const ui=await setup();const {w}=ui;
 try{
 await ui.openNew();await ui.fill('Fecha','2025-03-01');
  await until(()=>w.document.querySelector('[aria-label="Inicio actividad 1"]'));
  assert.equal(w.document.querySelector('[aria-label="Inicio actividad 1"]').value,'');assert.equal(w.document.querySelector('input[type="time"]'),null);
  assert.ok(!w.document.body.textContent.includes('Iniciar con hora actual'));
  await ui.click('Agregar otra actividad');assert.equal(w.document.querySelectorAll('.journey-card').length,2);
  await ui.click('Guardar registro');await until(()=>!w.document.querySelector('[aria-label="Editar registro"]'));
  // Filter list to the planned date; no unrelated demo rows.
  const dateInput=w.document.querySelector('.date-wrap input');Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(dateInput,'2025-03-01');dateInput.dispatchEvent(new w.Event('input',{bubbles:true}));await pause();
  assert.equal(w.document.querySelectorAll('.record-tile').length,1);
  await ui.openFirstRecord();assert.equal(w.document.querySelector('.record-header-card input[aria-label="Fecha"]').disabled,true);await ui.fill('Inicio (HH:MM)','04:00');await ui.click('Guardar registro');await until(()=>!w.document.querySelector('[aria-label="Editar registro"]'));
  assert.equal(w.document.querySelectorAll('.record-tile').length,1);assert.ok(w.document.body.textContent.includes('En ejecución'));
  await ui.openFirstRecord();await ui.fill('Fin (HH:MM)','06:00');
  await ui.click('Guardar registro');await until(()=>!w.document.querySelector('[aria-label="Editar registro"]'));
  assert.equal(w.document.querySelectorAll('.record-tile').length,1);await ui.openFirstRecord();
  await until(()=>w.document.querySelector('[aria-label="Inicio actividad 1"]')&&w.document.querySelector('[aria-label="Fin actividad 1"]'));
  assert.equal(w.document.querySelector('[aria-label="Inicio actividad 1"]').value,'04:00');assert.equal(w.document.querySelector('[aria-label="Fin actividad 1"]').value,'06:00');assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
test('la fecha de Tareo limita el calendario a hoy y no acepta cambiar una jornada a fecha futura',async()=>{
 const ui=await setup();try{
  await ui.openNew();const date=ui.w.document.querySelector('.record-header-card input[aria-label="Fecha"]');assert.ok(date.max);assert.equal(date.value,date.max);
  const original=date.value;await ui.fill('Fecha','2035-03-01');
  assert.equal(date.value,original);
  assert.ok(ui.w.document.querySelector('[aria-label="Editar registro"]'));
  assert.match(ui.w.document.querySelector('.validation').textContent,/no puede ser futura/i);
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
test('Tareo V9 mantiene una sola cabecera, permite fecha de fin editable y aplica el bloque almuerzo',async()=>{
 const ui=await setup(),{w}=ui;try{
  await ui.openNew();
  assert.ok(w.document.querySelector('.drawer-tareo'));
  assert.equal(w.document.querySelector('.drawer-content > .hint'),null);
  assert.equal(w.document.querySelector('.journey-quick'),null);
  const parameterHeader=w.document.querySelector('.journey-card-heading');
  assert.match(parameterHeader.querySelector('span')?.textContent||'',/Parámetro 01/);
  assert.equal(parameterHeader.querySelector('strong')?.textContent.trim(),'Parámetro');
  assert.doesNotMatch(parameterHeader.textContent,/Supervisión en campo/);
  assert.equal(w.document.querySelectorAll('.journey-card select[aria-label="Parámetro actividad 1"]').length,1);
  assert.equal([...w.document.querySelectorAll('.journey-add')].some(button=>button.textContent.includes('Agregar otro parámetro')),true);
  assert.equal(w.document.querySelector('[aria-label="Actividad operativa 1"]').required,true);
  assert.equal(w.document.querySelector('.journey-card .journey-detail textarea').required,true);
  assert.match(w.document.querySelector('.journey-card .journey-detail label').textContent,/Detalle de la tarea \*/);
  assert.equal(w.document.querySelectorAll('.record-header-card input[aria-label="Fecha"]').length,1);
  assert.equal(w.document.querySelectorAll('.record-fields > label.field').length,0);
  await ui.fill('Fecha','2025-03-04');
  assert.ok(w.document.querySelector('[aria-label="Número INC actividad 1"]'));
  const next=w.document.querySelector('.journey-card input[type="checkbox"]');assert.ok(next);next.click();await pause();
  assert.ok(w.document.querySelector('[aria-label="Fecha de fin actividad 1"]'));
  await ui.fill('Fecha de fin actividad 1','2025-03-06');
  const parameter=w.document.querySelector('[aria-label="Parámetro actividad 1"]');
  Object.getOwnPropertyDescriptor(w.HTMLSelectElement.prototype,'value').set.call(parameter,'F');parameter.dispatchEvent(new w.Event('change',{bubbles:true}));await pause();
  assert.equal(w.document.querySelector('[aria-label="Actividad operativa 1"]'),null);
  assert.equal(w.document.querySelector('[aria-label="Número INC actividad 1"]'),null);
  assert.match(w.document.querySelector('.journey-lunch-note').textContent,/Almuerzo/);
  assert.equal(w.document.querySelector('[aria-label="Fecha de fin actividad 1"]').value,'2025-03-06');
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
test('muestra el identificador del build desplegado en la barra superior',async()=>{
 const ui=await setup();try{
  await until(()=>ui.w.document.querySelector('.app-version'));
  assert.equal(ui.w.document.querySelector('.app-version')?.textContent,'VERSIÓN abcdef1');
  assert.equal(ui.w.document.querySelector('.app-version')?.getAttribute('title'),'Código desplegado: abcdef123456');
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
test('la cabecera resuelve el nombre de sección desde el catálogo autorizado',async()=>{
 const source=await fs.readFile('src/App.tsx','utf8');
 assert.ok(source.includes("client.from('organizational_sections').select('id,name')"));
 assert.ok(source.includes('const sectionNames=new Map<string,string>'));
 assert.ok(source.includes('section_name:person.section_id?sectionNames.get(person.section_id)||null:null'));
 assert.ok(source.includes('setSectionNames(sectionNames)'));
 assert.ok(source.includes('setProfiles((people.data||[]) as Profile[])'));
 assert.ok(source.includes('[rawProfiles,sectionNames]'));
});
test('Tareo exige confirmar el envío; cancelar no guarda y confirmar dos veces no duplica',async()=>{
 const ui=await setup(),{w}=ui;try{
  await ui.openNew();await ui.fill('Fecha','2025-08-13');await ui.fill('Inicio (HH:MM)','08:00');await ui.fill('Fin (HH:MM)','09:00');
  await ui.fill('Actividad operativa 1','Supervisión efectiva en campo');await ui.fill('Detalle de la tarea *','Jornada protegida por confirmación');
  const send=[...w.document.querySelectorAll('button')].find(button=>button.textContent.includes('Enviar a revisión'));assert.ok(send);send.click();
  await until(()=>w.document.querySelector('.submit-confirm-dialog'));
  assert.equal(w.document.querySelector('#submit-confirm-title')?.textContent,'Confirmar envío a revisión');
  assert.match(w.document.querySelector('#submit-confirm-message')?.textContent||'',/jornada de Tareo/i);
  assert.match(w.document.querySelector('#submit-confirm-message')?.textContent||'',/ya no podrás editarlo/i);
  w.document.querySelector('.submit-confirm-cancel').click();await pause();
  assert.ok(w.document.querySelector('[aria-label="Editar registro"]'));assert.equal(w.document.querySelector('.submit-confirm-dialog'),null);
  assert.equal(w.document.querySelectorAll('.record-tile').length,0);
  send.click();await until(()=>w.document.querySelector('.submit-confirm-dialog'));
  const confirm=w.document.querySelector('.submit-confirm-accept');assert.ok(confirm);confirm.click();confirm.click();
  await until(()=>!w.document.querySelector('[aria-label="Editar registro"]'));
  assert.equal(w.document.querySelectorAll('.record-tile').length,1);
  w.document.querySelector('.record-tile').click();
  await until(()=>w.document.querySelector('.facts-task'));
  assert.equal(w.document.querySelector('.record-fields').disabled,true);
  assert.equal(readFact(w.document,'Horario'),'08:00 – 09:00');
  assert.equal(readFact(w.document,'Duración'),'1 h 00 min');
  assert.equal(readFact(w.document,'Actividad operativa'),'Supervisión efectiva en campo');
  assert.equal(readFact(w.document,'Detalle de la tarea'),'Jornada protegida por confirmación');
  assert.equal(w.document.querySelector('.journey-add'),null);
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
test('envío de parámetro A exige actividad operativa antes de enviar',async()=>{
 const ui=await setup();try{
  await ui.openNew();await ui.fill('Fecha','2025-03-04');await ui.fill('Inicio (HH:MM)','08:00');await ui.fill('Fin (HH:MM)','09:00');await ui.fill('Detalle de la tarea *','Supervisión del frente');
  await ui.click('Enviar a revisión');
  assert.ok(ui.w.document.querySelector('[aria-label="Editar registro"]'));
  assert.match(ui.w.document.querySelector('.validation').textContent,/actividad operativa/i);
  const alert=ui.w.document.querySelector('dialog.record-alert[open]');
  assert.ok(alert);
  assert.match(alert.querySelector('#record-message').textContent,/actividad operativa/i);
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
test('envío incompleto conserva el editor y muestra mensaje sin fingir guardado',async()=>{
 const ui=await setup();try{await ui.openNew();await ui.fill('Fecha','2025-03-04');await ui.fill('Detalle de la tarea *','Plan sintético');await ui.click('Enviar a revisión');assert.ok(ui.w.document.querySelector('[aria-label="Editar registro"]'));assert.match(ui.w.document.querySelector('.validation').textContent,/Completa/);assert.deepEqual(ui.errors,[])}finally{ui.close()}
});
test('borrador sin detalle ni horario se guarda sin datos ejecutados',async()=>{
 const ui=await setup();try{
  await ui.openNew();await ui.fill('Fecha','2025-07-09');await ui.click('Guardar registro');
  await until(()=>!ui.w.document.querySelector('[aria-label="Editar registro"]'));
  const dateInput=ui.w.document.querySelector('.date-wrap input');Object.getOwnPropertyDescriptor(ui.w.HTMLInputElement.prototype,'value').set.call(dateInput,'2025-07-09');dateInput.dispatchEvent(new ui.w.Event('input',{bubbles:true}));await pause();
  const tile=ui.w.document.querySelector('.record-tile');assert.ok(tile);assert.match(tile.textContent,/Borrador/);assert.match(tile.textContent,/Planificada/);
  await ui.openFirstRecord();assert.equal(ui.w.document.querySelector('[aria-label="Inicio actividad 1"]').value,'');assert.equal(ui.w.document.querySelector('[aria-label="Fin actividad 1"]').value,'');
  assert.match(ui.w.document.querySelector('.journey-editor').textContent,/Resumen de jornada/);assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
test('crear Tareo en una fecha con borrador reabre la jornada en vez de crear otra',async()=>{
 const ui=await setup(),{w}=ui;try{
  await ui.openNew();await ui.fill('Fecha','2025-08-12');await ui.fill('Detalle de la tarea *','Borrador existente');
  await ui.click('Guardar registro');await until(()=>!w.document.querySelector('[aria-label="Editar registro"]'));
  await ui.openNew();await until(()=>Boolean(w.document.querySelector('[aria-label="Editar registro"]')));
  assert.equal(w.document.querySelectorAll('.journey-card').length,1);
  assert.equal(w.document.querySelector('.journey-card .journey-detail textarea').value,'Borrador existente');
  assert.match(w.document.querySelector('.success-banner')?.textContent||'Ya existe un Tareo para esta fecha',/Ya existe un Tareo/i);
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
test('cambiar la fecha de un Tareo nuevo reabre el borrador existente en vez de duplicarlo',async()=>{
 const ui=await setup(),{w}=ui;try{
  await ui.openNew();await ui.fill('Fecha','2025-08-12');await ui.fill('Detalle de la tarea *','Borrador existente');
  await ui.click('Guardar registro');await until(()=>!w.document.querySelector('[aria-label="Editar registro"]'));
  const filter=w.document.querySelector('.date-wrap input');Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(filter,'2025-08-13');filter.dispatchEvent(new w.Event('input',{bubbles:true}));await pause();
  await ui.openNew();
  await ui.fill('Fecha','2025-08-12');
  await until(()=>w.document.querySelector('[aria-label="Editar registro"]')&&w.document.querySelector('.journey-card .journey-detail textarea')?.value==='Borrador existente');
  assert.equal(w.document.querySelectorAll('.journey-card').length,1);
  assert.match(w.document.querySelector('.success-banner')?.textContent||'Ya existe un Tareo para esta fecha',/Ya existe un Tareo/i);
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
test('no permite iniciar otro Tareo si la jornada de esa fecha ya fue enviada',async()=>{
 const ui=await setup(),{w}=ui;try{
  await ui.openNew();await ui.fill('Fecha','2025-08-13');await ui.fill('Inicio (HH:MM)','08:00');await ui.fill('Fin (HH:MM)','09:00');
  await ui.fill('Actividad operativa 1','Supervisión efectiva en campo');await ui.fill('Detalle de la tarea *','Supervisión del frente');
  await ui.click('Enviar a revisión');await until(()=>!w.document.querySelector('[aria-label="Editar registro"]'));
  await ui.openNewBlocked();assert.equal(w.document.querySelector('[aria-label="Editar registro"]'),null);
  assert.match(w.document.querySelector('.validation').textContent,/Ya existe un Tareo enviado/i);
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
test('cambiar fecha hacia una jornada enviada bloquea el alta y conserva la fecha nueva',async()=>{
 const ui=await setup(),{w}=ui;try{
  await ui.openNew();await ui.fill('Fecha','2025-08-13');await ui.fill('Inicio (HH:MM)','08:00');await ui.fill('Fin (HH:MM)','09:00');
  await ui.fill('Actividad operativa 1','Supervisión efectiva en campo');await ui.fill('Detalle de la tarea *','Jornada ya enviada');
  await ui.click('Enviar a revisión');await until(()=>!w.document.querySelector('[aria-label="Editar registro"]'));
  const filter=w.document.querySelector('.date-wrap input');Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(filter,'2025-08-14');filter.dispatchEvent(new w.Event('input',{bubbles:true}));await pause();
  await ui.openNew();await ui.fill('Fecha','2025-08-13');
  assert.equal(w.document.querySelector('.record-header-card input[aria-label="Fecha"]').value,'2025-08-14');
  assert.match(w.document.querySelector('.validation').textContent,/Ya existe un Tareo enviado/i);
  assert.equal(w.document.querySelectorAll('.journey-card').length,1);
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
test('alerta roja persiste y propuesta explícita salta varias reservas',async()=>{
 const ui=await setup();const {w}=ui;try{
  await ui.openNew();await ui.fill('Fecha','2025-03-01');
  await ui.fill('Inicio actividad 1','08:00');await ui.fill('Fin actividad 1','10:00');await ui.fill('Detalle de la tarea *','Primera reserva');
  await ui.click('Agregar otra actividad');
  await ui.fill('Inicio actividad 2','10:00');await ui.fill('Fin actividad 2','12:00');await ui.fill('Detalle de la tarea *','Segunda reserva');
  await ui.click('Guardar registro');await until(()=>!w.document.querySelector('[aria-label="Editar registro"]'));
  await ui.openNew();await ui.click('Agregar otra actividad');
  await ui.fill('Inicio actividad 3','09:00');await ui.fill('Fin actividad 3','11:00');await ui.fill('Detalle de la tarea *','Actividad nueva');
  await until(()=>Boolean(w.document.querySelector('.journey-error')));assert.match(w.document.querySelector('.journey-error').textContent,/Cruce con otra actividad/);
  assert.ok([...w.document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Enviar a revisión'));
  await ui.fill('Detalle de la tarea *','Actividad corregible');assert.ok(w.document.querySelector('.journey-error'));
  await ui.fill('Inicio actividad 3','12:00');await ui.fill('Fin actividad 3','14:00');await until(()=>!w.document.querySelector('.journey-error'));
  assert.equal(w.document.querySelector('[aria-label="Inicio actividad 3"]').value,'12:00');assert.equal(w.document.querySelector('[aria-label="Fin actividad 3"]').value,'14:00');
  await ui.click('Guardar registro');await until(()=>!w.document.querySelector('[aria-label="Editar registro"]'));assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('el supervisor puede quitar una actividad guardada sin perder comentarios generales ni incidencias',async()=>{
 const ui=await setup(),{w}=ui;try{
  await ui.openNew();await ui.fill('Fecha','2025-08-12');
  await ui.fill('Inicio actividad 1','08:00');await ui.fill('Fin actividad 1','09:00');
  await ui.fill('Detalle de la tarea *','Actividad que permanece');
  const comments=w.document.querySelectorAll('.journey-card .journey-detail textarea');
  Object.getOwnPropertyDescriptor(w.HTMLTextAreaElement.prototype,'value').set.call(comments[1],'Incidencia propia del primer bloque');
  comments[1].dispatchEvent(new w.Event('input',{bubbles:true}));
  await ui.click('Agregar otra actividad');
  await ui.fill('Inicio actividad 2','09:00');await ui.fill('Fin actividad 2','10:00');
  const details=w.document.querySelectorAll('.journey-card .journey-detail textarea');
  Object.getOwnPropertyDescriptor(w.HTMLTextAreaElement.prototype,'value').set.call(details[2],'Actividad que se quitará');
  details[2].dispatchEvent(new w.Event('input',{bubbles:true}));
  const general=w.document.querySelector('.journey-general textarea');
  Object.getOwnPropertyDescriptor(w.HTMLTextAreaElement.prototype,'value').set.call(general,'Resumen general de la jornada');
  general.dispatchEvent(new w.Event('input',{bubbles:true}));
  await ui.click('Guardar registro');await until(()=>!w.document.querySelector('[aria-label="Editar registro"]'));
  await ui.openFirstRecord();assert.equal(w.document.querySelectorAll('.journey-card').length,2);
  const remove=w.document.querySelectorAll('.journey-card')[1].querySelector('button[aria-label="Quitar parámetro 2"]');
  assert.ok(remove&&!remove.disabled);remove.click();await pause();
  await ui.click('Guardar registro');await until(()=>!w.document.querySelector('[aria-label="Editar registro"]'));
  await ui.openFirstRecord();assert.equal(w.document.querySelectorAll('.journey-card').length,1);
  assert.equal(w.document.querySelectorAll('.journey-card .journey-detail textarea')[1].value,'Incidencia propia del primer bloque');
  assert.equal(w.document.querySelector('.journey-general textarea').value,'Resumen general de la jornada');
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});


test('advierte antes de navegar y conserva el formulario al elegir seguir editando',async()=>{
 const ui=await setup();const {w}=ui;
 try{
  await ui.openNew();
  await ui.fill('Detalle de la tarea *','Cambio pendiente de prueba');
  const navigate=()=>{const button=[...w.document.querySelectorAll('.nav-link')].find(item=>item.textContent.includes('Reportes'));assert.ok(button);button.click()};
  navigate();
  await until(()=>w.document.querySelector('.unsaved-changes-dialog'));
  assert.equal(w.document.querySelector('#unsaved-changes-title')?.textContent,'Tienes cambios sin guardar');
  assert.match(w.document.querySelector('#unsaved-changes-message')?.textContent||'',/perderás la información/);
  const unload=new w.Event('beforeunload',{cancelable:true});w.dispatchEvent(unload);assert.equal(unload.defaultPrevented,true);
  await ui.click('Seguir editando');
  assert.ok(w.document.querySelector('[aria-label="Editar registro"]'));
  assert.equal([...w.document.querySelectorAll('textarea')].find(input=>input.value==='Cambio pendiente de prueba')?.value,'Cambio pendiente de prueba');
  navigate();
  await until(()=>w.document.querySelector('.unsaved-changes-dialog'));
  await ui.click('Descartar y continuar');
  await until(()=>!w.document.querySelector('[aria-label="Editar registro"]'));
  assert.equal(w.document.querySelector('.page-head h1')?.textContent,'Reportes');
  assert.equal(w.document.querySelector('.unsaved-changes-dialog'),null);
 }finally{ui.close()}
});

test('no muestra advertencia al salir de un formulario sin cambios',async()=>{
 const ui=await setup();const {w}=ui;
 try{
  await ui.openNew();
  const button=[...w.document.querySelectorAll('.nav-link')].find(item=>item.textContent.includes('Reportes'));assert.ok(button);button.click();
  await until(()=>!w.document.querySelector('[aria-label="Editar registro"]'));
  assert.equal(w.document.querySelector('.unsaved-changes-dialog'),null);
  assert.equal(w.document.querySelector('.page-head h1')?.textContent,'Reportes');
 }finally{ui.close()}
});

test('Acompañamiento también exige confirmación y permite cancelar sin enviar',async()=>{
 const ui=await setup(),{w}=ui;try{
  const filter=w.document.querySelector('.date-wrap input');Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(filter,'2025-03-01');filter.dispatchEvent(new w.Event('input',{bubbles:true}));await pause();
  const nav=[...w.document.querySelectorAll('.nav-link')].find(button=>button.textContent.includes('Acompañamiento'));assert.ok(nav);nav.click();
  await until(()=>w.document.querySelector('.page-head h1')?.textContent==='Acompañamiento');
  const create=[...w.document.querySelectorAll('.head-tools button')].find(button=>button.textContent.includes('Nuevo'));assert.ok(create);create.click();
  await until(()=>w.document.querySelector('.acomp-v9'));
  const send=[...w.document.querySelectorAll('button')].find(button=>button.textContent.includes('Enviar a revisión'));assert.ok(send);send.click();
  await until(()=>w.document.querySelector('.submit-confirm-dialog'));
  assert.match(w.document.querySelector('#submit-confirm-message')?.textContent||'',/registro de Acompañamiento/i);
  w.document.querySelector('.submit-confirm-cancel').click();await pause();
  assert.ok(w.document.querySelector('[aria-label="Editar registro"]'));assert.equal(w.document.querySelector('.submit-confirm-dialog'),null);assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
function readFact(root,label){
 const title=[...root.querySelectorAll('.record-facts dt')].find(el=>el.textContent===label);
 assert.ok(title,'Dato de consulta ausente: '+label);
 return title.nextElementSibling.textContent;
}
test('Acompañamiento permite enviar actividad manual y recuperar los intervalos',async()=>{
 const ui=await setup(),{w}=ui;try{
  const nav=[...w.document.querySelectorAll('.nav-link')].find(button=>button.textContent.includes('Acompañamiento'));assert.ok(nav);nav.click();
  await until(()=>w.document.querySelector('.page-head h1')?.textContent==='Acompañamiento');
  const create=[...w.document.querySelectorAll('.head-tools button')].find(button=>button.textContent.includes('Nuevo'));assert.ok(create);create.click();
  await until(()=>w.document.querySelector('.acomp-v9'));
  await ui.fill('Fecha','2025-03-01');
  await ui.fill('Contratista *','Contratista de prueba');
  await ui.fill('Capataz / responsable *','Responsable de prueba');
  await ui.fill('Actividad operativa *','CONEXION TIPO IV');
  assert.match(w.document.querySelector('.acomp-v9').textContent,/Actividad ingresada manualmente/);
  await ui.fill('CAPATAZ','1');
  await ui.fill('Inicio intervalo 1','07:00');
  await ui.fill('Fin intervalo 1','08:00');
  await ui.fill('Descripción de la actividad observada *','Visita de prueba');
  await ui.click('Enviar a revisión');
  await until(()=>!w.document.querySelector('[aria-label="Editar registro"]'));
  const filter=w.document.querySelector('.date-wrap input');
  Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(filter,'2025-03-01');
  filter.dispatchEvent(new w.Event('input',{bubbles:true}));filter.dispatchEvent(new w.Event('change',{bubbles:true}));await pause();
  const row=[...w.document.querySelectorAll('.rows-desktop tbody tr')].find(item=>item.textContent.includes('CONEXION TIPO IV'));assert.ok(row);row.click();
  await until(()=>w.document.querySelector('.facts-interval'));
  assert.equal(w.document.querySelector('.record-fields').disabled,true);
  assert.equal(readFact(w.document,'Actividad operativa'),'CONEXION TIPO IV');
  assert.equal(readFact(w.document,'Inicio'),'07:00');
  assert.equal(readFact(w.document,'Fin'),'08:00');
  assert.equal(readFact(w.document,'Actividad observada'),'Visita de prueba');
  assert.equal(w.document.querySelector('.acomp-v9-add'),null);
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
test('Salidas usa el formulario V9 con varios desplazamientos y estados independientes',async()=>{
 const ui=await setup();const {w}=ui;
 const set=(el,value)=>{
  assert.ok(el);
  const proto=el.tagName==='SELECT'?w.HTMLSelectElement.prototype:el.tagName==='TEXTAREA'?w.HTMLTextAreaElement.prototype:w.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto,'value').set.call(el,value);
  el.dispatchEvent(new w.Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));
 };
 try{
  const filter=w.document.querySelector('.date-wrap input');set(filter,'2025-03-01');filter.dispatchEvent(new w.Event('change',{bubbles:true}));await pause();
  const nav=[...w.document.querySelectorAll('.nav-link')].find(button=>button.textContent.includes('Salidas'));assert.ok(nav);nav.click();
  await until(()=>w.document.querySelector('.page-head h1')?.textContent==='Salidas');
  const create=[...w.document.querySelectorAll('.head-tools button')].find(button=>button.textContent.includes('Nuevo'));assert.ok(create);create.click();
  await until(()=>w.document.querySelector('.salida-v9-card'));
  await ui.fill('Fecha','2025-03-01');
  await ui.fill('Contratista *','Contratista de prueba');
  await ui.fill('Capataz / responsable *','SIN CAPATAZ');
  await ui.fill('SST asociado','SST-001');
  await ui.fill('Actividad operativa','CONEXION TIPO IV');
  assert.match(w.document.querySelector('.salida-v9-card').textContent,/Actividad ingresada manualmente/);
  await ui.fill('Estado operativo','CANCELADA');
  await ui.fill('Motivo del estado *','No hubo acceso al frente');
  await ui.click('Agregar desplazamiento');
  const cards=w.document.querySelectorAll('.salida-v9-card');assert.equal(cards.length,2);
  set(cards[1].querySelector('[list="salida-contractors"]'),'Contratista de prueba');
  set(cards[1].querySelector('[list="salida-foremen"]'),'Capataz de prueba');
  set(cards[1].querySelector('[aria-label="Salida de base 2"]'),'08:00');
  set(cards[1].querySelector('[aria-label="Llegada a obra (inicio) 2"]'),'08:40');
  set(cards[1].querySelector('[aria-label="Salida de obra (fin) 2"]'),'16:30');
  set(cards[1].querySelector('[aria-label="Llegada a base 2"]'),'17:15');
  await ui.fill('Observaciones generales','Incidencia general del reporte');
  const send=[...w.document.querySelectorAll('button')].find(button=>button.textContent.includes('Enviar a revisión'));assert.ok(send);send.click();
  await until(()=>w.document.querySelector('.submit-confirm-dialog'));
  assert.match(w.document.querySelector('#submit-confirm-message')?.textContent||'',/reporte de Salidas/i);
  w.document.querySelector('.submit-confirm-cancel').click();await pause();
  assert.ok(w.document.querySelector('[aria-label="Editar registro"]'));assert.equal(w.document.querySelector('.submit-confirm-dialog'),null);
  send.click();await until(()=>w.document.querySelector('.submit-confirm-dialog'));
  const confirm=w.document.querySelector('.submit-confirm-accept');assert.ok(confirm);confirm.click();confirm.click();
  await until(()=>!w.document.querySelector('[aria-label="Editar registro"]'));
  const row=[...w.document.querySelectorAll('.rows-desktop tbody tr')].find(item=>item.querySelector('td')?.textContent==='2025-03-01'&&item.textContent.includes('SST-001'));assert.ok(row);
  assert.equal([...w.document.querySelectorAll('.rows-desktop tbody tr')].filter(item=>item.querySelector('td')?.textContent==='2025-03-01'&&item.textContent.includes('SST-001')).length,1);row.click();
  await until(()=>w.document.querySelectorAll('.salida-v9-card').length===2);
  const reopened=w.document.querySelectorAll('.salida-v9-card');
  assert.equal(w.document.querySelector('.record-fields').disabled,true);
  assert.equal(readFact(reopened[0],'Estado operativo'),'CANCELADA');
  assert.equal(readFact(reopened[0],'Motivo del estado'),'No hubo acceso al frente');
  assert.equal(readFact(reopened[0],'Actividad operativa'),'CONEXION TIPO IV');
  assert.equal(readFact(reopened[1],'Estado operativo'),'REALIZADA');
  assert.equal(readFact(reopened[1],'Salida de base'),'08:00');
  assert.equal(readFact(reopened[1],'Llegada a obra (inicio)'),'08:40');
  assert.equal(readFact(reopened[1],'Salida de obra (fin)'),'16:30');
  assert.equal(readFact(reopened[1],'Llegada a base'),'17:15');
  assert.equal(readFact(w.document,'Observaciones generales del reporte'),'Incidencia general del reporte');
  assert.equal(w.document.querySelector('.salida-v9 .journey-add'),null);
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});


test('Tareo móvil usa una cuadrícula compacta y conserva acciones accesibles',async()=>{
 const css=await fs.readFile('src/brand.css','utf8');
 const mobile=css.slice(css.lastIndexOf('/* Tareo móvil compacto:'));
 assert.match(mobile,/@media\(max-width:700px\)/);
 assert.match(mobile,/\.drawer-tareo \.record-header-grid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(mobile,/\.drawer-tareo \.journey-time>\.field:first-child\{grid-column:1\/-1\}/);
 assert.match(mobile,/\.drawer-tareo \.journey-metadata\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
 assert.match(mobile,/\.drawer-tareo \.drawer-footer \.btn\.primary\{grid-column:1\/-1/);
 assert.match(mobile,/safe-area-inset-bottom/);
});
