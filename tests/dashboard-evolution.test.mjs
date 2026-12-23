import test from 'node:test'
import assert from 'node:assert/strict'
import {window53,delta53} from '../src/dashboard/evolution.mjs'
const row=(month,real,state='closed')=>({month,state,values:Array.from({length:3},()=>({goal:10,real}))})
test('Ventanas móviles y año calendario',()=>{
 const all=Array.from({length:12},(_,i)=>row('2026-'+String(i+1).padStart(2,'0'),i))
 for(const n of ['3','6','12'])assert.equal(window53(all,'2026-12',n).length,+n)
 assert.equal(window53(all,'2026-07','year').length,7)
 assert.equal(window53(all,'2027-01','3')[0].month,'2026-11')
})
test('Sin datos, reinicios y provisionalidad',()=>{
 const seq=window53([row('2026-09',1),row('2026-10',4),row('2026-12',9,'open')],'2026-12','6')
 assert.equal(delta53(seq,1,0),30)
 assert.equal(delta53(seq,1,2),null)
 assert.equal(seq[2].state,'missing')
 assert.equal(delta53(seq,3,0),null)
 assert.equal(delta53([row('2026-11',1,'partial'),row('2026-12',4)],1,1),null)
 assert.equal(delta53([row('2026-11',1),row('2026-12',4,'open')],1,0),null)
 assert.equal(delta53([row('2026-10',10),row('2026-11',15)],1,2),20)
})
