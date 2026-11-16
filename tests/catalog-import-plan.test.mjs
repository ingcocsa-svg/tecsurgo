import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
const built=await build({entryPoints:['src/catalogImportPlan.ts'],bundle:true,platform:'node',format:'cjs',packages:'external',write:false});
const module={exports:{}};new Function('require','module','exports',built.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);
const {prepareCatalogImport}=module.exports;
const dep={id:'d1',kind:'department',fields:{SUBGERENCIA:'Sur',DEPARTAMENTO:'Cañete'}};
const activity={id:'a1',kind:'activity_pair',fields:{SUBGERENCIA:'Sur',DEPARTAMENTO:'Cañete',ACTIVIDAD_CONTROL:'Maniobras',ACTIVIDAD_OPERATIVA:'Revisar equipo'}};
const source={sourceHash:'hash',references:[dep,activity],issues:[]};
test('catálogo queda bloqueado sin correspondencia humana y conserva pares',()=>{
 const plan=prepareCatalogImport(source);
 assert.equal(plan.status,'blocked');assert.equal(plan.activities.length,1);
 assert.equal(plan.activities[0].control,'Maniobras');assert.equal(plan.activities[0].operation,'Revisar equipo');
 assert.equal(plan.activities[0].departmentId,null);
});
test('catálogo validado exige hash, UUID, revisor y motivo',()=>{
 const entry={referenceId:'d1',targetDepartmentId:'11111111-1111-4111-8111-111111111111',reviewedBy:'Revisor sintético',reason:'Conciliación manual documentada'};
 assert.equal(prepareCatalogImport(source,{sourceHash:'otro',departments:[entry]}).status,'blocked');
 const plan=prepareCatalogImport(source,{sourceHash:'hash',departments:[entry]});
 assert.equal(plan.status,'ready_for_review');assert.equal(plan.activities[0].departmentId,entry.targetDepartmentId);
});
test('errores de personas y departamento sin actividades no bloquean los pares revisados',()=>{
 const empty={id:'d2',kind:'department',fields:{SUBGERENCIA:'Sur',DEPARTAMENTO:'Operaciones sin catálogo'}};
 const diagnostic={...source,references:[...source.references,empty],issues:[{severity:'error',code:'department_mapping',sheet:'SUPERVISORES'}]};
 const review={sourceHash:'hash',departments:[{referenceId:'d1',targetDepartmentId:'11111111-1111-4111-8111-111111111111',reviewedBy:'Revisor sintético',reason:'Conciliación humana documentada'}]};
 const plan=prepareCatalogImport(diagnostic,review);
 assert.equal(plan.status,'ready_for_review');assert.equal(plan.departments[1].targetDepartmentId,null);
});
test('duplicados de actividades y textos demasiado largos bloquean el lote',()=>{
 const review={sourceHash:'hash',departments:[{referenceId:'d1',targetDepartmentId:'11111111-1111-4111-8111-111111111111',reviewedBy:'Revisor sintético',reason:'Conciliación humana documentada'}]};
 assert.equal(prepareCatalogImport({...source,issues:[{severity:'review',code:'duplicate_normalized',sheet:'ACTIVIDADES'}]},review).status,'blocked');
 const long={...activity,fields:{...activity.fields,ACTIVIDAD_CONTROL:'X'.repeat(251)}};
 assert.equal(prepareCatalogImport({...source,references:[dep,long]},review).status,'blocked');
});
