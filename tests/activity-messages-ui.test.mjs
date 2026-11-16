import {before,test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {JSDOM,VirtualConsole} from 'jsdom';

let code;
before(async()=>{
 const result=await build({entryPoints:['src/main.tsx'],bundle:true,write:false,format:'iife',platform:'browser',target:'es2022',loader:{'.css':'empty'},define:{'import.meta.env.DEV':'false','process.env.NODE_ENV':'"production"'},plugins:[{name:'mock-supabase',setup(bundle){bundle.onLoad({filter:/[\\/]src[\\/]supabase\.ts$/},()=>({loader:'js',contents:'export const configured=true;export const supabase=window.__supabase;'}))}}]});
 code=result.outputFiles[0].text;
});

const pause=()=>new Promise(resolve=>setTimeout(resolve,10));
async function until(check){for(let n=0;n<250;n++){if(check())return;await pause()}throw new Error('No llegó el estado esperado')}

async function setup(role='supervisor',failure=false){
 const errors=[],calls=[],profile={id:'person-1',full_name:role==='jefe'?'Jefe de Área':'Supervisora',email:'usuario@example.invalid',role,active:true,approval_status:'approved',department_id:'area-1'};
 let records=[],nextId=1;
 const vc=new VirtualConsole();vc.on('jsdomError',error=>errors.push(error.message));
 const dom=new JSDOM('<div id="root"></div>',{url:'http://127.0.0.1:4173/',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});
 const w=dom.window;w.TextEncoder=TextEncoder;w.TextDecoder=TextDecoder;w.fetch=()=>{throw new Error('No se permite red en esta prueba')};
 w.__supabase={
  auth:{getUser:async()=>({data:{user:{id:profile.id}},error:null}),onAuthStateChange(callback){const timer=w.setTimeout(()=>callback('INITIAL_SESSION',{user:{id:profile.id}}),0);return {data:{subscription:{unsubscribe(){w.clearTimeout(timer)}}}}}},
  from(table){
   const filters=[];let limit=Infinity;
   const query={select(){return query},eq(key,value){filters.push([key,value]);return query},order(){return query},limit(value){limit=value;return query},range(){return query},maybeSingle:async()=>({data:profile,error:null}),then(resolve,reject){
    let rows=table==='profiles'?[profile]:table==='departments'?[{id:'area-1',name:'Área de prueba'}]:table==='work_records'?records:[];
    rows=rows.filter(row=>filters.every(([key,value])=>row[key]===value)).slice(0,limit);
    return Promise.resolve({data:structuredClone(rows),error:null}).then(resolve,reject);
   }};
   return query;
  },
  rpc(name,args){
   if(name==='tareo_execution_status')return Promise.resolve({data:1,error:null});
   assert.equal(name,'save_tareo_activities');calls.push({name,args});
   if(failure)return Promise.resolve({data:null,error:{message:'PostgreSQL RPC: detalle interno'}});
   const saved=args.p_records.map(item=>{
    const previous=records.find(record=>record.id===item.id);
    return {...previous,...item,id:item.id||`registro-${nextId++}`,kind:'tareo',owner_id:profile.id,department_id:profile.department_id,execution_version:1,record_revision:(previous?.record_revision??-1)+1,created_at:previous?.created_at||new Date().toISOString(),updated_at:new Date().toISOString()};
   });
   records=[...saved,...records.filter(record=>!saved.some(item=>item.id===record.id))];
   return Promise.resolve({data:structuredClone(saved),error:null});
  }
 };
 w.eval(code);await until(()=>w.document.querySelector('.app-shell'));
 const click=async label=>{const button=[...w.document.querySelectorAll('button')].find(item=>item.textContent.trim()===label);assert.ok(button,label);button.click();await pause()};
 const fill=async(label,value)=>{const input=[...w.document.querySelectorAll('label.field')].find(item=>item.querySelector('span')?.textContent===label)?.querySelector('input,textarea,select');assert.ok(input,label);const proto=input.tagName==='SELECT'?w.HTMLSelectElement.prototype:input.tagName==='TEXTAREA'?w.HTMLTextAreaElement.prototype:w.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);input.dispatchEvent(new w.Event(input.tagName==='SELECT'?'change':'input',{bubbles:true}));await pause()};
 const openNew=async()=>{const button=[...w.document.querySelectorAll('.quick-card')].find(item=>item.textContent.includes('Tareo diario'));assert.ok(button);button.click();await until(()=>w.document.querySelector('[aria-label="Editar registro"]'));await until(()=>![...w.document.querySelectorAll('button')].find(item=>item.textContent.trim()==='Guardar registro')?.disabled)};
 return {w,errors,calls,click,fill,openNew,close:()=>dom.window.close()};
}

