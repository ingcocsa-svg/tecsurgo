import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {reviewId as id,reviewUser as user,reviewOwner as owner} from './fixtures/migration-review-db.mjs';

const db=new PGlite();
const admin=id(1),pendingAdmin=id(2),supervisor=id(3),deptA=id(101),deptB=id(102);
const apply=()=>fs.readFile(new URL('../supabase/migrations/20261215172740_admin_delete_work_record.sql',import.meta.url),'utf8');

before(async()=>{
 await db.exec(`
  create role anon;
  create role authenticated;
  create schema auth;
  grant usage on schema auth to anon,authenticated;
  create function auth.uid() returns uuid language sql stable
   as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  grant execute on function auth.uid() to authenticated;

  create schema tareo_private;
  create schema tareo360_execution;
  create schema tareo360_user_admin;
  grant usage on schema tareo_private,tareo360_execution,tareo360_user_admin to authenticated;

  create table public.profiles(
   id uuid primary key,role text not null,active boolean not null,
   approval_status text not null,department_id uuid
  );
  create table public.work_records(
   id uuid primary key,owner_id uuid not null,department_id uuid,kind text not null,
   work_date date not null,jornada_date date,execution_version smallint,
   status text not null,task_detail text not null default ''
  );
  create table public.record_audit(
   id bigint generated always as identity primary key,record_id uuid not null,
   changed_by uuid,action text not null,previous_data jsonb,new_data jsonb,
   changed_at timestamptz not null default now()
  );
  create table tareo360_execution.reservations(
   record_id uuid primary key references public.work_records(id) on delete cascade,
   owner_id uuid not null
  );

  create function tareo_private.is_admin() returns boolean
   language sql stable security definer set search_path=''
   as $$select exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.active and p.role='admin')$$;
  create function tareo_private.is_active() returns boolean
   language sql stable security definer set search_path=''
   as $$select exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.active)$$;
  create function tareo360_user_admin.is_assistant_in_department(uuid) returns boolean
   language sql stable security definer set search_path='' as $$select false$$;
  create function tareo_private.assert_client_build(bigint) returns void
   language plpgsql security definer set search_path='' as $$begin return; end$$;

  create function tareo360_execution.guard_activity_delete() returns trigger
   language plpgsql security definer set search_path='' as $$
   declare actor public.profiles;
   begin
    select * into actor from public.profiles
    where id=(select auth.uid()) and active and approval_status='approved';
    if actor.id is null or actor.role not in ('supervisor','admin') or actor.id<>old.owner_id then
     raise exception 'Solo el supervisor propietario puede quitar esta actividad';
    end if;
    if old.kind<>'tareo' or old.execution_version is distinct from 1 then
     raise exception 'Solo se pueden quitar actividades nuevas del Tareo';
    end if;
    if old.status not in ('borrador','observado') then
     raise exception 'Solo se pueden quitar actividades de jornadas en borrador u observadas';
    end if;
    if current_setting('tareo360.execution_rpc',true) is distinct from 'authorized' then
     raise exception 'Usa el guardado de jornada para quitar una actividad' using errcode='42501';
    end if;
    perform tareo_private.assert_client_build(nullif(current_setting('tareo360.client_build',true),'')::bigint);
    return old;
   end
   $$;
  create function tareo_private.audit_work_record() returns trigger
   language plpgsql security definer set search_path='' as $$
   begin
    if tg_op='DELETE' then
     insert into public.record_audit(record_id,changed_by,action,previous_data,new_data)
     values(old.id,auth.uid(),'DELETE',to_jsonb(old),null);
     return old;
    end if;
    return old;
   end
   $$;
  create trigger record_00_execution_delete_guard before delete on public.work_records
   for each row execute function tareo360_execution.guard_activity_delete();
  create trigger record_audit_log after delete on public.work_records
   for each row execute function tareo_private.audit_work_record();

  alter table public.work_records enable row level security;
  create policy records_active_guard on public.work_records as restrictive for all to authenticated
   using(tareo_private.is_active()) with check(tareo_private.is_active());
  create policy records_department_guard on public.work_records as restrictive for all to authenticated
   using(tareo_private.is_admin() or exists(
    select 1 from public.profiles actor where actor.id=auth.uid() and actor.active
     and actor.approval_status='approved' and actor.role in('jefe','supervisor','asistente_operativo')
     and actor.department_id=work_records.department_id
   ))
   with check(tareo_private.is_admin() or exists(
    select 1 from public.profiles actor where actor.id=auth.uid() and actor.active
     and actor.approval_status='approved' and actor.role in('jefe','supervisor','asistente_operativo')
     and actor.department_id=work_records.department_id
   ));
  create policy records_assistant_no_delete on public.work_records as restrictive for delete to authenticated
   using(not tareo360_user_admin.is_assistant_in_department(null::uuid));
  create policy records_read on public.work_records for select to authenticated
   using(tareo_private.is_active() and (owner_id=auth.uid() or tareo_private.is_admin()));
  create policy records_update on public.work_records as permissive for update to authenticated
   using(tareo_private.is_admin() or owner_id=auth.uid())
   with check(tareo_private.is_admin() or owner_id=auth.uid());
  create policy records_update_role_guard on public.work_records as restrictive for update to authenticated
   using(tareo_private.is_admin() or owner_id=auth.uid())
   with check(tareo_private.is_admin() or owner_id=auth.uid());
  create policy records_tareo_delete_allow on public.work_records as permissive for delete to authenticated
   using(kind='tareo' and execution_version=1 and owner_id=(select auth.uid()) and status in('borrador','observado'));
  create policy records_tareo_delete_guard on public.work_records as restrictive for delete to authenticated
   using(kind='tareo' and execution_version=1 and owner_id=(select auth.uid())
    and status in('borrador','observado')
    and current_setting('tareo360.execution_rpc',true)='authorized');

  grant select on public.profiles to authenticated;
  grant select,update,delete on public.work_records to authenticated;
  grant select on public.record_audit to authenticated;
  grant select,insert,delete on tareo360_execution.reservations to authenticated;
 `);

 await owner(db,`insert into public.profiles(id,role,active,approval_status,department_id) values
  ($1,'admin',true,'approved',null),
  ($2,'admin',true,'pending',null),
  ($3,'supervisor',true,'approved',$4)`,[admin,pendingAdmin,supervisor,deptA]);

 await owner(db,`insert into public.work_records(id,owner_id,department_id,kind,work_date,jornada_date,execution_version,status,task_detail) values
  ($1,$2,$3,'tareo','2026-12-10','2026-12-10',1,'aprobado','Tareo A'),
  ($4,$2,$3,'tareo','2026-12-10','2026-12-10',1,'enviado','Tareo B'),
  ($5,$2,$3,'tareo','2026-12-11','2026-12-11',1,'borrador','Tareo otra fecha'),
  ($6,$2,$3,'salida','2026-12-12',null,null,'aprobado','Salida A'),
  ($7,$2,$3,'salida','2026-12-12',null,null,'enviado','Salida B'),
  ($8,$2,$9,'salida','2026-12-12',null,null,'borrador','Salida otro departamento'),
  ($10,$2,$3,'acompanamiento','2026-12-13',null,null,'aprobado','Acompañamiento A')`,
 [id(101),supervisor,deptA,id(102),id(103),id(111),id(112),id(113),deptB,id(121)]);

 await owner(db,`insert into tareo360_execution.reservations(record_id,owner_id) values
  ($1,$2),($3,$2),($4,$2),($5,$2),($6,$2)`,
 [id(101),supervisor,id(102),id(111),id(112),id(121)]);

 await db.exec(await apply());
 await db.exec(`alter table public.work_records add column updated_at timestamptz default '2026-12-01Z'; create function tareo360_execution.assert_month_open(uuid,date) returns void language plpgsql as $$ begin return; end $$;`);
 await db.exec(await fs.readFile('supabase/migrations/20261218223000_delete_own_draft.sql','utf8'));
});
after(async()=>{await db.close()});

