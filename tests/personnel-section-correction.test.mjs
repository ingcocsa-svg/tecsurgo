import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

const migrationPath=new URL('../supabase/migrations/20261205190800_fix_personnel_section_row_arity.sql',import.meta.url);
const oldTuple='(names,paternal,maternal,role_name,dept,mail,state)';
const newTuple='(names,paternal,maternal,role_name,dept,section,mail,state)';

test('la corrección de ficha compara ocho campos e incluye section_id',async()=>{
 const sql=await fs.readFile(migrationPath,'utf8');
 assert.ok(sql.includes(oldTuple),'debe reconocer exactamente la expresión defectuosa');
 assert.ok(sql.includes(newTuple),'debe insertar section en la expresión corregida');
 assert.equal(oldTuple.slice(1,-1).split(',').length,7);
 assert.equal(newTuple.slice(1,-1).split(',').length,8);
 assert.match(sql,/tareo360_user_admin\.correct_personnel\(uuid,bigint,jsonb,text\)'::regprocedure/);
 assert.match(sql,/occurrences<>1/);
 assert.match(sql,/position\(new_tuple in definition\)>0/);
 assert.doesNotMatch(sql,/^\s*(insert|update|delete|truncate|drop)\b/im);
});
