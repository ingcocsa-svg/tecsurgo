import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import ts from 'typescript';

async function helpers(){
 const source=await fs.readFile('src/accessPolling.ts','utf8');
 const output=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
 return import(`data:text/javascript;base64,${Buffer.from(output).toString('base64')}`);
}

test('el timeout aborta y espera la confirmación de cancelación',async()=>{
 const {abortableRequest}=await helpers();let aborted=false,settled=false;
 await assert.rejects(abortableRequest(signal=>new Promise((_,reject)=>signal.addEventListener('abort',()=>{aborted=true;setTimeout(()=>{settled=true;reject(new DOMException('Aborted','AbortError'))},5)})),5),/tardando demasiado/);
 assert.equal(aborted,true);assert.equal(settled,true);
});

test('PGRST003 y 504 aplican enfriamiento progresivo y acotado',async()=>{
 const {isAccessPoolTimeout,accessCooldown}=await helpers();
 assert.equal(isAccessPoolTimeout({code:'PGRST003'}),true);assert.equal(isAccessPoolTimeout({},504),true);
 assert.deepEqual([1,2,3,8].map(accessCooldown),[30000,60000,120000,300000]);
});

test('temporizador y foco no inician dos verificaciones en el mismo intervalo',async()=>{
 const {canStartAccessCheck}=await helpers();let last=0;const now=40000;
 assert.equal(canStartAccessCheck(now,last,0,false),true);last=now;
 assert.equal(canStartAccessCheck(now,last,0,false),false);assert.equal(canStartAccessCheck(now+30000,last,now+60000,false),false);
 assert.equal(canStartAccessCheck(now+30000,last,0,true),false);
});
