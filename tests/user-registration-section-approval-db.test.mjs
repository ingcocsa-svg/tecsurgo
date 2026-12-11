import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createReviewFixture,reviewId,reviewOwner,reviewUser} from './fixtures/migration-review-db.mjs';

const admin=reviewId(1),worker=reviewId(4),department=reviewId(101);
const read=name=>fs.readFile(new URL(`../supabase/migrations/${name}`,import.meta.url),'utf8');

test('approval persists an administrator-selected section for a legacy request and audits it',async()=>{
 const db=await createReviewFixture();
 try{
  await reviewOwner(db,"alter table auth.identities add column identity_data jsonb not null default '{}'::jsonb");
  await reviewOwner(db,"update auth.identities i set identity_data=jsonb_build_object('email',u.email,'email_verified',true) from auth.users u where u.id=i.user_id");
  for(const name of ['20261112214849_user_administration.sql','20261113162103_personnel_directory.sql','20261115194124_user_registration_requests.sql'])await db.exec(await read(name));
  await reviewOwner(db,`insert into public.departments(id,name,active) values
   ($1,'Área de prueba',true),($2,'EMERGENCIA Y ALUMBRADO PÚBLICO',true),($3,'MANTENIMIENTO BT',true),
   ($4,'MANTENIMIENTO MT',true),($5,'OBRAS BT',true),($6,'OBRAS MT',true),($7,'OPERACIONES CAÑETE',true)
   on conflict(id) do nothing`,[department,reviewId(102),reviewId(103),reviewId(104),reviewId(105),reviewId(106),reviewId(107)]);
  await db.exec(await read('20261114163903_team_assignments_production.sql'));
  await db.exec(await read('20261115211925_simplified_atomic_user_approval.sql'));

  // Create the request before sections existed, reproducing a legacy submitted row.
  await reviewUser(db,worker,'select public.save_my_registration($1::jsonb,true,null)',[JSON.stringify({
   given_names:'KEVIN RAFAEL',paternal_surname:'RODRIGUEZ',maternal_surname:'PALOMINO',dni:'75572237',
   requested_department_id:department,job_title:'Supervisor',claimed_code:null,requested_role:'supervisor',
   comments:'Solicitud original anterior a la selección obligatoria de sección'
  })]);
  await reviewOwner(db,'select 1');
  await db.exec(await read('20261204235900_organizational_sections_registration.sql'));
  const section=(await reviewOwner(db,'insert into public.organizational_sections(department_id,name) values($1,$2) returning id',[department,'REDES'])).rows[0].id;
  await db.exec(await read('20261207170000_harden_legacy_section_assignment.sql'));
  await db.exec(await read('20261207180000_allow_registration_section_audit_action.sql'));

  const profile=(await reviewOwner(db,'select revision from public.profiles where id=$1',[worker])).rows[0];
  const declaration=(await reviewOwner(db,'select revision,requested_section_id from public.user_registration_requests where auth_user_id=$1',[worker])).rows[0];
  assert.equal(declaration.requested_section_id,null);
  const personnel={
   personnel_code:'000777',given_names:'KEVIN RAFAEL',paternal_surname:'RODRIGUEZ',maternal_surname:'PALOMINO',
   job_title:'Supervisor',authorized_role:'supervisor',department_id:department,section_id:section,
   authorized_email:'fixture4@example.invalid',employment_status:'active'
  };
  const result=(await reviewUser(db,admin,
   'select public.admin_approve_registration_atomic($1,$2,$3,null,null,$4::jsonb,$5,$6,true) as result',
   [worker,profile.revision,declaration.revision,JSON.stringify(personnel),'75572237',
    'Sección REDES confirmada con jefatura y padrón oficial'])).rows[0].result;
  assert.equal(result.status,'approved');
  assert.equal(result.personnel_code,'000777');
  const request=(await reviewOwner(db,'select requested_department_id,requested_section_id,verified_by from public.user_registration_requests where auth_user_id=$1',[worker])).rows[0];
  assert.equal(request.requested_department_id,department);
  assert.equal(request.requested_section_id,section);
  assert.equal(request.verified_by,admin);
  const person=(await reviewOwner(db,"select section_id,auth_user_id,link_status from public.personnel_directory where personnel_code='000777'")).rows[0];
  assert.equal(person.section_id,section);assert.equal(person.auth_user_id,worker);assert.equal(person.link_status,'linked');
  const profileAfter=(await reviewOwner(db,'select active,approval_status,section_id from public.profiles where id=$1',[worker])).rows[0];
  assert.equal(profileAfter.active,true);assert.equal(profileAfter.approval_status,'approved');assert.equal(profileAfter.section_id,section);
  const audit=(await reviewOwner(db,"select count(*)::int n from public.user_registration_audit where auth_user_id=$1 and action='assign_section'",[worker])).rows[0].n;
  assert.equal(audit,1);
 }finally{await db.close()}
});

