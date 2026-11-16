import {PGlite} from '@electric-sql/pglite';
import {installTareoPrivateSchema} from './tareo-private-schema.mjs';
export const reviewId=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
export async function reviewOwner(db,sql,params=[]){await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub','',false)");return db.query(sql,params)}
export async function reviewUser(db,id,sql,params=[],role='authenticated'){await db.exec(`reset role;set role ${role}`);await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id||'']);return db.query(sql,params)}
export async function createReviewFixture(options={}){
 const db=new PGlite(options.pgliteOptions);
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
  create schema auth;grant usage on schema auth to anon,authenticated;
  create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb,email_confirmed_at timestamptz,last_sign_in_at timestamptz);
  create table auth.identities(user_id uuid,provider text);
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 `);
 await installTareoPrivateSchema(db,options);
 await db.exec('grant select,insert,update,delete on all tables in schema public to authenticated;grant usage on all sequences in schema public to authenticated;');
 for(const n of [1,2,3,4]){
  await db.query('insert into auth.users values($1,$2,$3,now(),now())',[reviewId(n),n===1?'fixture1@example.invalid':`fixture${n}@example.invalid`,{full_name:`Persona sintética ${n}`}]);
  await db.query("insert into auth.identities values($1,'google')",[reviewId(n)]);
 }
 await db.query("insert into public.departments(id,name) values($1,'Área de prueba')",[reviewId(101)]);
 await db.query("update public.profiles set role=case when id in($1,$2) then 'admin' else 'supervisor' end,active=id<>$3,department_id=$4",[reviewId(1),reviewId(2),reviewId(4),reviewId(101)]);
 await reviewUser(db,reviewId(3),"insert into public.work_records(owner_id,department_id,kind,work_date,task_detail) values($1,$2,'tareo','2026-11-12','Registro sintético conservado')",[reviewId(3),reviewId(101)]);
 await reviewOwner(db,'select 1');
 // REVOKE removes direct column grants, but an inherited role can still grant them.
 await db.exec(`create role legacy_profile_writer;
  alter default privileges in schema public grant all on sequences to authenticated;
  alter default privileges grant usage,create on schemas to authenticated;
  grant update(role,active) on public.profiles to authenticated,legacy_profile_writer;
  grant legacy_profile_writer to authenticated;
  create policy legacy_self_update on public.profiles for update to authenticated using(id=(select auth.uid())) with check(id=(select auth.uid()));
  grant select on public.work_records to anon;
  create policy legacy_anonymous_read on public.work_records for select to anon using(true);
 `);
 return db;
}
