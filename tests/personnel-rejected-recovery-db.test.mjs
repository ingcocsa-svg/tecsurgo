import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createReviewFixture,reviewId,reviewOwner,reviewUser} from './fixtures/migration-review-db.mjs';

let db;
const admin=reviewId(1),department=reviewId(101);
async function addGoogleUser(n){
 const id=reviewId(n),email=`fixture${n}@example.invalid`;
 await reviewOwner(db,'insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at,last_sign_in_at) values($1,$2,$3,$4,now())',[id,email,{full_name:'Nombre de Google sin autoridad'},new Date().toISOString()]);
 await reviewOwner(db,"insert into auth.identities(user_id,provider,identity_data) values($1,'google',$2)",[id,{email,email_verified:true}]);
 return {id,email};
}

before(async()=>{
 db=await createReviewFixture();
 await reviewOwner(db,"alter table auth.identities add column identity_data jsonb not null default '{}'::jsonb");
 await reviewOwner(db,"update auth.identities i set identity_data=jsonb_build_object('email',u.email,'email_verified',true) from auth.users u where u.id=i.user_id");
 const administration=await fs.readFile(new URL('../supabase/migrations/20261112214849_user_administration.sql',import.meta.url),'utf8');
 await db.exec(administration);
 const personnel=await fs.readFile(new URL('../supabase/migrations/20261113162103_personnel_directory.sql',import.meta.url),'utf8');
 await db.exec(personnel);
 await reviewOwner(db,'create table if not exists public.team_assignments(supervisor_id uuid,chief_id uuid,valid_from date,valid_until date)');
 const recovery=await fs.readFile(new URL('../supabase/migrations/20261206210000_recover_rejected_accounts_via_personnel.sql',import.meta.url),'utf8');
 await db.exec(recovery);
});
after(async()=>{if(db)await db.close()});

test('recupera la misma cuenta rechazada al vincular una ficha oficial, sin mover registros',async()=>{
 const rejected=await addGoogleUser(16);
 await reviewOwner(db,"update public.profiles set full_name='Jose Garcia',role='supervisor',active=false,approval_status='rejected',department_id=$2 where id=$1",[rejected.id,department]);
 const official={
  personnel_code:'SUP-RECOVER',given_names:'JOSE',paternal_surname:'GARCIA',maternal_surname:'ROJAS',
  job_title:'Supervisor de prueba',authorized_role:'supervisor',department_id:department,
  authorized_email:rejected.email,employment_status:'active'
 };
 await reviewUser(db,admin,'select public.admin_import_personnel($1::jsonb)',[JSON.stringify([official])]);
 const person=(await reviewOwner(db,"select * from public.personnel_directory where personnel_code='SUP-RECOVER'")).rows[0];
 const recordsBefore=(await reviewOwner(db,'select id,owner_id,department_id,task_detail from public.work_records order by id')).rows;

 await reviewUser(db,admin,'select public.admin_attach_existing_personnel($1,$2,$3,$4)',[
  person.id,rejected.id,'Identidad verificada mediante RRHH',true
 ]);

 const profile=(await reviewOwner(db,'select id,email,full_name,role,active,approval_status,department_id from public.profiles where id=$1',[rejected.id])).rows[0];
 const linked=(await reviewOwner(db,'select auth_user_id,link_status from public.personnel_directory where id=$1',[person.id])).rows[0];
 assert.equal(profile.id,rejected.id);
 assert.equal(profile.email,rejected.email);
 assert.equal(profile.full_name,'JOSE GARCIA ROJAS');
 assert.equal(profile.role,'supervisor');
 assert.equal(profile.active,true);
 assert.equal(profile.approval_status,'approved');
 assert.equal(profile.department_id,department);
 assert.equal(linked.auth_user_id,rejected.id);
 assert.equal(linked.link_status,'linked');
 assert.equal((await reviewOwner(db,"select count(*)::int n from public.personnel_link_audit where auth_user_id=$1 and action='attach'",[rejected.id])).rows[0].n,1);
 assert.equal((await reviewOwner(db,"select count(*)::int n from public.user_approval_audit where target_id=$1 and action='approve'",[rejected.id])).rows[0].n,1);
 assert.deepEqual((await reviewOwner(db,'select id,owner_id,department_id,task_detail from public.work_records order by id')).rows,recordsBefore);
});
