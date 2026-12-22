import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
test('Salidas reserva por día y revierte toda la jornada si una fila cambió',async()=>{
 const db=new PGlite();
 try{
 await db.exec(`create role authenticated; create role anon; create schema auth; create schema tareo_private;
 create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
 create table work_records(id uuid primary key default gen_random_uuid(),owner_id uuid default auth.uid(),work_date date default current_date,kind text default 'salida',status text default 'borrador',updated_at timestamptz default now(),contractor text,foreman text,sst text,task_detail text default 'Salida',start_time time,end_time time,duration_minutes int,comments text,displacements jsonb default '[]',shift text,unit_name text,service_name text);
 insert into work_records default values;insert into work_records default values;`);
 await db.transaction(tx=>tx.exec(readFileSync('supabase/migrations/20261222204500_salida_diaria.sql','utf8')));
 const create=()=>db.exec('insert into work_records default values');
 await assert.rejects(create(),/Ya existe/);
 await db.exec("insert into work_records(kind) values('tareo');insert into work_records(work_date) values(current_date+1)");
 await assert.rejects(db.exec('update work_records set work_date=current_date where work_date>current_date'),/Ya existe/);
 const items=(await db.query("select jsonb_agg(to_jsonb(w) order by id) a from work_records w where kind='salida' and work_date=current_date")).rows[0].a;
 items.forEach(x=>x.status='enviado');
 await assert.rejects(db.exec("update work_records set status='enviado' where id=(select id from work_records where kind='salida' and work_date=current_date limit 1)"),/jornada completa/);
 const save=a=>db.query('select * from save_salida_batch($1)',[JSON.stringify(a)]);
 await assert.rejects(save([items[0],{...items[1],updated_at:null}]),/cambió/);
 assert.equal((await db.query("select * from work_records where status='enviado'")).rows.length,0);
 assert.equal((await save(items)).rows.length,2);
 await db.exec("delete from work_records where kind='salida' and work_date=current_date");
 await create();
 }finally{await db.close()}
});
