import {test,before} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {JSDOM,VirtualConsole} from 'jsdom';
import fs from 'node:fs/promises';
import path from 'node:path';
let code;
before(async()=>{const b=await build({entryPoints:['src/main.tsx'],bundle:true,write:false,format:'iife',platform:'browser',loader:{'.css':'empty'},define:{'import.meta.env.DEV':'true','process.env.NODE_ENV':'"production"'},plugins:[{name:'local-only',setup(b){b.onLoad({filter:/[\\/]src[\\/]App\.tsx$/},async args=>({loader:'tsx',resolveDir:path.dirname(args.path),contents:(await fs.readFile(args.path,'utf8')).replace(/const demoRecords:Report\[\]=.*?;\r?\n/,'const demoRecords:Report[]=[];\n')}));b.onLoad({filter:/[\\/]src[\\/]supabase\.ts$/},()=>({loader:'js',contents:'export const configured=false;export const supabase=null;'}))}}]});code=b.outputFiles[0].text});
const pause=()=>new Promise(r=>setTimeout(r,20));
async function until(predicate){for(let n=0;n<150;n++){if(predicate())return;await pause()}throw new Error('No llegó el estado esperado')}
async function setup(){
 const errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
 const dom=new JSDOM('<div id="root"></div>',{url:'http://localhost:4173',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});const w=dom.window;
 w.TextEncoder=TextEncoder;w.TextDecoder=TextDecoder;w.fetch=()=>{throw new Error('Sin red en pruebas')};w.eval(code);
 const click=async text=>{const b=[...w.document.querySelectorAll('button')].find(x=>x.textContent.trim()===text);assert.ok(b,text);b.click();await pause()};
 const fill=async(label,value)=>{const input=w.document.querySelector(`[aria-label="${label}"]`)||[...w.document.querySelectorAll('label.field')].find(l=>l.querySelector('span')?.textContent===label)?.querySelector('input,textarea,select');assert.ok(input,label);const proto=input.tagName==='SELECT'?w.HTMLSelectElement.prototype:input.tagName==='TEXTAREA'?w.HTMLTextAreaElement.prototype:w.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);input.dispatchEvent(new w.Event(input.tagName==='SELECT'?'change':'input',{bubbles:true}));await pause()};
 await until(()=>w.document.querySelector('.demo-roles'));await click('Supervisor');await until(()=>w.document.querySelector('.app-shell'));
 const openNew=async()=>{const button=[...w.document.querySelectorAll('.quick-card')].find(b=>b.textContent.includes('Tareo diario'))||[...w.document.querySelectorAll('.head-tools button')].find(b=>b.textContent.includes('Nuevo'));assert.ok(button);button.click();await pause()};
 return {w,errors,click,fill,openNew,close:()=>dom.window.close()};
}
test('una pantalla planifica varias actividades y completa el mismo registro retroactivo',async()=>{
 const ui=await setup();const {w}=ui;
 try{
  await ui.openNew();await ui.fill('Fecha','2025-03-01');
  assert.equal(w.document.querySelector('[aria-label="Inicio (HH:MM)"]').value,'');assert.equal(w.document.querySelector('input[type="time"]'),null);
  assert.ok(!w.document.body.textContent.includes('Iniciar con hora actual'));
  const boxes=w.document.querySelectorAll('.planning-options input');assert.ok(boxes.length>=2);boxes[0].click();await pause();boxes[1].click();await pause();
  await ui.click('Guardar registro');await until(()=>!w.document.querySelector('[aria-label="Editar registro"]'));
  // Filter list to the planned date; no unrelated demo rows.
  const dateInput=w.document.querySelector('.date-wrap input');Object.getOwnPropertyDescriptor(w.HTMLInputElement.prototype,'value').set.call(dateInput,'2025-03-01');dateInput.dispatchEvent(new w.Event('input',{bubbles:true}));await pause();
  assert.equal(w.document.querySelectorAll('.record-tile').length,2);
  w.document.querySelector('.record-tile').click();await pause();await ui.fill('Inicio (HH:MM)','04:00');await ui.click('Guardar registro');await until(()=>!w.document.querySelector('[aria-label="Editar registro"]'));
  assert.equal(w.document.querySelectorAll('.record-tile').length,2);assert.ok(w.document.body.textContent.includes('En ejecución'));
  w.document.querySelector('.record-tile').click();await pause();await ui.fill('Fin (HH:MM)','06:00');await ui.fill('Estado','enviado');
  assert.ok(w.document.body.textContent.includes('2 h 00 min'));await ui.click('Guardar registro');await until(()=>!w.document.querySelector('[aria-label="Editar registro"]'));
  assert.equal(w.document.querySelectorAll('.record-tile').length,2);assert.ok(w.document.body.textContent.includes('Finalizada'));assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
test('envío incompleto conserva el editor y muestra mensaje sin fingir guardado',async()=>{
 const ui=await setup();try{await ui.openNew();await ui.fill('Fecha','2025-03-04');await ui.fill('Detalle de la tarea *','Plan sintético');await ui.fill('Estado','enviado');await ui.click('Guardar registro');assert.ok(ui.w.document.querySelector('[aria-label="Editar registro"]'));assert.match(ui.w.document.querySelector('.validation').textContent,/Completa/);assert.deepEqual(ui.errors,[])}finally{ui.close()}
});
test('borrador sin detalle ni horario se guarda sin datos ejecutados',async()=>{
 const ui=await setup();try{
  await ui.openNew();await ui.fill('Fecha','2025-07-09');await ui.click('Guardar registro');
  await until(()=>!ui.w.document.querySelector('[aria-label="Editar registro"]'));
  const dateInput=ui.w.document.querySelector('.date-wrap input');Object.getOwnPropertyDescriptor(ui.w.HTMLInputElement.prototype,'value').set.call(dateInput,'2025-07-09');dateInput.dispatchEvent(new ui.w.Event('input',{bubbles:true}));await pause();
  const tile=ui.w.document.querySelector('.record-tile');assert.ok(tile);assert.match(tile.textContent,/Borrador/);assert.match(tile.textContent,/Planificada/);
  tile.click();await pause();assert.equal(ui.w.document.querySelector('[aria-label="Inicio (HH:MM)"]').value,'');assert.equal(ui.w.document.querySelector('[aria-label="Fin (HH:MM)"]').value,'');
  assert.match(ui.w.document.querySelector('.execution-fields').textContent,/Registro creado:/);assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
test('alerta roja persiste y propuesta explícita salta varias reservas',async()=>{
 const ui=await setup();const {w}=ui;try{
  const create=async(start,end,detail)=>{await ui.openNew();await ui.fill('Fecha','2025-03-01');await ui.fill('Inicio (HH:MM)',start);await ui.fill('Fin (HH:MM)',end);await ui.fill('Detalle de la tarea *',detail);await ui.click('Guardar registro');await until(()=>!w.document.querySelector('[aria-label="Editar registro"]'))};
  await create('08:00','10:00','Primera reserva');await create('10:00','12:00','Segunda reserva');
  await ui.openNew();await ui.fill('Fecha','2025-03-01');await ui.fill('Inicio (HH:MM)','09:00');await ui.fill('Fin (HH:MM)','11:00');await ui.fill('Detalle de la tarea *','Actividad nueva');
  await until(()=>Boolean(w.document.querySelector('.activity-conflict')));assert.match(w.document.querySelector('.activity-conflict').textContent,/Primera reserva/);
  assert.equal([...w.document.querySelectorAll('button')].find(b=>b.textContent.trim()==='Guardar registro').disabled,true);
  await ui.fill('Detalle de la tarea *','Actividad corregible');assert.ok(w.document.querySelector('.activity-conflict'));
  await ui.click('Usar siguiente horario disponible');await until(()=>!w.document.querySelector('.activity-conflict'));
  assert.equal(w.document.querySelector('[aria-label="Inicio (HH:MM)"]').value,'12:00');assert.equal(w.document.querySelector('[aria-label="Fin (HH:MM)"]').value,'14:00');
  await ui.click('Guardar registro');await until(()=>!w.document.querySelector('[aria-label="Editar registro"]'));assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