test('solo admin activo y aprobado puede borrar la jornada completa de Tareo y conservar auditoría',async()=>{
 const result=await user(db,admin,'select public.admin_delete_work_record($1) as deleted',[id(101)]);
 assert.equal(result.rows[0].deleted,2);
 const remaining=(await owner(db,'select id from public.work_records where kind=\'tareo\' order by id')).rows.map(r=>r.id);
 assert.deepEqual(remaining,[id(103)]);
 const audit=(await owner(db,`select record_id,changed_by,action,previous_data->>'task_detail' as detail
  from public.record_audit where action='DELETE' and record_id in($1,$2) order by record_id`,[id(101),id(102)])).rows;
 assert.equal(audit.length,2);
 assert.ok(audit.every(row=>row.changed_by===admin&&row.action==='DELETE'&&row.detail.startsWith('Tareo')));
 assert.equal((await owner(db,'select count(*)::int as n from tareo360_execution.reservations where record_id in($1,$2)',[id(101),id(102)])).rows[0].n,0);
});

test('Salidas borra todos los registros de la misma jornada, departamento y supervisor, no los de otro departamento',async()=>{
 const result=await user(db,admin,'select public.admin_delete_work_record($1) as deleted',[id(111)]);
 assert.equal(result.rows[0].deleted,2);
 assert.equal((await owner(db,'select count(*)::int as n from public.work_records where id in($1,$2)',[id(111),id(112)])).rows[0].n,0);
 assert.equal((await owner(db,'select count(*)::int as n from public.work_records where id=$1',[id(113)])).rows[0].n,1);
 assert.equal((await owner(db,'select count(*)::int as n from public.record_audit where action=\'DELETE\' and record_id in($1,$2)',[id(111),id(112)])).rows[0].n,2);
});

