import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const output=await build({entryPoints:['src/recordLoading.ts'],bundle:true,write:false,platform:'node',format:'esm'});
const {collectRecordPages,recordsNeedRefresh,readWorkRecords}=await import('data:text/javascript;base64,'+Buffer.from(output.outputFiles[0].text).toString('base64'));
const rows=Array.from({length:1263},(_,i)=>({id:String(1263-i).padStart(4,'0'),created_at:'2026-12-14T10:00:00+00:00',updated_at:'2026-12-14T10:00:00+00:00'}));
test('complete 1263 rows even with a server page cap below the requested size and identical timestamps',async()=>{
 let calls=0;
 const result=await collectRecordPages(async cursor=>{calls++;const start=cursor?rows.findIndex(r=>r.id===cursor.id)+1:0;return rows.slice(start,start+300)});
 assert.deepEqual(result,rows);assert.equal(calls,6);
});
test('partial data is not returned after error, cancellation, or duplicate cursor',async()=>{
 let calls=0;
 await assert.rejects(collectRecordPages(async()=>{if(calls++)throw Error('network');return rows.slice(0,500)}),/network/);
 await assert.rejects(collectRecordPages(async()=>rows.slice(0,1)),/repetidos/);
 let live=true;
 await assert.rejects(collectRecordPages(async()=>{live=false;return rows.slice(0,1)},()=>live),/cancelada/);
});
test('refresh detects a changed approval or a new/deleted record',()=>{
 assert.equal(recordsNeedRefresh(rows,1263,rows[0]),false);
 assert.equal(recordsNeedRefresh(rows,1263,{...rows[0],updated_at:'2026-12-14T16:00:00+00:00'}),true);
 assert.equal(recordsNeedRefresh(rows,1262,rows[0]),true);
 assert.equal(recordsNeedRefresh(rows,1264,rows[0]),true);
 assert.equal(recordsNeedRefresh([],0,undefined),false);
 assert.equal(recordsNeedRefresh(rows,null,rows[0]),true);
});
test('Supabase read uses stable two-column cursor and bounded sequential requests',async()=>{
 const filters=[];const orders=[];let calls=0;
 const client={from(table){assert.equal(table,'work_records');let cursor=null;const q={select(){return q},order(name,opts){orders.push([name,opts.ascending]);return q},limit(n){assert.equal(n,500);return q},or(expression){filters.push(expression);cursor=expression.split('id.lt.')[1].slice(0,-1);return q},abortSignal(signal){assert.ok(signal instanceof AbortSignal);calls++;const start=cursor?rows.findIndex(r=>r.id===cursor)+1:0;return Promise.resolve({error:null,data:rows.slice(start,start+500)})}};return q}};
 assert.deepEqual(await readWorkRecords(client,()=>true),rows);
 assert.equal(calls,4);
 assert.equal(filters.length,3);
 assert.match(filters[0],/created_at\.lt\..*,and\(created_at\.eq\..*,id\.lt\.0764\)/);
 assert.deepEqual(orders.slice(0,2),[['created_at',false],['id',false]]);
});
