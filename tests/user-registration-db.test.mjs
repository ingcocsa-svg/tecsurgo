import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createReviewFixture,reviewId,reviewOwner,reviewUser} from './fixtures/migration-review-db.mjs';

const admin=reviewId(1),worker=reviewId(4),other=reviewId(3),department=reviewId(101);
const sql=async name=>fs.readFile(new URL(`../supabase/migrations/${name}`,import.meta.url),'utf8');
const registration={given_names:'maría josé',paternal_surname:'muñoz',maternal_surname:'quispe',dni:'12345678',requested_department_id:department,job_title:'Supervisora de campo',claimed_code:'SUP-REG',requested_role:'supervisor',comments:'Experiencia en obra'};
const save=(db,user,data,submit,revision)=>reviewUser(db,user,'select public.save_my_registration($1::jsonb,$2,$3::bigint)',[JSON.stringify(data),submit,revision]);

test('registro Google declarado: borrador, observación, subsanación, verificación y aprobación sin alterar históricos',async()=>{
 const db=await createReviewFixture();try{
  await reviewOwner(db,"alter table auth.identities add column identity_data jsonb not null default '{}'::jsonb");
  await reviewOwner(db,"update auth.identities i set identity_data=jsonb_build_object('email',u.email,'email_verified',true) from auth.users u where u.id=i.user_id");
  for(const name of ['20261112214849_user_administration.sql','20261113162103_personnel_directory.sql'])await db.exec(await sql(name));
  const profiles=(await reviewOwner(db,"select id,role,active,approval_status from public.profiles where role='admin' order by id")).rows;
  const records=(await reviewOwner(db,'select id,owner_id,task_detail from public.work_records order by id')).rows;
  await db.exec(await sql('20261115194124_user_registration_requests.sql'));
  const areas=(await reviewUser(db,worker,'select * from public.registration_active_departments()')).rows;assert.ok(areas.some(x=>x.id===department));
  await assert.rejects(reviewUser(db,other,'select * from public.registration_active_departments()'),{code:'42501'});
  await assert.rejects(save(db,worker,{...registration,dni:'123'},true,null),{code:'22023'});
  await assert.rejects(save(db,worker,{...registration,comments:'x'.repeat(501)},true,null),{code:'22023'});
  await save(db,worker,{given_names:'maría',paternal_surname:'',dni:'',comments:'Falta expediente'},false,null);
  let row=(await reviewOwner(db,'select * from public.user_registration_requests where auth_user_id=$1',[worker])).rows[0];
  assert.equal(row.given_names,'MARÍA');assert.equal(row.status,'draft');assert.equal(row.revision,0);
  await assert.rejects(save(db,worker,{...registration},true,null),{code:'40001'});
  await save(db,worker,registration,true,row.revision);
  row=(await reviewOwner(db,'select * from public.user_registration_requests where auth_user_id=$1',[worker])).rows[0];
  assert.equal(row.given_names,'MARÍA JOSÉ');assert.equal(row.paternal_surname,'MUÑOZ');assert.equal(row.maternal_surname,'QUISPE');assert.equal(row.status,'submitted');
  assert.equal((await reviewUser(db,other,'select * from public.user_registration_requests')).rows.length,0);
  await assert.rejects(reviewUser(db,worker,"update public.user_registration_requests set status='submitted'"),{code:'42501'});
  await assert.rejects(reviewUser(db,other,'select public.admin_review_registration($1,$2,$3,$4)',[worker,'verify','Expediente corroborado',row.revision]),{code:'42501'});
  await reviewUser(db,admin,'select public.admin_review_registration($1,$2,$3,$4)',[worker,'observe','Corrija el cargo declarado',row.revision]);
  row=(await reviewOwner(db,'select * from public.user_registration_requests where auth_user_id=$1',[worker])).rows[0];
  assert.equal(row.status,'observed');assert.equal(row.observation,'Corrija el cargo declarado');
  assert.equal((await reviewUser(db,worker,'select observation from public.user_registration_requests')).rows[0].observation,row.observation);
  await save(db,worker,{...registration,job_title:'Supervisor de obra'},true,row.revision);
  row=(await reviewOwner(db,'select * from public.user_registration_requests where auth_user_id=$1',[worker])).rows[0];
  assert.equal(row.status,'submitted');assert.equal(row.verified_by,null);
  const rev=(await reviewOwner(db,'select revision from public.profiles where id=$1',[worker])).rows[0].revision;
  const prepared=(await reviewUser(db,admin,'select public.admin_prepare_personnel_review($1,$2) as result',[worker,rev])).rows[0].result;
  const official={personnel_code:'SUP-REG',given_names:'MARÍA JOSÉ',paternal_surname:'MUÑOZ',maternal_surname:'QUISPE',job_title:'Supervisor de obra',authorized_role:'supervisor',department_id:department,authorized_email:'fixture4@example.invalid',employment_status:'active'};
  await reviewUser(db,admin,'select public.admin_create_personnel_for_review($1::jsonb)',[JSON.stringify(official)]);
  const person=(await reviewOwner(db,"select id from public.personnel_directory where personnel_code='SUP-REG'")).rows[0].id;
  await assert.rejects(reviewUser(db,admin,'select public.admin_review_personnel_request($1,$2,$3,$4,$5)',[prepared.id,person,'approve','Identidad verificada',false]),{code:'42501'});
  assert.equal((await reviewOwner(db,'select active from public.profiles where id=$1',[worker])).rows[0].active,false);
  await reviewUser(db,admin,'select public.admin_review_registration($1,$2,$3,$4)',[worker,'verify','Expediente y documento cotejados',row.revision]);
  row=(await reviewOwner(db,'select * from public.user_registration_requests where auth_user_id=$1',[worker])).rows[0];assert.equal(row.verified_by,admin);
  await reviewUser(db,admin,'select public.admin_review_personnel_request($1,$2,$3,$4,$5)',[prepared.id,person,'approve','Identidad verificada',false]);
  const active=(await reviewOwner(db,'select active,approval_status,role,department_id,approved_by,approved_at from public.profiles where id=$1',[worker])).rows[0];
  assert.equal(active.active,true);assert.equal(active.approval_status,'approved');assert.equal(active.role,'supervisor');assert.equal(active.department_id,department);assert.equal(active.approved_by,admin);assert.ok(active.approved_at);
  assert.equal((await reviewOwner(db,"select count(*)::int n from public.user_registration_audit where auth_user_id=$1",[worker])).rows[0].n,5);
  assert.deepEqual((await reviewOwner(db,"select id,role,active,approval_status from public.profiles where role='admin' order by id")).rows,profiles);
  assert.deepEqual((await reviewOwner(db,'select id,owner_id,task_detail from public.work_records order by id')).rows,records);
 }finally{await db.close()}
});
