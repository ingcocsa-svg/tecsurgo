import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSync} from 'esbuild';
const {calendarDays}=await import('data:text/javascript;base64,'+Buffer.from(buildSync({
 entryPoints:['src/calendarDays.ts'],bundle:true,write:false,format:'esm'
}).outputFiles[0].contents).toString('base64'));
const people=[{id:'a',dep:'x',sec:'s'},{id:'b',dep:'y',sec:'t'}];
const goals={people,entries:[],days:[[],[],[]]};
const run=(records=[],data=goals,filter='both',roster=people)=>calendarDays('2026-12','2026-12-22',roster,records,data,filter);
const row=(kind,status,day='2026-12-01')=>({owner_id:'a',kind,status,work_date:day});
test('Cuenta personas por día, respeta Perú y cambios del calendario y omite fechas futuras',()=>{
 const days=run([],{...goals,entries:[{k:'calendar',d:'2026-12-05',val:'Laborable'}]});
 assert.equal(days.length,31);
 assert.equal(days[0].missing,2);
 assert.equal(days[4].missing,2);
 for(const n of [6,8,9,23,25])assert.equal(days[n-1].missing,0);
 assert.equal(days[22].rows.length,0);
});
test('Jornada nocturna, estados mixtos, borradores y observados no se confunden con falta de registro',()=>{
 const night={...row('tareo','enviado','2026-12-02'),jornada_date:'2026-12-01'};
 const days=run([night,night,row('salida','borrador'),row('salida','observado','2026-12-02')]);
 assert.equal(days[0].missing,1);
 assert.equal(days[0].review,1);
 assert.equal(days[0].registered,1);assert.equal(days[0].complete,0);
 assert.deepEqual(days[1].rows[0].items.map(x=>x.state),['missing','observado']);
 assert.equal(run([night,row('tareo','borrador')])[0].rows[0].items[0].state,'mixed');
 assert.equal(run([night],goals,'tareo',[people[1]])[0].registered,0);
});
test('Se respetan ausencias, exoneraciones, metas parciales, alta en Lima y permisos de metas',()=>{
 const entries=[{k:'absence',subject:'a',d:'2026-12-01'},
 {k:'rule',module:'tareo',subject:'y',d:'2026-12-01',val:'Exoneración'},
 {k:'rule',module:'salida',subject:'t',d:'2026-12-01',val:'Porcentaje',amount:50}];
 const days=run([],{...goals,entries});
 assert.equal(days[0].missing,0);
 assert.deepEqual(days[0].rows[1].items.map(x=>x.state),['exempt','optional']);
 assert.equal(days[1].missing,1);
 const start=run([],goals,'both',[{id:'a',approved_at:'2026-12-03T02:00:00Z'}]);
 assert.equal(start[0].missing,0);assert.equal(start[1].missing,1);
 assert.equal(run([],{...goals,people:[people[0]]})[0].missing,1);
 assert.equal(calendarDays('2026-12','2026-12-22',people,[],undefined,'both')[0].missing,0);
});
test('Acompañamiento indica avance trimestral, nunca faltantes diarios',()=>{
 const days=run([row('acompanamiento','aprobado')],{...goals,days:[[['a','acompanamiento','2026-10-01','aprobado']],[],[['a','acompanamiento','2026-12-01','aprobado']]]},'acompanamiento');
 assert.ok(days.every(d=>!d.missing));assert.equal(days[0].registered,1);
 assert.equal(days[1].rows[0].items[0].progress,'2 de 12 en el trimestre');
});
