import {test,before} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {JSDOM,VirtualConsole} from 'jsdom';

const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
let code;
before(async()=>{
 const b=await build({
  stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import Panel from './src/ActivityImportPanel';window.__mount=(props)=>createRoot(document.getElementById('root')).render(React.createElement(Panel,props));`,resolveDir:process.cwd(),sourcefile:'test-entry.tsx',loader:'tsx'},
  bundle:true,write:false,format:'iife',platform:'browser',target:'es2022',loader:{'.css':'empty'},
  define:{'process.env.NODE_ENV':'"production"'},
  plugins:[{name:'local-import-fixture',setup(builder){
   builder.onLoad({filter:/[\\/]src[\\/]importDiagnostics\.ts$/},()=>({loader:'js',contents:`
    export async function readDiagnosticFile(){return {tables:[{name:'DEPARTAMENTOS'},{name:'ACTIVIDADES'}],sourceHash:'${'a'.repeat(64)}'}}
    export async function diagnoseTables(){return {sourceHash:'${'a'.repeat(64)}',issues:[],references:[
     {id:'${'b'.repeat(64)}',kind:'department',fields:{SUBGERENCIA:'Sur',DEPARTAMENTO:'Obras BT'}},
     {id:'${'c'.repeat(64)}',kind:'department',fields:{SUBGERENCIA:'Sur',DEPARTAMENTO:'Cañete'}},
     {id:'${'d'.repeat(64)}',kind:'activity_pair',fields:{SUBGERENCIA:'Sur',DEPARTAMENTO:'Obras BT',ACTIVIDAD_CONTROL:'Maniobras',ACTIVIDAD_OPERATIVA:'Revisión de equipo'}}
    ]}}
   `}));
   builder.onLoad({filter:/[\\/]src[\\/]activityPairsApi\.ts$/},()=>({loader:'js',contents:`
    export async function activityPairsAvailable(){return true}
    export async function listActivityPairs(){return []}
    export async function importActivityPairs(sourceHash,rows){window.__imports.push({sourceHash,rows});return {batch_id:'${id(900)}',received:rows.length,created:rows.length,existing:0}}
   `}));
  }}]
 });
 code=b.outputFiles[0].text;
});
const pause=()=>new Promise(resolve=>setTimeout(resolve,15));
async function until(predicate){for(let i=0;i<150;i++){if(predicate())return;await pause()}throw new Error('No llegó el estado esperado')}
async function setup(departments){
 const errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
 const dom=new JSDOM('<div id="root"></div>',{url:'http://localhost/',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});
 const w=dom.window;w.__imports=[];w.eval(code);
 w.__mount({currentUser:{id:id(1),role:'admin',active:true},departments,demo:false});
 await until(()=>w.document.querySelector('input[type=file]'));
 const choose=async()=>{const input=w.document.querySelector('input[type=file]');Object.defineProperty(input,'files',{configurable:true,value:[new w.File(['synthetic'],'catalog.xlsx')]});input.dispatchEvent(new w.Event('change',{bubbles:true}));await until(()=>w.document.querySelector('.activity-mapping'))};
 const fill=async(element,value)=>{const proto=element.tagName==='SELECT'?w.HTMLSelectElement.prototype:w.HTMLTextAreaElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(element,value);element.dispatchEvent(new w.Event(element.tagName==='SELECT'?'change':'input',{bubbles:true}));await pause()};
 return {w,errors,choose,fill,close:()=>w.close()};
}

test('importador permite vista previa con sistema vacío sin inventar departamentos',async()=>{
 const ui=await setup([]);try{
  await ui.choose();
  assert.match(ui.w.document.body.textContent,/panel Departamentos/);
  assert.equal(ui.w.document.querySelectorAll('.activity-preview tbody tr').length,1);
  assert.equal(ui.w.document.querySelector('button.btn.primary').disabled,true);
  assert.equal(ui.w.__imports.length,0);
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('mapeo visual, revisión y confirmación envían el par sin mezclar campos',async()=>{
 const ui=await setup([{id:id(101),name:'Obras BT',active:true}]);try{
  await ui.choose();
  const source=ui.w.document.querySelector('select[aria-label="Destino para Obras BT"]');
  await ui.fill(source,id(101));
  const reason=ui.w.document.querySelector('textarea');
  await ui.fill(reason,'Conciliación manual con el departamento aprobado');
  await until(()=>!ui.w.document.querySelector('button.btn.primary').disabled);
  assert.equal(ui.w.__imports.length,0);
  [...ui.w.document.querySelectorAll('button')].find(b=>b.textContent==='Revisar confirmación').click();
  await until(()=>ui.w.document.querySelector('[role=alertdialog]'));
  assert.equal(ui.w.__imports.length,0);
  [...ui.w.document.querySelectorAll('[role=alertdialog] button')].find(b=>b.textContent==='Confirmar importación').click();
  await until(()=>ui.w.__imports.length===1);
  assert.deepEqual(JSON.parse(JSON.stringify(ui.w.__imports[0].rows)),[{source_key:'d'.repeat(64),department_id:id(101),control_name:'Maniobras',operation_name:'Revisión de equipo'}]);
  await until(()=>ui.w.document.body.textContent.includes('pares creados'));
  assert.match(ui.w.document.body.textContent,/1 pares creados/);
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
