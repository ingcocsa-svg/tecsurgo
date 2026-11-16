import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {btree_gist} from '@electric-sql/pglite/contrib/btree_gist';
import {createReviewFixture,reviewId as id,reviewOwner as owner,reviewUser as user} from './fixtures/migration-review-db.mjs';

let db;
const migration=name=>fs.readFile(new URL('../supabase/migrations/'+name,import.meta.url),'utf8');
const admin=id(1),supervisor=id(3),dept=id(101);
const sourceHash='a'.repeat(64);
const pair=(letter,control,operation,department=dept)=>({source_key:letter.repeat(64),department_id:department,control_name:control,operation_name:operation});
before(async()=>{
 db=await createReviewFixture({pgliteOptions:{extensions:{btree_gist}}});
 await owner(db,"alter table auth.identities add column identity_data jsonb not null default '{}'::jsonb");
 // Only synthetic fixture rows are cleared to model a fresh administrative start.
 await owner(db,'delete from public.work_records');
 await owner(db,'update public.profiles set department_id=null');
 await owner(db,"update public.profiles set role='supervisor',active=false where id=$1",[id(2)]);
 await owner(db,'delete from public.departments');
 for(const name of [
  '20261112214849_user_administration.sql',
  '20261113162103_personnel_directory.sql',
  '20261114163903_team_assignments_production.sql',
  '20261114163908_tareo_execution_production.sql'
 ])await db.exec(await migration(name));
});
after(async()=>{await db?.close()});

test('las cuatro migraciones arrancan sin departamentos, catálogo, padrón ni equipos',async()=>{
 for(const table of ['departments','catalog_items','personnel_directory','team_assignments','work_records'])
  assert.equal((await owner(db,`select count(*)::int n from public.${table}`)).rows[0].n,0,table);
 const own=(await user(db,admin,'select id,role,active,approval_status,department_id from public.profiles where id=$1',[admin])).rows[0];
 assert.deepEqual([own.role,own.active,own.approval_status,own.department_id],['admin',true,'approved',null]);
 assert.equal((await user(db,admin,'select public.team_assignment_status() version')).rows[0].version,1);
 assert.equal((await user(db,admin,'select public.tareo_execution_status() version')).rows[0].version,1);
});

test('quinta migración deja catálogo vacío y administrador crea su primer departamento',async()=>{
 await owner(db,'select 1');
 await db.exec(await migration('20261114203528_activity_pairs_import.sql'));
 assert.equal((await user(db,admin,'select count(*)::int n from public.activity_pairs')).rows[0].n,0);
 assert.equal((await user(db,admin,'select count(*)::int n from public.activity_import_batches')).rows[0].n,0);
 assert.equal((await user(db,supervisor,'select * from public.activity_pairs')).rows.length,0);
 const saved=(await user(db,admin,"insert into public.departments(name) values('Departamento elegido en el panel') returning id")).rows[0];
 assert.ok(saved.id);
 assert.equal((await owner(db,'select count(*)::int n from public.team_assignments')).rows[0].n,0);
});

test('lote admin conserva control y operación, permite reintento y revierte errores',async()=>{
 const actualDept=(await owner(db,"select id from public.departments where name='Departamento elegido en el panel'")).rows[0].id;
 const rows=[pair('b','Maniobras','Inspección de equipo',actualDept),pair('c','Maniobras','Aislamiento de línea',actualDept)];
 const importRows=(who,batch)=>user(db,who,'select public.admin_import_activity_pairs($1,$2::jsonb) result',[sourceHash,JSON.stringify(batch)]);
 await assert.rejects(importRows(supervisor,rows),{code:'42501'});
 const first=(await importRows(admin,rows)).rows[0].result;
 assert.deepEqual([first.received,first.created,first.existing],[2,2,0]);
 const second=(await importRows(admin,rows)).rows[0].result;
 assert.deepEqual([second.received,second.created,second.existing],[2,0,2]);
 const stored=(await owner(db,'select control_name,operation_name from public.activity_pairs order by operation_name')).rows;
 assert.deepEqual(stored.map(r=>[r.control_name,r.operation_name]),[['Maniobras','Aislamiento de línea'],['Maniobras','Inspección de equipo']]);
 await assert.rejects(importRows(admin,[pair('d','Nuevo control','Nueva operación',actualDept),pair('e','Otro control','Otra operación',id(999))]),/Departamento/);
 assert.equal((await owner(db,'select count(*)::int n from public.activity_pairs')).rows[0].n,2);
 await assert.rejects(importRows(admin,[pair('f','Maniobras','Aislamiento de línea',actualDept)]),{code:'23505'});
 await assert.rejects(user(db,admin,"insert into public.activity_pairs(department_id,source_key,control_name,operation_name,source_hash,created_by) values($1,$2,'X','Y',$3,$4)",[actualDept,'f'.repeat(64),sourceHash,admin]),{code:'42501'});
 assert.equal((await user(db,supervisor,'select control_name,operation_name from public.activity_pairs')).rows.length,0);
 await assert.rejects(user(db,'','select id from public.activity_pairs',[],'anon'),{code:'42501'});
 assert.equal((await owner(db,'select count(*)::int n from public.activity_import_batches')).rows[0].n,2);
 assert.equal((await owner(db,'select count(*)::int n from public.catalog_items')).rows[0].n,0);
});

test('preflight y postcheck de solo lectura se ejecutan tras el arranque administrativo',async()=>{
 await owner(db,'create schema supabase_migrations');
 await owner(db,'create table supabase_migrations.schema_migrations(version text primary key)');
 await owner(db,"insert into supabase_migrations.schema_migrations(version) values ('20261112210904'),('20261112214849'),('20261113162103'),('20261114163903'),('20261114163908'),('20261114203528')");
 for(const name of ['integration_preflight.sql','integration_postcheck.sql']){
  await owner(db,'select 1');
  await db.exec(await fs.readFile(new URL('../supabase/review/'+name,import.meta.url),'utf8'));
 }
 assert.equal((await owner(db,'select count(*)::int n from public.activity_pairs')).rows[0].n,2);
});
