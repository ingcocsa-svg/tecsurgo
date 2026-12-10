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

test('la corrección de sección evita actualizar dos veces el perfil vinculado',async()=>{
 const sql=await fs.readFile(new URL('../supabase/migrations/20261210161939_avoid_duplicate_profile_section_update.sql',import.meta.url),'utf8');
 const oldStatement='update public.profiles set section_id=section where id=person.auth_user_id;';
 const newStatement='update public.profiles set section_id=section where id=person.auth_user_id and section_id is distinct from section;';
 assert.ok(sql.includes(oldStatement),'debe reconocer la instrucción original exacta');
 assert.ok(sql.includes(newStatement),'debe limitar la escritura a cambios reales de sección');
 assert.match(sql,/pg_get_functiondef\('tareo360_user_admin\.correct_personnel\(uuid,bigint,jsonb,text\)'::regprocedure\)/);
 assert.match(sql,/position\(old_statement in definition\)=0/);
 assert.match(sql,/execute definition/);
});
