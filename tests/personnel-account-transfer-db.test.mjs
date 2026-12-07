import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createReviewFixture,reviewId,reviewOwner,reviewUser} from './fixtures/migration-review-db.mjs';

const admin=reviewId(1),newUser=reviewId(4),oldUser=reviewId(6),department=reviewId(101);
const readMigration=name=>fs.readFile(new URL(`../supabase/migrations/${name}`,import.meta.url),'utf8');
const declaration={given_names:'ALEXANDER MAXIMILIANO',paternal_surname:'QUIROZ',maternal_surname:'CÁCERES',dni:'74535713',
 requested_department_id:department,requested_section_id:null,job_title:'Supervisor',claimed_code:null,requested_role:'supervisor',comments:'Cuenta nueva confirmada por RR. HH.'};

async function setup(){
 const db=await createReviewFixture();
 await reviewOwner(db,"alter table auth.identities add column identity_data jsonb not null default '{}'::jsonb");
 await reviewOwner(db,"update auth.identities i set identity_data=jsonb_build_object('email',u.email,'email_verified',true) from auth.users u where u.id=i.user_id");
 for(const name of ['20261112214849_user_administration.sql','20261113162103_personnel_directory.sql','20261115194124_user_registration_requests.sql'])await db.exec(await readMigration(name));
 await reviewOwner(db,`insert into public.departments(id,name,active) values
  ($1,'EMERGENCIA Y ALUMBRADO PÚBLICO',true),($2,'MANTENIMIENTO BT',true),($3,'MANTENIMIENTO MT',true),
  ($4,'OBRAS BT',true),($5,'OBRAS MT',true),($6,'OPERACIONES CAÑETE',true)`,
  [reviewId(102),reviewId(103),reviewId(104),reviewId(105),reviewId(106),reviewId(107)]);
 await db.exec(await readMigration('20261114163903_team_assignments_production.sql'));
 await db.exec(await readMigration('20261115211925_simplified_atomic_user_approval.sql'));
 await db.exec(await readMigration('20261204235900_organizational_sections_registration.sql'));
 const section=(await reviewOwner(db,'insert into public.organizational_sections(department_id,name) values($1,$2) returning id',[department,'ALUMBRADO PUBLICO'])).rows[0].id;
 await reviewUser(db,newUser,'select public.save_my_registration($1::jsonb,true,null)',[JSON.stringify({...declaration,requested_section_id:section})]);
 const oldEmail='old-alexander@example.invalid';
 await reviewOwner(db,'alter table auth.users disable trigger auth_profile_created');
 await reviewOwner(db,'insert into auth.users(id,email,raw_user_meta_data,email_confirmed_at,last_sign_in_at) values($1,$2,$3,now(),now())',[oldUser,oldEmail,{full_name:'Alexander Maximiliano Quiroz Caceres'}]);
 await reviewOwner(db,"insert into auth.identities(user_id,provider,identity_data) values($1,'google',$2)",[oldUser,{email:oldEmail,email_verified:true}]);
 await reviewOwner(db,`insert into public.profiles(id,email,full_name,dni,role,active,approval_status,department_id,section_id)
  values($1,$2,'ALEXANDER MAXIMILIANO QUIROZ CÁCERES','74535713','supervisor',true,'approved',$3,$4)`,[oldUser,oldEmail,department,section]);
 await reviewOwner(db,'alter table auth.users enable trigger auth_profile_created');
 await db.exec(await readMigration('20261206205950_recover_rejected_accounts_via_personnel.sql'));
 await db.exec(await readMigration('20261206213000_unify_user_personnel_management.sql'));
 const official={personnel_code:'0000000000',given_names:'ALEXANDER MAXIMILIANO',paternal_surname:'QUIROZ',maternal_surname:'CÁCERES',
  job_title:'Supervisor',authorized_role:'supervisor',department_id:department,section_id:section,
  authorized_email:oldEmail,employment_status:'active'};
 await reviewUser(db,admin,'select public.admin_import_personnel($1::jsonb)',[JSON.stringify([official])]);
 const person=(await reviewOwner(db,"select * from public.personnel_directory where personnel_code='0000000000'")).rows[0];
 await reviewOwner(db,"update public.personnel_directory set auth_user_id=$2,link_status='linked' where id=$1",[person.id,oldUser]);
 await db.exec(await readMigration('20261207120000_transfer_personnel_account.sql'));
 await db.exec(await readMigration('20261207150000_transfer_uses_verified_registration_name.sql'));
 const profileRevisions=(await reviewOwner(db,'select id,revision from public.profiles where id in($1,$2)',[newUser,oldUser])).rows;
 const personRevision=(await reviewOwner(db,'select revision from public.personnel_directory where id=$1',[person.id])).rows[0].revision;
 const registration=(await reviewOwner(db,'select revision from public.user_registration_requests where auth_user_id=$1',[newUser])).rows[0];
 return {db,section,person,oldEmail,oldRevision:profileRevisions.find(x=>x.id===oldUser).revision,newRevision:profileRevisions.find(x=>x.id===newUser).revision,personRevision,registrationRevision:registration.revision};
}
const transfer=(db,ctx,identityVerified=true)=>reviewUser(db,admin,
 'select public.admin_transfer_personnel_account($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) as result',
 [newUser,ctx.newRevision,oldUser,ctx.oldRevision,ctx.person.id,ctx.personRevision,ctx.registrationRevision,
  '74535713','000004444','RR. HH. confirmó la identidad y la titularidad de ambas cuentas.',identityVerified]);

