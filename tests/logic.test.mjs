import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import fs from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const ts=require('typescript');
const source=fs.readFileSync(new URL('../src/utils.ts',import.meta.url),'utf8');
const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
const mod={exports:{}};
new Function('exports','module',js)(mod.exports,mod);
const {minutes,duration,formatDuration,conflict,nextTareoStart}=mod.exports;
const base={id:'one',owner_id:'u1',work_date:'2026-11-12',kind:'tareo',task_detail:'Supervisión',start_time:'21:30',end_time:'05:30',created_at:'2026-11-12T18:00:00Z'};
test('selector de hora acepta 12:00 y 23:59',()=>{assert.equal(minutes('12:00'),720);assert.equal(minutes('23:59'),1439)});
test('turno nocturno 21:30 a 05:30 suma 480 minutos',()=>{assert.equal(duration('21:30','05:30'),480);assert.equal(formatDuration(480),'8 h 00 min')});
test('intervalos consecutivos comparten frontera sin solaparse',()=>assert.equal(conflict([base],{kind:'tareo',owner_id:'u1',work_date:'2026-11-12',start_time:'05:30',end_time:'06:30'}),null));
test('intervalos cruzados detectados',()=>assert.match(conflict([base],{kind:'tareo',owner_id:'u1',work_date:'2026-11-12',start_time:'04:45',end_time:'06:30'}),/Cruce/));
test('acompañamientos del mismo supervisor no pueden solaparse',()=>{
 const visit={...base,kind:'acompanamiento',start_time:'08:00',end_time:'10:00',task_detail:'Visita SST'};
 assert.match(conflict([visit],{kind:'acompanamiento',owner_id:'u1',work_date:'2026-11-12',start_time:'09:30',end_time:'11:00'}),/Cruce/);
 assert.equal(conflict([visit],{kind:'acompanamiento',owner_id:'u1',work_date:'2026-11-12',start_time:'10:00',end_time:'11:00'}),null);
});
test('Acompañamiento V9 detecta cruces entre cualquier par de intervalos',()=>{
 const visit={...base,kind:'acompanamiento',accompaniment_data:{details:[
  {start_time:'08:00',end_time:'09:00',start_next_day:false,end_next_day:false},
  {start_time:'10:00',end_time:'11:00',start_next_day:false,end_next_day:false}
 ]}};
 const overlap={kind:'acompanamiento',owner_id:'u1',work_date:'2026-11-12',accompaniment_data:{details:[
  {start_time:'10:30',end_time:'11:30',start_next_day:false,end_next_day:false}
 ]}};
 const clear={...overlap,accompaniment_data:{details:[
  {start_time:'11:00',end_time:'12:00',start_next_day:false,end_next_day:false}
 ]}};
 assert.match(conflict([visit],overlap),/Cruce/);
 assert.equal(conflict([visit],clear),null);
});
test('Acompañamiento V9 compara correctamente intervalos que cruzan medianoche',()=>{
 const visit={...base,kind:'acompanamiento',accompaniment_data:{details:[
  {start_time:'23:00',end_time:'01:00',start_next_day:false,end_next_day:true}
 ]}};
 const nextDayOverlap={kind:'acompanamiento',owner_id:'u1',work_date:'2026-11-12',accompaniment_data:{details:[
  {start_time:'00:30',end_time:'01:30',start_next_day:true,end_next_day:true}
 ]}};
 const sameClockPreviousDay={...nextDayOverlap,accompaniment_data:{details:[
  {start_time:'00:30',end_time:'01:30',start_next_day:false,end_next_day:false}
 ]}};
 assert.match(conflict([visit],nextDayOverlap),/Cruce/);
 assert.equal(conflict([visit],sameClockPreviousDay),null);
});
test('suggestion inicia en final previo',()=>assert.equal(nextTareoStart([base],'u1','2026-11-12'),'05:30'));