test('admin can approve a complete registration draft without a worker submit action',async()=>{
 const db=await createReviewFixture();
 try{
  await reviewOwner(db,"alter table auth.identities add column identity_data jsonb not null default '{}'::jsonb");
  await reviewOwner(db,"update auth.identities i set identity_data=jsonb_build_object('email',u.email,'email_verified',true) from auth.users u where i.user_id=u.id");
  for(const name of ['20261112214849_user_administration.sql','20261113162103_personnel_directory.sql','20261115194124_user_registration_requests.sql'])await db.exec(await read(name));
  await reviewOwner(db,"insert into public.departments(id,name,active) values ($1,'Área de prueba',true),($2,'EMERGENCIA Y ALUMBRADO PÚBLICO',true),($3,'MANTENIMIENTO BT',true),($4,'MANTENIMIENTO MT',true),($5,'OBRAS BT',true),($6,'OBRAS MT',true),($7,'OPERACIONES CAÑETE',true) on conflict(id) do nothing",[department,reviewId(102),reviewId(103),reviewId(104),reviewId(105),reviewId(106),reviewId(107)]);
  await db.exec(await read('20261114163903_team_assignments_production.sql'));
  await db.exec(await read('20261115211925_simplified_atomic_user_approval.sql'));
  await db.exec(await read('20261204235900_organizational_sections_registration.sql'));
  const section=(await reviewOwner(db,'insert into public.organizational_sections(department_id,name) values($1,$2) returning id',[department,'REDES'])).rows[0].id;
  await db.exec(await read('20261207170000_harden_legacy_section_assignment.sql'));
  await db.exec(await read('20261207180000_allow_registration_section_audit_action.sql'));
  await db.exec(await read('20261211195213_allow_admin_review_complete_registration_drafts.sql'));

  const incomplete={
   given_names:'JULIO CESAR MARTIN',paternal_surname:'TAPIA',maternal_surname:'RAMIREZ',dni:'',
   requested_department_id:department,requested_section_id:'',job_title:'Supervisor',claimed_code:null,
   requested_role:'supervisor',comments:null
  };
  await reviewUser(db,worker,'select public.save_my_registration($1::jsonb,false,null)',[JSON.stringify(incomplete)]);
  let declaration=(await reviewOwner(db,'select revision,status from public.user_registration_requests where auth_user_id=$1',[worker])).rows[0];
  const profile=(await reviewOwner(db,'select revision from public.profiles where id=$1',[worker])).rows[0];
  const personnel={
   personnel_code:'SUP-DRAFT',given_names:'JULIO CESAR MARTIN',paternal_surname:'TAPIA',maternal_surname:'RAMIREZ',
   job_title:'Supervisor',authorized_role:'supervisor',department_id:department,section_id:section,
   authorized_email:'fixture4@example.invalid',employment_status:'active'
  };
  await assert.rejects(reviewUser(db,admin,
   'select public.admin_approve_registration_atomic($1,$2,$3,null,null,$4::jsonb,$5,$6,true)',
   [worker,profile.revision,declaration.revision,JSON.stringify(personnel),'72914422','Identidad y ficha confirmadas con RR. HH.']),
   {code:'22023'});
  assert.equal((await reviewOwner(db,'select active,approval_status from public.profiles where id=$1',[worker])).rows[0].active,false);

  const complete={...incomplete,dni:'72914422',requested_section_id:section};
  await reviewUser(db,worker,'select public.save_my_registration($1::jsonb,false,$2::bigint)',[JSON.stringify(complete),declaration.revision]);
  declaration=(await reviewOwner(db,'select revision,status,submitted_at from public.user_registration_requests where auth_user_id=$1',[worker])).rows[0];
  assert.equal(declaration.status,'draft');
  assert.equal(declaration.submitted_at,null);
  await assert.rejects(reviewUser(db,admin,
   'select public.admin_approve_registration_atomic($1,$2,$3,null,null,$4::jsonb,$5,$6,true)',
   [worker,profile.revision,declaration.revision,JSON.stringify(personnel),'72914422','']),
   {code:'22023'});
  assert.equal((await reviewOwner(db,'select status from public.user_registration_requests where auth_user_id=$1',[worker])).rows[0].status,'draft');

  const result=(await reviewUser(db,admin,
   'select public.admin_approve_registration_atomic($1,$2,$3,null,null,$4::jsonb,$5,$6,true) as result',
   [worker,profile.revision,declaration.revision,JSON.stringify(personnel),'72914422','Identidad y ficha confirmadas con RR. HH.'])).rows[0].result;
  assert.equal(result.status,'approved');
  assert.equal(result.personnel_code,'SUP-DRAFT');
  const verified=(await reviewOwner(db,'select status,submitted_at,verified_by from public.user_registration_requests where auth_user_id=$1',[worker])).rows[0];
  assert.equal(verified.status,'submitted');
  assert.ok(verified.submitted_at);
  assert.equal(verified.verified_by,admin);
  const approved=(await reviewOwner(db,'select active,approval_status,dni,department_id,section_id from public.profiles where id=$1',[worker])).rows[0];
  assert.equal(approved.active,true);assert.equal(approved.approval_status,'approved');assert.equal(approved.dni,'72914422');
  assert.equal(approved.department_id,department);assert.equal(approved.section_id,section);
  const linked=(await reviewOwner(db,"select auth_user_id,link_status,personnel_code from public.personnel_directory where personnel_code='SUP-DRAFT'")).rows[0];
  assert.equal(linked.auth_user_id,worker);assert.equal(linked.link_status,'linked');
  const verifyAudit=(await reviewOwner(db,"select count(*)::int n from public.user_registration_audit where auth_user_id=$1 and action='verify'",[worker])).rows[0].n;
  assert.equal(verifyAudit,1);
 }finally{await db.close()}
});