test('Acompañamiento elimina únicamente el registro seleccionado',async()=>{
 const result=await user(db,admin,'select public.admin_delete_work_record($1) as deleted',[id(121)]);
 assert.equal(result.rows[0].deleted,1);
 assert.equal((await owner(db,'select count(*)::int as n from public.work_records where id=$1',[id(121)])).rows[0].n,0);
 assert.equal((await owner(db,'select count(*)::int as n from public.record_audit where action=\'DELETE\' and record_id=$1',[id(121)])).rows[0].n,1);
});

test('supervisor, admin pendiente y anónimo no pueden usar la eliminación administrativa',async()=>{
 await assert.rejects(user(db,supervisor,'select public.admin_delete_work_record($1)',[id(103)]),{code:'42501'});
 await assert.rejects(user(db,pendingAdmin,'select public.admin_delete_work_record($1)',[id(103)]),{code:'42501'});
 await assert.rejects(user(db,null,'select public.admin_delete_work_record($1)',[id(103)],'anon'),{code:'42501'});
 assert.equal((await owner(db,'select count(*)::int as n from public.work_records where id=$1',[id(103)])).rows[0].n,1);
});

test('un administrador no puede borrar directamente por la tabla fuera de la RPC',async()=>{
 const direct=await user(db,admin,'delete from public.work_records where id=$1 returning id',[id(103)]);
 assert.equal(direct.rows.length,0);
 assert.equal((await owner(db,'select count(*)::int as n from public.work_records where id=$1',[id(103)])).rows[0].n,1);
});

test('supervisor no puede borrar directamente una actividad Tareo sin la RPC de jornada existente',async()=>{
 const direct=await user(db,supervisor,'delete from public.work_records where id=$1 returning id',[id(103)]);
 assert.equal(direct.rows.length,0);
 assert.equal((await owner(db,'select count(*)::int as n from public.work_records where id=$1',[id(103)])).rows[0].n,1);
});

test('la RPC rechaza un identificador inexistente sin afectar otros registros',async()=>{
 await assert.rejects(user(db,admin,'select public.admin_delete_work_record($1)',[id(999)]),{code:'P0002'});
 assert.equal((await owner(db,'select count(*)::int as n from public.work_records')).rows[0].n,2);
});

test('Solo borradores propios completos y sin cambios, con auditoría',async()=>{
 const remove=(actor,n,ids,stamp='2026-12-01Z')=>user(db,actor,'select public.delete_own_draft($1,$2) as n',[id(n),JSON.stringify(Object.fromEntries(ids.map(i=>[id(i),stamp])))]);
 await owner(db,"insert into public.profiles values($1,'supervisor',true,'approved',$2)",[id(4),deptA]);
 for(const [n,kind,status] of [[301,'tareo','borrador'],[302,'tareo','borrador'],[303,'salida','borrador'],[304,'salida','enviado'],[305,'acompanamiento','borrador'],[306,'acompanamiento','observado']]){
  await owner(db,"insert into public.work_records(id,owner_id,department_id,kind,status,work_date) values($1,$2,$3,$4,$5,'2026-12-18')",[id(n),supervisor,deptA,kind,status]);
 }
 for(const actor of [admin,pendingAdmin,id(4)])await assert.rejects(remove(actor,305,[305]),{code:'42501'});
 await assert.rejects(remove(supervisor,306,[306]),{code:'42501'});
 await assert.rejects(remove(supervisor,303,[303,304]),/cambió/);
 await assert.rejects(remove(supervisor,301,[301]),/cambió/);
 await assert.rejects(remove(supervisor,305,[305],'2026-12-02Z'),/cambió/);
 await owner(db,"update public.work_records set status='borrador' where id=$1",[id(304)]);
 for(const ids of [[301,302],[303,304],[305]])assert.equal((await remove(supervisor,ids[0],ids)).rows[0].n,ids.length);
 assert.equal((await owner(db,"select count(*)::int n from public.record_audit where changed_by=$1 and action='DELETE'",[supervisor])).rows[0].n,5);
});
