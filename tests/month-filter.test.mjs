import {test,before} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';

let buildMonthFilterOptions;
before(async()=>{
 const result=await build({entryPoints:['src/monthFilter.ts'],bundle:true,write:false,format:'cjs',platform:'node',target:'node22'});
 const module={exports:{}};
 new Function('require','module','exports',result.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);
 buildMonthFilterOptions=module.exports.buildMonthFilterOptions;
});

test('muestra los meses históricos y el mes actual en orden descendente',()=>{
 const rows=[
  {kind:'salida',work_date:'2026-11-12'},
  {kind:'acompanamiento',work_date:'2026-12-03'},
  {kind:'tareo',work_date:'2026-12-11',jornada_date:'2026-12-10'},
  {kind:'salida',work_date:'2026-12-11'}
 ];
 const options=buildMonthFilterOptions(rows,'2026-12');
 assert.deepEqual(options.map(option=>option.value),['2026-12','2026-11']);
 assert.equal(options[0].label,'Diciembre de 2026');
 assert.equal(options[1].label,'Noviembre de 2026');
});

test('habilita automáticamente enero al cambiar el mes actual y cruza el año',()=>{
 const rows=[{kind:'salida',work_date:'2026-11-12'},{kind:'salida',work_date:'2026-12-11'}];
 const options=buildMonthFilterOptions(rows,'2027-01');
 assert.deepEqual(options.map(option=>option.value),['2027-01','2026-12','2026-11']);
 assert.equal(options[0].label,'Enero de 2027');
});

test('incluye meses intermedios aunque no tengan registros y permite seleccionar el mes actual vacío',()=>{
 const rows=[{kind:'tareo',work_date:'2026-10-02',jornada_date:'2026-09-30'}];
 const options=buildMonthFilterOptions(rows,'2026-12');
 assert.deepEqual(options.map(option=>option.value),['2026-12','2026-11','2026-10','2026-09']);
});

test('ignora fechas inválidas y devuelve el mes actual si aún no hay registros',()=>{
 assert.deepEqual(buildMonthFilterOptions([{kind:'salida',work_date:'fecha-invalida'}],'2026-12').map(option=>option.value),['2026-12']);
 assert.deepEqual(buildMonthFilterOptions([], '2027-01').map(option=>option.value),['2027-01']);
 assert.deepEqual(buildMonthFilterOptions([], 'mes-invalido'),[]);
});