test('Jefe de Área no registra y ve el aviso rojo sin detalles técnicos',async()=>{
 const ui=await setup('jefe');try{
  await ui.openNew();await ui.fill('Detalle de la tarea *','Actividad que debe bloquearse');await ui.click('Guardar registro');
  const alert=ui.w.document.querySelector('.profile-restriction[role="alert"]');assert.ok(alert);
  assert.equal(alert.querySelector('strong').textContent,'Acceso restringido por perfil');
  assert.equal(alert.querySelector('p').textContent,'El registro de actividades está habilitado exclusivamente para usuarios con rol Supervisor. El perfil Jefe de Área dispone de permisos de consulta y seguimiento de información, en modalidad de solo lectura.');
  assert.ok(alert.querySelector('svg'));assert.equal(ui.calls.length,0);assert.ok(!ui.w.document.querySelector('.success-banner'));assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('Supervisor recibe confirmaciones distintas para creación y actualización confirmadas',async()=>{
 const ui=await setup();try{
  await ui.openNew();await ui.fill('Detalle de la tarea *','Actividad de prueba');await ui.click('Guardar registro');
  await until(()=>ui.w.document.querySelector('.success-banner strong')?.textContent==='Registro guardado correctamente');
  assert.equal(ui.w.document.querySelector('.success-banner p').textContent,'La información se ha registrado exitosamente.');
  assert.equal(ui.calls.length,1);
  const tile=ui.w.document.querySelector('.record-tile');assert.ok(tile);tile.click();await until(()=>ui.w.document.querySelector('[aria-label="Editar registro"]'));
  await ui.fill('Detalle de la tarea *','Actividad corregida');await ui.click('Guardar registro');
  await until(()=>ui.w.document.querySelector('.success-banner strong')?.textContent==='Registro actualizado correctamente');
  assert.equal(ui.w.document.querySelector('.success-banner p').textContent,'Los cambios se han guardado exitosamente.');
  assert.equal(ui.calls.length,2);assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('un guardado fallido no muestra confirmación de éxito',async()=>{
 const ui=await setup('supervisor',true);try{
  await ui.openNew();await ui.fill('Detalle de la tarea *','Actividad fallida');await ui.click('Guardar registro');
  await until(()=>Boolean(ui.w.document.querySelector('.drawer .validation')));
  assert.equal(ui.calls.length,1);assert.ok(ui.w.document.querySelector('[aria-label="Editar registro"]'));
  assert.equal(ui.w.document.querySelector('.drawer .validation')?.textContent,'No se pudo guardar el registro. Inténtalo nuevamente');
  assert.equal(ui.w.document.querySelector('.success-banner'),null);assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('el panel de consulta explica la consolidación sin nombres de servicios internos',async()=>{
 const ui=await setup('jefe');try{
  await ui.click('Reportes');
  const panel=ui.w.document.querySelector('.info-panel');assert.ok(panel);
  assert.equal(panel.querySelector('strong')?.textContent,'Consolidación de registros');
  assert.equal(panel.querySelector('p')?.textContent,'Consulta y descarga los registros que tu perfil tiene autorizado visualizar. La información se presenta de manera consolidada para facilitar su seguimiento y control.');
  assert.doesNotMatch(panel.textContent,/Supabase|Google Drive|PostgreSQL|Cloudflare/i);
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('la descarga confirma el reporte solo después de prepararlo',async()=>{
 const ui=await setup('jefe');try{
  let downloaded='';ui.w.URL.createObjectURL=()=>"blob:reporte";ui.w.URL.revokeObjectURL=()=>{};
  ui.w.HTMLAnchorElement.prototype.click=function(){downloaded=this.download};
  await ui.click('Reportes');await ui.click('Exportar Excel');
  await until(()=>ui.w.document.querySelector('.success-banner')?.textContent.includes('Reporte descargado correctamente'));
  assert.match(downloaded,/^TecsurGo_jefe_.*\.xlsx$/);
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('una descarga fallida no conserva una confirmación de éxito',async()=>{
 const ui=await setup('jefe');try{
  ui.w.URL.createObjectURL=()=>{throw new Error('Storage API endpoint unavailable')};
  await ui.click('Reportes');await ui.click('Exportar Excel');
  await until(()=>Boolean(ui.w.document.querySelector('.validation')));
  assert.equal(ui.w.document.querySelector('.success-banner'),null);
  assert.ok(!ui.w.document.body.textContent.includes('Storage API endpoint unavailable'));
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