test('transfiere ficha y DNI a la cuenta Google nueva en una sola transacción',async()=>{
 const ctx=await setup(),db=ctx.db;
 try{
  await assert.rejects(transfer(db,ctx,false),{code:'22023'});
  const before=(await reviewOwner(db,'select id,owner_id,department_id,task_detail from public.work_records order by id')).rows;
  const result=(await transfer(db,ctx,true)).rows[0].result;
  assert.equal(result.status,'transferred');
  const profiles=(await reviewOwner(db,'select id,email,dni,role,active,approval_status,department_id,section_id from public.profiles where id in($1,$2)',[newUser,oldUser])).rows;
  const replacement=profiles.find(x=>x.id===newUser),previous=profiles.find(x=>x.id===oldUser);
  assert.equal(replacement.email,'fixture4@example.invalid');assert.equal(replacement.dni,'74535713');
  assert.equal(replacement.active,true);assert.equal(replacement.approval_status,'approved');
  assert.equal(replacement.role,'supervisor');assert.equal(replacement.department_id,department);assert.equal(replacement.section_id,ctx.section);
  assert.equal(previous.dni,null);assert.equal(previous.active,false);assert.equal(previous.approval_status,'disabled');
  const linked=(await reviewOwner(db,'select auth_user_id,link_status,personnel_code,authorized_email from public.personnel_directory where id=$1',[ctx.person.id])).rows[0];
  assert.equal(linked.auth_user_id,newUser);assert.equal(linked.link_status,'linked');
  assert.equal(linked.personnel_code,'000004444');assert.equal(linked.authorized_email,'fixture4@example.invalid');
  assert.equal((await reviewOwner(db,"select count(*)::int n from public.profiles where dni='74535713'")).rows[0].n,1);
  assert.equal((await reviewOwner(db,"select count(*)::int n from public.personnel_link_requests where auth_user_id=$1 and status='approved' and candidate_personnel_id=$2",[newUser,ctx.person.id])).rows[0].n,1);
  assert.equal((await reviewOwner(db,"select count(*)::int n from public.personnel_link_audit where auth_user_id=$1 and action='attach' and details->>'operation'='account_transfer'",[newUser])).rows[0].n,1);
  assert.equal((await reviewOwner(db,"select count(*)::int n from public.user_approval_audit where target_id=$1 and action='disable'",[oldUser])).rows[0].n,1);
  assert.equal((await reviewOwner(db,"select count(*)::int n from public.user_approval_audit where target_id=$1 and action='approve'",[newUser])).rows[0].n,1);
  assert.deepEqual((await reviewOwner(db,'select id,owner_id,department_id,task_detail from public.work_records order by id')).rows,before);
 }finally{await db.close()}
});

test('bloquea la transferencia si la cuenta anterior tiene tareos históricos',async()=>{
 const ctx=await setup(),db=ctx.db;
 try{
  await reviewUser(db,oldUser,"insert into public.work_records(owner_id,department_id,kind,work_date,task_detail) values($1,$2,'tareo','2026-12-07','Registro histórico protegido')",[oldUser,department]);
  await assert.rejects(transfer(db,ctx,true),{code:'55000'});
  const old=(await reviewOwner(db,'select dni,active,approval_status from public.profiles where id=$1',[oldUser])).rows[0];
  const next=(await reviewOwner(db,'select dni,active,approval_status from public.profiles where id=$1',[newUser])).rows[0];
  assert.equal(old.dni,'74535713');assert.equal(old.active,true);assert.equal(old.approval_status,'approved');
  assert.equal(next.dni,null);assert.equal(next.active,false);assert.equal(next.approval_status,'pending');
 }finally{await db.close()}
});
