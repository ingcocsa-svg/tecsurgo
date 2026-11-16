import {test,before} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
let api;
before(async()=>{const result=await build({entryPoints:['src/operationalPolicyDraft.ts'],bundle:true,platform:'node',format:'cjs',write:false});const module={exports:{}};new Function('module','exports',result.outputFiles[0].text)(module,module.exports);api=module.exports});
const calendar=(start,end,holidays=[])=>{const rows=[];for(let d=new Date(start+'T00:00:00Z');d<=new Date(end+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+1)){const date=d.toISOString().slice(0,10);rows.push({date,working:![0,6].includes(d.getUTCDay())&&!holidays.includes(date),validated:true,source:'Calendario sintético para prueba'})}return rows};
test('cierre usa el tercer hábil validado y falla ante calendario incompleto',()=>{
 const c=calendar('2030-02-01','2030-02-10',['2030-02-04']);assert.equal(api.closingDeadline('2030-01',c),'2030-02-06T23:59:59.999-05:00');
 assert.throws(()=>api.closingDeadline('2030-01',[]),/Calendario/);
 assert.throws(()=>api.closingDeadline('2030-13',c),/Fecha/);
});
test('meta mensual no descuenta dos veces un feriado, fin de semana o ajuste repetido',()=>{
 const c=calendar('2030-02-01','2030-02-07',['2030-02-04']);
 assert.equal(api.monthlyTarget('2030-02-01','2030-02-07',c,[]),4);
 assert.equal(api.monthlyTarget('2030-02-01','2030-02-07',c,['2030-02-02','2030-02-04','2030-02-05','2030-02-05']),3);
});
test('cumplimiento usa >95 sin redondear para decidir, meta cero y extras explícitos',()=>{
 assert.equal(api.compliance(20,21).meetsThreshold,true);assert.equal(api.compliance(21,21).percentage,100);
 assert.equal(api.compliance(19,20).meetsThreshold,false);assert.equal(api.compliance(0,0).percentage,null);
 assert.equal(api.compliance(22,21).extra,1);assert.throws(()=>api.compliance(-1,21));
});
test('continuidad admite inicio 04:00 y medianoche sin imponer turnos fijos',()=>{
 const s=(start,end)=>({supervisorId:'sintetico',jornadaId:'jornada-real',start,end});
 assert.deepEqual(api.checkContinuity([s('2030-02-01T04:00-05:00','2030-02-01T06:00-05:00'),s('2030-02-01T06:00-05:00','2030-02-01T08:00-05:00')]),[]);
 assert.deepEqual(api.checkContinuity([s('2030-02-01T23:00-05:00','2030-02-02T01:00-05:00'),s('2030-02-02T01:00-05:00','2030-02-02T02:00-05:00')]),[]);
 const rows=[s('2030-02-01T04:00-05:00','2030-02-01T06:00-05:00'),s('2030-02-01T07:00-05:00','2030-02-01T08:00-05:00')];
 assert.equal(api.checkContinuity(rows)[0].type,'unjustified_gap');
 const gap={...s('2030-02-01T06:00-05:00','2030-02-01T07:00-05:00'),reviewerId:'jefe-asignado',reason:'Excepción sintética aprobada',approved:true};
 assert.deepEqual(api.checkContinuity(rows,[gap]),[]);assert.equal(api.checkContinuity(rows,[{...gap,reviewerId:'sintetico'}]).length,1);
 rows[1].start='2030-02-01T05:00-05:00';assert.equal(api.checkContinuity(rows)[0].type,'overlap');
 rows[1].jornadaId='otra-jornada';assert.equal(api.checkContinuity(rows)[0].type,'overlap');
 rows[1].supervisorId='otro-supervisor';assert.deepEqual(api.checkContinuity(rows),[]);
 assert.throws(()=>api.checkContinuity([s('2030-02-01T24:00-05:00','2030-02-02T02:00-05:00')]),/fecha y hora/);
});
test('no asignación se documenta cuando no hay cuadrillas ni SST',()=>{
 assert.equal(api.requiresNoAssignmentReason(0,''),true);assert.equal(api.requiresNoAssignmentReason(1,''),false);assert.equal(api.requiresNoAssignmentReason(0,'SST sintético'),false);
});
