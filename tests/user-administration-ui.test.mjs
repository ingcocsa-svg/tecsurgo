import {test,before} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {JSDOM,VirtualConsole} from 'jsdom';

const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const department={id:id(101),name:'Área sintética',active:true};
const departmentTwo={id:id(102),name:'Área sintética B',active:true};
const section={id:id(301),name:'Sección sintética'};
const sectionTwo={id:id(302),name:'Sección sintética B'};
const sectionThree={id:id(303),name:'Sección sintética C'};
const createProfile=(n,role='supervisor',status='approved')=>({id:id(n),full_name:`Usuario sintético ${n}`,email:`usuario${n}@example.invalid`,dni:null,department_id:department.id,section_id:section.id,role,active:status==='approved',approval_status:status,created_at:'2026-11-12T12:00:00Z',approved_at:status==='approved'?'2026-11-12T13:00:00Z':null,approved_by:status==='approved'?id(1):null,revision:0});
const activityRecord=(recordId,ownerId,departmentId,detail)=>({id:recordId,owner_id:ownerId,department_id:departmentId,kind:'salida',work_date:'2026-11-15',status:'enviado',shift:null,unit_name:null,service_name:null,sst:null,contractor:null,foreman:null,task_detail:detail,parameter:null,start_time:'08:00',end_time:'09:00',duration_minutes:60,comments:null,crew:null,updated_at:'2026-11-15T09:00:00Z',created_at:'2026-11-15T09:00:00Z'});
let code,developmentCode;
before(async()=>{
 const bundle=dev=>build({entryPoints:['src/main.tsx'],write:false,bundle:true,format:'iife',platform:'browser',target:'es2022',loader:{'.css':'empty'},define:{'import.meta.env.DEV':String(dev),'process.env.NODE_ENV':'"production"','__APP_BUILD_VERSION__':'"abcdef123456"'},plugins:[{name:'test-supabase',setup(b){b.onLoad({filter:/[\\/]src[\\/]supabase\.ts$/},()=>({loader:'js',contents:'export const configured=true;export const supabase=window.__supabase;'}))}}]});
 const [production,development]=await Promise.all([bundle(false),bundle(true)]);code=production.outputFiles[0].text;developmentCode=development.outputFiles[0].text;
});
const pause=()=>new Promise(resolve=>setTimeout(resolve,10));
async function until(check,message='estado esperado'){for(let i=0;i<250;i++){if(check())return;await pause()}throw new Error('No llegó: '+message)}
async function setup(role='admin',status='approved',development=false,authenticated=true,options={}){
  const errors=[],calls=[],rpcCalls=[],recordDeletionRpcCalls=[],personnelRpcCalls=[],departmentWrites=[],filters=[],oauthCalls=[],registrationSectionCalls=[];let workRecords=options.records||[];let departments=options.emptyDepartments?[]:structuredClone(options.departments||[{...department}]),sections=structuredClone(options.sections||[section]),departmentError=null;let current=createProfile(1,role,status);let profileFailure=Boolean(options.profileFailure),identityError=null,getSessionCalls=0,authCallback,personnelStatus='none';let personnelRequests=structuredClone(options.personnelRequests||[]),personnelRoster=structuredClone(options.personnelRoster||[]);
 let registrationRequests=structuredClone(options.registrationRequests||(options.personnelFeature&&role==='admin'?[{auth_user_id:id(2),given_names:'MARÍA',paternal_surname:'QUISPE',maternal_surname:null,dni:null,requested_department_id:department.id,requested_section_id:section.id,job_title:'Supervisora',claimed_code:'SUP-TEST',requested_role:'supervisor',comments:'Expediente sintético',status:'submitted',observation:null,verified_by:null,verified_at:null,revision:0,submitted_at:'2026-11-15T12:00:00Z'}]:[]));
 if(options.legacy){delete current.approval_status;delete current.revision;delete current.approved_at;delete current.approved_by;}
 let people=[current,{...createProfile(2,'supervisor','pending'),...(options.pendingProfile||{})},createProfile(3,'supervisor'),createProfile(4,'jefe','disabled'),createProfile(5,'supervisor','rejected'),...(options.extraProfiles||[])];let events=[];let writeError=null;let listError=null;let rejectNextWrites=false;
 const vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));vc.on('error',(...e)=>errors.push(e.join(' ')));
 const dom=new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>',{url:'http://127.0.0.1:4173/',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole:vc});
 const w=dom.window;let clock=Date.now();w.Date.now=()=>clock;w.TextEncoder=TextEncoder;w.TextDecoder=TextDecoder;w.Blob=Blob;w.confirm=()=>true;
 w.fetch=()=>{throw new Error('Network forbidden in UI tests')};
 w.__supabase={
  auth:{
   getSession:async()=>{getSessionCalls++;return {data:{session:authenticated?{user:{id:current.id}}:null}}},
   getUser:async()=>identityError?{data:{user:null},error:identityError}:{data:{user:{id:current.id}},error:null},
   onAuthStateChange:callback=>{
    authCallback=callback;
    const timer=w.setTimeout(()=>callback('INITIAL_SESSION',authenticated?{user:{id:current.id}}:null),options.initialDelayMs||0);
    return {data:{subscription:{unsubscribe(){w.clearTimeout(timer)}}}};
   },
   signInWithOAuth:async args=>{oauthCalls.push(structuredClone(args));return {error:null}},
   signOut:async()=>({error:null})
  },
  from(table){
   calls.push(table);let own=false,target=null,start=0,end=49,mutation=null,match=[],maximum=Infinity,cursor=null,orders=[],countRequested=false;
   const q={select(_columns,opts){countRequested=opts?.count==='exact';return q},eq(column,value){filters.push({table,column,value});match.push([column,value]);if(table==='profiles'&&column==='id')own=true;if(table==='user_approval_audit'&&column==='target_id')target=value;return q},order(column,opts){orders.push([column,opts?.ascending!==false]);return q},limit(n){maximum=n;return q},abortSignal(){return q},or(expression){const match=expression.match(/^created_at\.lt\.(.*),and\(created_at\.eq\.(.*),id\.lt\.(.*)\)$/);assert.ok(match,'Unexpected cursor: '+expression);assert.equal(match[1],match[2]);cursor={created_at:match[1],id:match[3]};return q},range(a,b){start=a;end=b;return q},maybeSingle:async()=>profileFailure?{data:null,error:{message:'Perfil temporalmente no disponible'}}:{data:table==='user_registration_requests'?structuredClone(registrationRequests.find(r=>r.auth_user_id===current.id)||null):{...current},error:null},then(resolve,reject){
     const rows=table==='profiles'?(own?[current]:people):table==='departments'?departments:table==='organizational_sections'?sections:table==='work_records'?workRecords:table==='catalog_items'?(options.catalog||[]):table==='user_approval_audit'?events.filter(e=>e.target_id===target).slice(start,end+1):table==='personnel_directory'?personnelRoster:table==='personnel_link_requests'?personnelRequests:table==='user_registration_requests'?registrationRequests:[];
    let selected=rows;
     if(table==='work_records'){
      selected=rows.filter(row=>match.every(([k,v])=>row[k]===v));
      if(cursor)selected=selected.filter(row=>row.created_at<cursor.created_at||(row.created_at===cursor.created_at&&row.id<cursor.id));
      selected=[...selected].sort((a,b)=>{for(const [k,asc] of orders){const cmp=String(a[k]??'').localeCompare(String(b[k]??''));if(cmp)return asc?cmp:-cmp}return 0});
     }
     return Promise.resolve({data:structuredClone(table==='work_records'?selected.slice(0,maximum):selected),error:null,count:countRequested?selected.length:null}).then(resolve,reject);
   },insert(value){assert.equal(table,'departments');mutation={action:'insert',value};return q},update(value){assert.equal(table,'departments','Direct profile update must not be used');mutation={action:'update',value};return q},async single(){assert.equal(table,'departments');departmentWrites.push(structuredClone(mutation));if(departmentError)return {data:null,error:departmentError};assert.equal(current.role,'admin');let saved;if(mutation.action==='insert'){saved={id:id(200+departments.length),...mutation.value};departments.push(saved)}else{const index=departments.findIndex(d=>match.every(([k,v])=>d[k]===v));assert.ok(index>=0);saved={...departments[index],...mutation.value};departments[index]=saved}return {data:structuredClone(saved),error:null}}};return q;
  },
  rpc(name,args){
   if(name==='read_goals360'){
    calls.push(name);
    return {abortSignal:async()=>options.goalError?{error:{message:'Error de consulta'}}:{data:{
      people:people.filter(p=>p.role==='supervisor'&&p.active).map(p=>({id:p.id,dep:p.department_id,sec:p.section_id})),
      entries:[],days:[[],[],[]]
    }}};
   }
   if(name==='delete_own_draft'){recordDeletionRpcCalls.push(args);return Promise.resolve({data:1,error:null})}
   if(name==='admin_delete_work_record'){
    recordDeletionRpcCalls.push(structuredClone(args));
    if(current.role!=='admin'||!current.active||current.approval_status!=='approved')return Promise.resolve({data:null,error:{code:'42501',message:'Solo un administrador activo y aprobado puede eliminar registros'}});
    const target=workRecords.find(row=>row.id===args.p_record_id);
    if(!target)return Promise.resolve({data:null,error:{code:'P0002',message:'El registro ya no existe o no está disponible'}});
    let deleted;
    if(target.kind==='tareo')deleted=workRecords.filter(row=>row.kind==='tareo'&&row.owner_id===target.owner_id&&(row.jornada_date||row.work_date)===(target.jornada_date||target.work_date));
    else if(target.kind==='salida')deleted=workRecords.filter(row=>row.kind==='salida'&&row.owner_id===target.owner_id&&row.department_id===target.department_id&&row.work_date===target.work_date);
    else deleted=workRecords.filter(row=>row.id===target.id);
    const deletedIds=new Set(deleted.map(row=>row.id));for(let i=workRecords.length-1;i>=0;i--)if(deletedIds.has(workRecords[i].id))workRecords.splice(i,1);
    return Promise.resolve({data:deleted.length,error:null});
   }
   if(options.personnelFeature){
    if(name==='personnel_feature_status')return Promise.resolve({data:true,error:null});
    if(name==='registration_active_departments')return Promise.resolve({data:structuredClone(departments.filter(d=>d.active!==false)),error:null});
    if(name==='registration_active_sections'){registrationSectionCalls.push(structuredClone(args));return Promise.resolve({data:args.p_department_id===department.id?[structuredClone(section)]:[],error:null})}
    if(name==='save_my_registration'){personnelRpcCalls.push({name,args});const index=registrationRequests.findIndex(r=>r.auth_user_id===current.id);const previous=index>=0?registrationRequests[index]:null;if((previous?.revision??null)!==args.p_expected_revision)return Promise.resolve({data:null,error:{code:'40001',message:'Solicitud obsoleta'}});const d=args.p_data;const saved={...previous,...d,auth_user_id:current.id,given_names:d.given_names.toUpperCase(),paternal_surname:d.paternal_surname.toUpperCase(),maternal_surname:d.maternal_surname.toUpperCase(),status:args.p_submit?'submitted':'draft',verified_by:null,revision:(previous?.revision??-1)+1,submitted_at:args.p_submit?'2026-11-15T12:00:00Z':previous?.submitted_at||null};if(index<0)registrationRequests.push(saved);else registrationRequests[index]=saved;return Promise.resolve({data:structuredClone(saved),error:null})}
    if(name==='admin_review_registration'){personnelRpcCalls.push({name,args});const row=registrationRequests.find(r=>r.auth_user_id===args.p_user);if(!row||row.revision!==args.p_expected_revision)return Promise.resolve({data:null,error:{code:'40001',message:'Solicitud obsoleta'}});row.status=args.p_action==='observe'?'observed':'submitted';row.observation=args.p_action==='observe'?args.p_reason:row.observation;row.verified_by=args.p_action==='verify'?current.id:null;row.verified_at=args.p_action==='verify'?'2026-11-15T14:30:00Z':null;row.revision++;return Promise.resolve({data:structuredClone(row),error:null})}
    if(name==='personnel_my_request_status')return Promise.resolve({data:personnelStatus,error:null});
    if(name==='personnel_match_preview')return Promise.resolve({data:{matched:true,official_name:'María Quispe Rojas'},error:null});
    if(name==='personnel_request_link'){personnelRpcCalls.push({name,args});personnelStatus='pending';return Promise.resolve({data:{status:'pending'},error:null})}
    if(name==='admin_approve_registration_atomic'){
     personnelRpcCalls.push({name,args});
     // This simulated RPC is intentionally all-or-nothing: check first, then mutate.
     if(options.invalidGoogle)return Promise.resolve({data:null,error:{code:'42501',message:'Identidad Google no verificada'}});
     if(options.atomicError)return Promise.resolve({data:null,error:{code:'40001',message:'La solicitud fue modificada por otro administrador'}});
     const target=people.find(p=>p.id===args.p_user);
     const registration=registrationRequests.find(r=>r.auth_user_id===args.p_user);
     const previousPerson=personnelRoster.find(p=>p.id===args.p_personnel_id);
     const reserved=personnelRequests.find(r=>r.auth_user_id===args.p_user&&r.status==='pending');
     const completeDraft=Boolean(registration&&registration.status==='draft'&&registration.given_names?.trim()&&registration.paternal_surname?.trim()&&/^\d{8}$/.test(registration.dni||'')&&registration.job_title?.trim()&&registration.requested_department_id&&registration.requested_section_id&&['supervisor','jefe'].includes(registration.requested_role));
     if(!target||target.approval_status!=='pending'||target.revision!==args.p_expected_profile_revision||
        !registration||!(registration.status==='submitted'||completeDraft)||registration.revision!==args.p_expected_registration_revision||
        !args.p_identity_confirmed||args.p_dni&&!/^\d{8}$/.test(args.p_dni)||
        args.p_personnel_id&&( !previousPerson||previousPerson.revision!==args.p_expected_personnel_revision||previousPerson.link_status==='linked')||
        reserved?.candidate_personnel_id&&reserved.candidate_personnel_id!==args.p_personnel_id
       )return Promise.resolve({data:null,error:{code:'40001',message:'Datos obsoletos o ficha incompatible'}});
     const official=args.p_personnel_data;
     if(!official.personnel_code||!official.given_names||!official.paternal_surname||
       !['supervisor','jefe'].includes(official.authorized_role))return Promise.resolve({data:null,error:{code:'22023',message:'Ficha incompleta'}});
     if(!previousPerson&&personnelRoster.some(p=>p.personnel_code===official.personnel_code||p.authorized_email===official.authorized_email))
       return Promise.resolve({data:null,error:{code:'23505',message:'Ya existe una ficha oficial'}});
     const savedPerson=previousPerson?{...previousPerson,...official,revision:previousPerson.revision+1,link_status:'linked',auth_user_id:target.id}:
       {id:id(400+personnelRoster.length),...official,revision:0,link_status:'linked',auth_user_id:target.id};
     if(previousPerson){personnelRoster=personnelRoster.map(p=>p.id===previousPerson.id?savedPerson:p)}else personnelRoster.push(savedPerson);
     const previous={...target};
     Object.assign(target,{full_name:[official.given_names,official.paternal_surname,official.maternal_surname].filter(Boolean).join(' '),
       dni:args.p_dni,role:official.authorized_role,department_id:official.department_id,active:true,
       approval_status:'approved',approved_at:'2026-11-15T15:00:00Z',approved_by:current.id,revision:target.revision+1});
     registration.verified_by=current.id;registration.status='submitted';registration.submitted_at=registration.submitted_at||'2026-11-15T15:00:00Z';registration.revision++;
     if(reserved){reserved.status='approved';reserved.candidate_personnel_id=savedPerson.id}
     events.unshift({id:events.length+1,target_id:target.id,actor_id:current.id,actor_name:current.full_name,actor_email:current.email,
       target_name:target.full_name,target_email:target.email,action:'approve',changed_at:'2026-11-15T15:00:00Z',reason:args.p_reason,
       previous_data:previous,new_data:{...target}});
     return Promise.resolve({data:{status:'approved',personnel_id:savedPerson.id,personnel_code:savedPerson.personnel_code,
       created_personnel:!previousPerson,approved_user_id:target.id},error:null});
    }
    if(name==='admin_save_user_personnel_atomic'){
     personnelRpcCalls.push({name,args});
     const target=people.find(p=>p.id===args.p_auth_user_id);
     if(target&&options.stalePersonnelSave&&!options.stalePersonnelSaveUsed){options.stalePersonnelSaveUsed=true;target.revision++;return Promise.resolve({data:{status:'conflict',message:'El usuario cambió durante la revisión; actualiza la lista'},error:null})}
     if(!target||target.revision!==args.p_expected_profile_revision)return Promise.resolve({data:{status:'conflict',message:'El usuario cambió durante la revisión; actualiza la lista'},error:null});
     const selected=args.p_personnel_id?personnelRoster.find(p=>p.id===args.p_personnel_id):personnelRoster.find(p=>p.auth_user_id===target.id);
     if(selected&&selected.auth_user_id&&selected.auth_user_id!==target.id)return Promise.resolve({data:null,error:{code:'23505',message:'La ficha ya está vinculada'}});
     if(selected&&args.p_expected_personnel_revision!==selected.revision)return Promise.resolve({data:null,error:{code:'40001',message:'La ficha cambió durante la revisión'}});
     if(!selected&&personnelRoster.some(p=>p.personnel_code===args.p_personnel_data.personnel_code))return Promise.resolve({data:null,error:{code:'23505',message:'El código ya existe'}});
     if(args.p_action==='approve'&&!args.p_identity_verified)return Promise.resolve({data:null,error:{code:'22023',message:'Confirma la identidad'}});
     const {account_role:accountRole,...official}=args.p_personnel_data;
     if(!official.personnel_code||!official.given_names||!official.paternal_surname||!official.job_title)return Promise.resolve({data:null,error:{code:'22023',message:'Ficha incompleta'}});
     const previous={...target};
     const person=selected?{...selected,...official,link_status:'linked',auth_user_id:target.id,revision:(selected.revision||0)+1}:
      {id:id(400+personnelRoster.length),...official,link_status:'linked',auth_user_id:target.id,revision:0};
     if(selected)personnelRoster=personnelRoster.map(p=>p.id===selected.id?person:p);else personnelRoster.push(person);
     const inactive=official.employment_status==='inactive';
     Object.assign(target,{full_name:[official.given_names,official.paternal_surname,official.maternal_surname].filter(Boolean).join(' '),
      dni:args.p_dni,role:accountRole||official.authorized_role,department_id:official.department_id,section_id:official.section_id||null,
      active:!inactive,approval_status:inactive?'disabled':'approved',approved_at:args.p_action==='approve'?'2026-11-15T15:00:00Z':target.approved_at,
      approved_by:args.p_action==='approve'?current.id:target.approved_by,revision:target.revision+1});
     events.unshift({id:events.length+1,target_id:target.id,actor_id:current.id,actor_name:current.full_name,actor_email:current.email,
      target_name:target.full_name,target_email:target.email,action:args.p_action==='approve'?'approve':'update',changed_at:'2026-11-15T15:00:00Z',
      reason:args.p_reason,previous_data:previous,new_data:{...target}});
     return Promise.resolve({data:{profile:structuredClone(target),personnel:structuredClone(person),recovered:args.p_action==='approve',created_personnel:!selected},error:null});
    }
    if(name==='admin_prepare_personnel_review'){personnelRpcCalls.push({name,args});if(options.invalidGoogle)return Promise.resolve({data:null,error:{code:'42501',message:'Identidad Google no verificada'}});const target=people.find(p=>p.id===args.p_target_id);if(!target||target.revision!==args.p_expected_revision)return Promise.resolve({data:null,error:{message:'Revisión obsoleta'}});let req=personnelRequests.find(r=>r.auth_user_id===target.id&&r.status==='pending');if(!req){req={id:id(300+personnelRequests.length),auth_user_id:target.id,candidate_personnel_id:null,google_email:target.email,match_method:'manual',status:'pending'};personnelRequests.push(req)}return Promise.resolve({data:{id:req.id,google_email:req.google_email,status:'pending'},error:null})}
    if(name==='admin_update_pending_dni'){personnelRpcCalls.push({name,args});if(options.invalidGoogle)return Promise.resolve({data:null,error:{code:'42501',message:'Identidad Google no verificada'}});const target=people.find(p=>p.id===args.p_target_id);if(!target||target.revision!==args.p_expected_revision)return Promise.resolve({data:null,error:{message:'Revisión obsoleta'}});const previous={...target};target.dni=args.p_dni;target.revision++;events.unshift({id:events.length+1,target_id:target.id,actor_id:current.id,actor_name:current.full_name,actor_email:current.email,target_name:target.full_name,target_email:target.email,action:'update',changed_at:'2026-11-15T14:00:00Z',reason:args.p_reason,previous_data:previous,new_data:{...target}});return Promise.resolve({data:structuredClone(target),error:null})}
    if(name==='admin_create_personnel_for_review'){personnelRpcCalls.push({name,args});const row=args.p_data;if(personnelRoster.some(p=>p.personnel_code===row.personnel_code))return Promise.resolve({data:null,error:{code:'23505',message:'Código ya registrado'}});const person={id:id(400+personnelRoster.length),...row,link_status:'unlinked',auth_user_id:null,revision:0};personnelRoster.push(person);return Promise.resolve({data:structuredClone(person),error:null})}
    if(name==='admin_correct_personnel'){personnelRpcCalls.push({name,args});const index=personnelRoster.findIndex(p=>p.id===args.p_id);if(index<0)return Promise.resolve({data:null,error:{message:'Ficha no encontrada'}});personnelRoster[index]={...personnelRoster[index],...args.p_data,revision:personnelRoster[index].revision+1};return Promise.resolve({data:structuredClone(personnelRoster[index]),error:null})}
    if(name==='admin_release_personnel_candidate'){personnelRpcCalls.push({name,args});const req=personnelRequests.find(r=>r.id===args.p_request_id);if(!req?.candidate_personnel_id)return Promise.resolve({data:null,error:{message:'Reserva no encontrada'}});const person=personnelRoster.find(p=>p.id===req.candidate_personnel_id);if(person){person.link_status='unlinked';person.revision++}const released_personnel_id=req.candidate_personnel_id;req.candidate_personnel_id=null;return Promise.resolve({data:{status:'pending',released_personnel_id},error:null})}
    if(name==='admin_review_personnel_request'){personnelRpcCalls.push({name,args});const req=personnelRequests.find(r=>r.id===args.p_request_id);if(!req)return Promise.resolve({data:null,error:{message:'Solicitud no encontrada'}});if(args.p_action==='approve'&&!registrationRequests.find(r=>r.auth_user_id===req.auth_user_id&&r.status==='submitted'&&r.verified_by))return Promise.resolve({data:null,error:{code:'42501',message:'Solicitud sin corroborar'}});req.status=args.p_action==='approve'?'approved':'rejected';const person=personnelRoster.find(p=>p.id===args.p_personnel_id);if(args.p_action==='approve'&&person){person.link_status='linked';person.auth_user_id=req.auth_user_id}const target=people.find(p=>p.id===req.auth_user_id);if(target){target.approval_status=req.status;target.active=req.status==='approved';target.revision++;target.approved_at='2026-11-15T15:00:00Z';target.approved_by=current.id;if(person&&req.status==='approved'){target.role=person.authorized_role;target.department_id=person.department_id;target.full_name=[person.given_names,person.paternal_surname,person.maternal_surname].filter(Boolean).join(' ')}events.unshift({id:events.length+1,target_id:target.id,actor_id:current.id,actor_name:current.full_name,actor_email:current.email,target_name:target.full_name,target_email:target.email,action:args.p_action,changed_at:'2026-11-15T15:00:00Z',reason:args.p_reason,previous_data:{approval_status:'pending'},new_data:{approval_status:target.approval_status}})}return Promise.resolve({data:{status:req.status},error:null})}
   }
   if(name==='admin_list_users')return {range:async()=>({data:structuredClone(people),error:listError})};
   assert.equal(name,'admin_manage_user');rpcCalls.push(structuredClone(args));
   if(writeError)return Promise.resolve({data:null,error:writeError});
   if(rejectNextWrites)return Promise.resolve({data:null,error:{code:'42501',message:'Acceso revocado'}});
   const target=people.find(p=>p.id===args.p_target_id);assert.ok(target);assert.notEqual(target.id,current.id);
   const saved={...target,full_name:args.p_full_name,dni:args.p_dni,role:args.p_action==='approve'||args.p_action==='update'?args.p_role:target.role,department_id:args.p_department_id,active:args.p_action==='approve'||args.p_action==='update',approval_status:args.p_action==='reject'?'rejected':args.p_action==='disable'?'disabled':'approved',approved_at:'2026-11-12T15:00:00Z',approved_by:current.id,revision:target.revision+1};
   people=people.map(p=>p.id===saved.id?saved:p);events.unshift({id:events.length+1,target_id:saved.id,actor_id:current.id,actor_name:current.full_name,actor_email:current.email,target_name:saved.full_name,target_email:saved.email,action:args.p_action,changed_at:'2026-11-12T15:00:00Z',reason:args.p_reason,previous_data:target,new_data:saved});
   return Promise.resolve({data:saved,error:null});
  }
 };
 w.eval(development?developmentCode:code);await pause();const initialBody=w.document.body.textContent;await until(()=>w.document.body.textContent.includes(options.profileFailure?'No se pudo verificar el acceso':!authenticated?'Bienvenido a tu jornada':status==='approved'?'Resumen de trabajo':status==='pending'?'Solicitud pendiente de aprobación':'Acceso '+(status==='disabled'?'desactivado':'rechazado')));
 const body=()=>w.document.body.textContent;
 const findButton=label=>[...w.document.querySelectorAll('button')].find(b=>b.textContent.trim()===label||b.getAttribute('aria-label')===label||(b.classList.contains('nav-link')&&b.textContent.startsWith(label)));
 const click=async label=>{const target=label==='Guardar registro'?'Guardar borrador':label;const button=findButton(target);assert.ok(button,'No existe botón '+target);button.click();await pause()};
 const fill=async(label,value)=>{const aliases={'Inicio':'Inicio actividad 1','Fin':'Fin actividad 1','Detalle de la tarea *':'Detalle de la tarea'},candidates=[aliases[label],label].filter(Boolean);const input=[...w.document.querySelectorAll('input,select,textarea')].find(x=>candidates.includes(x.getAttribute('aria-label')))||[...w.document.querySelectorAll('label')].find(x=>candidates.includes(x.querySelector('span')?.textContent))?.querySelector('input,select,textarea');assert.ok(input,'No existe campo '+candidates.join(' / '));const proto=input.tagName==='SELECT'?w.HTMLSelectElement.prototype:input.tagName==='TEXTAREA'?w.HTMLTextAreaElement.prototype:w.HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(input,value);input.dispatchEvent(new w.Event(input.tagName==='SELECT'?'change':'input',{bubbles:true}));await pause()};
 const openAdmin=async()=>{await click('Administración de usuarios');await until(()=>body().includes('1 solicitudes pendientes'))};
 const review=async(email)=>{const row=[...w.document.querySelectorAll('.user-admin-table tbody tr')].find(x=>x.textContent.includes(email));assert.ok(row,email);row.querySelector('button').click();await until(()=>w.document.querySelector('[aria-labelledby="user-review-title"]'));};
 return {w,body,initialBody,click,fill,openAdmin,review,findButton,calls,rpcCalls,recordDeletionRpcCalls,getWorkRecords:()=>workRecords,personnelRpcCalls,oauthCalls,advanceTime:ms=>{clock+=ms},getUserProfile:userId=>people.find(p=>p.id===userId),getPersonnelRoster:()=>personnelRoster,getRegistrationRequests:()=>registrationRequests,registrationSectionCalls,departmentWrites,filters,errors,getSessionCalls:()=>getSessionCalls,emitAuth:(event,s)=>authCallback(event,s),setIdentityError:value=>{identityError=value},setProfileFailure:value=>{profileFailure=value},setDepartmentError:value=>{departmentError=value},close:()=>dom.window.close(),setError:value=>{writeError=value},setListError:value=>{listError=value},suspend:()=>{current={...current,active:false,approval_status:'disabled'};rejectNextWrites=true},setEvents:value=>{events=value}};
}

test('solo el administrador puede eliminar jornadas y cada borrado exige confirmación',async()=>{
 const records=[
  {...activityRecord('tareo-delete-1',id(3),department.id,'Tareo de prueba 1'),kind:'tareo',status:'aprobado',work_date:'2026-11-10',jornada_date:'2026-11-10'},
  {...activityRecord('tareo-delete-2',id(3),department.id,'Tareo de prueba 2'),kind:'tareo',status:'enviado',work_date:'2026-11-10',jornada_date:'2026-11-10'},
  {...activityRecord('salida-delete-1',id(3),department.id,'Salida de prueba 1'),kind:'salida',status:'enviado',work_date:'2026-11-11'},
  {...activityRecord('salida-delete-2',id(3),department.id,'Salida de prueba 2'),kind:'salida',status:'aprobado',work_date:'2026-11-11'},
  {...activityRecord('acom-delete-1',id(3),department.id,'Acompañamiento de prueba'),kind:'acompanamiento',status:'observado',work_date:'2026-11-12'}
 ];
 const ui=await setup('admin','approved',false,true,{records});
 try{
  await ui.fill('Periodo','todo');
  const modules=[['Tareo diario','Eliminar jornada','2 actividades'],['Salidas','Eliminar jornada','2 registros de origen'],['Acompañamiento','Eliminar registro','1 registro']];
  for(let index=0;index<modules.length;index++){
   const [module,deleteButton,expectedCount]=modules[index];
   await ui.click(module);
   const row=ui.w.document.querySelector('.rows-desktop tbody tr');assert.ok(row,'Debe aparecer la fila de '+module);row.click();
   await until(()=>ui.w.document.querySelector('[aria-label="Editar registro"]'));
   assert.ok(ui.findButton(deleteButton),'El administrador debe ver la opción de eliminación en '+module);
   const beforeCancel=ui.getWorkRecords().length;
   await ui.click(deleteButton);
   await until(()=>ui.w.document.querySelector('.delete-confirm-dialog'));
   const dialog=ui.w.document.querySelector('.delete-confirm-dialog');
   assert.ok(dialog.textContent.includes(expectedCount),dialog.textContent);
   assert.ok(dialog.textContent.includes('La auditoría conservará los datos anteriores'));
   await ui.click('Conservar registro');
   assert.equal(ui.recordDeletionRpcCalls.length,index,'Cancelar no debe llamar a la RPC');
   assert.equal(ui.getWorkRecords().length,beforeCancel,'Cancelar no debe borrar información');
   await ui.click(deleteButton);
   await ui.click('Sí, eliminar definitivamente');
   await until(()=>!ui.w.document.querySelector('[aria-label="Editar registro"]'));
   assert.equal(ui.recordDeletionRpcCalls.length,index+1);
   assert.ok(ui.body().includes('El historial de auditoría se conservó'));
  }
  assert.equal(ui.getWorkRecords().length,0);
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('no se muestra la eliminación administrativa a otros roles',async()=>{
 for(const role of ['supervisor','jefe','asistente_operativo']){
  const ownerId=role==='supervisor'?id(1):id(3);
  const rows=[{...activityRecord('protected-'+role,ownerId,department.id,'Registro protegido'),kind:'acompanamiento',status:'borrador'}];
  const ui=await setup(role,'approved',false,true,{records:rows});
  try{
   await ui.click('Acompañamiento');await ui.fill('Periodo','todo');
   const row=ui.w.document.querySelector('.rows-desktop tbody tr');assert.ok(row);row.click();
   await until(()=>ui.w.document.querySelector('[aria-label="Editar registro"]'));
   assert.equal(ui.findButton('Eliminar registro'),undefined,role+' no debe ver el botón');
   assert.equal(ui.recordDeletionRpcCalls.length,0);
   assert.deepEqual(ui.errors,[]);
  }finally{ui.close()}
 }
});

test('una falla temporal al verificar la sesión conserva el formulario abierto',async()=>{
 const ui=await setup('supervisor','approved');try{
  const tareo=[...ui.w.document.querySelectorAll('.quick-card')].find(button=>button.textContent.includes('Tareo diario'));assert.ok(tareo);tareo.click();await pause();
  await ui.fill('Detalle de la tarea *','Trabajo en curso');
  const initialProfileReads=ui.calls.filter(table=>table==='profiles').length;
  ui.setIdentityError(new Error('Fallo temporal de conexión'));
  ui.w.dispatchEvent(new ui.w.Event('focus'));await pause();
  assert.equal(ui.calls.filter(table=>table==='profiles').length,initialProfileReads,'La primera verificación no debe adelantarse al intervalo inicial');
  assert.ok(!ui.body().includes('No se pudo actualizar la verificación de sesión'));
  ui.advanceTime(30000);ui.w.dispatchEvent(new ui.w.Event('focus'));
  await until(()=>ui.body().includes('No se pudo actualizar la verificación de sesión'));
  assert.ok(ui.w.document.querySelector('.app-shell'));
  assert.ok(ui.w.document.querySelector('[aria-label="Editar registro"]'));
  assert.equal([...ui.w.document.querySelectorAll('textarea')].find(input=>input.placeholder.includes('Qué se hizo')).value,'Trabajo en curso');
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('un error al actualizar una cuenta pendiente no abre el dashboard ni cambia su acceso',async()=>{
 const ui=await setup('supervisor','pending',false,true,{personnelFeature:true});try{
  assert.equal(ui.w.document.querySelector('.app-shell'),null);
  assert.ok(ui.body().includes('Solicitud pendiente de aprobación'));
  ui.setProfileFailure(true);
  await ui.click('Actualizar estado de solicitud');
  await until(()=>ui.body().includes('No se pudo actualizar el estado de tu solicitud'));
  assert.equal(ui.w.document.querySelector('.app-shell'),null);
  assert.ok(ui.body().includes('Solicitud pendiente de aprobación'));
  ui.setProfileFailure(false);
  await ui.click('Actualizar estado de solicitud');
  assert.equal(ui.w.document.querySelector('.app-shell'),null);
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('el asistente de diagnóstico solo aparece para administrador en desarrollo',async()=>{
 const local=await setup('admin','approved',true);try{await local.openAdmin();assert.ok(local.body().includes('Diagnóstico local de Excel / CSV'));assert.deepEqual(local.errors,[])}finally{local.close()}
 const production=await setup('admin','approved');try{await production.openAdmin();assert.ok(!production.body().includes('Diagnóstico local de Excel / CSV'))}finally{production.close()}
 const supervisor=await setup('supervisor','approved',true);try{assert.ok(!supervisor.body().includes('Diagnóstico local de Excel / CSV'))}finally{supervisor.close()}
});

test('producción no muestra demo; un pendiente solo consulta su perfil y registro propio',async()=>{
 const ui=await setup('supervisor','pending');try{
  assert.ok(!ui.body().includes('Vista previa'));assert.equal(ui.w.document.querySelectorAll('.demo-roles').length,0);
  assert.equal(ui.findButton('Administración de usuarios'),undefined);assert.ok(ui.calls.every(table=>['profiles','user_registration_requests'].includes(table)));assert.equal(ui.rpcCalls.length,0);assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('Google permite elegir cuenta al iniciar un registro nuevo',async()=>{
 const ui=await setup('supervisor','pending',false,false);try{
  assert.equal(ui.w.document.querySelector('.app-shell'),null);
  await ui.click('Continuar con Google');
  assert.equal(ui.oauthCalls.length,1);
  assert.equal(ui.oauthCalls[0].provider,'google');
  assert.equal(ui.oauthCalls[0].options.queryParams.prompt,'select_account');
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('Google pendiente completa y envía sus datos declarados sin acceso operativo',async()=>{
 const ui=await setup('supervisor','pending',false,true,{personnelFeature:true});try{
  await until(()=>ui.body().includes('REGISTRO DE NUEVO USUARIO'));
   await until(()=>ui.w.document.querySelector('[aria-label="Departamento solicitado"] option[value="'+department.id+'"]'));
  assert.equal(ui.w.document.querySelector('.app-shell'),null);
  assert.ok(ui.body().includes('Correo Google de la sesión'));
  const profileReads=ui.calls.filter(table=>table==='profiles').length;ui.advanceTime(60000);ui.w.dispatchEvent(new ui.w.Event('focus'));await pause();
  assert.equal(ui.w.document.querySelector('.app-shell'),null,'Una cuenta pendiente nunca debe entrar al dashboard');
  assert.equal(ui.calls.filter(table=>table==='profiles').length,profileReads,'Una cuenta pendiente no ejecuta el sondeo operativo');
  await ui.fill('Nombres de registro','maría');await ui.fill('Apellido paterno de registro','muñoz');await ui.fill('DNI de registro','12345678');await ui.fill('Departamento solicitado',department.id);await until(()=>ui.w.document.querySelector('[aria-label="Sección solicitada"] option[value="'+section.id+'"]'));await ui.fill('Sección solicitada',section.id);await ui.fill('Cargo solicitado','Supervisora');await ui.fill('Código declarado','SUP-01');await ui.fill('Comentarios para el administrador','Experiencia sintética');
   assert.deepEqual([...ui.w.document.querySelectorAll('.registration-grid input,.registration-grid select')].map(x=>[x.getAttribute('aria-label'),x.value]),[['Nombres de registro','MARÍA'],['Apellido paterno de registro','MUÑOZ'],['Apellido materno de registro',''],['DNI de registro','12345678'],['Departamento solicitado',department.id],['Sección solicitada',section.id],['Cargo solicitado','Supervisora'],['Código declarado','SUP-01'],['Rol solicitado','supervisor']]);
   await ui.click('Enviar solicitud');await until(()=>ui.body().includes('Solicitud enviada al administrador'),ui.body());
  const submitted=ui.personnelRpcCalls.find(x=>x.name==='save_my_registration');assert.equal(submitted.args.p_submit,true);assert.equal(submitted.args.p_data.dni,'12345678');assert.equal(submitted.args.p_data.given_names,'MARÍA');
  assert.equal(ui.w.document.querySelector('.app-shell'),null);
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('departamento ausente avisa al administrador mediante borrador auditado',async()=>{
 const ui=await setup('supervisor','pending',false,true,{personnelFeature:true,emptyDepartments:true});try{
  await until(()=>ui.body().includes('REGISTRO DE NUEVO USUARIO'));
  await until(()=>!ui.body().includes('Cargando solicitud'));
  await ui.fill('Comentarios para el administrador','Falta el área Obras MT');
  await ui.click('Mi departamento no aparece');await ui.click('Avisar al administrador');
  await until(()=>ui.body().includes('Cambios guardados como borrador'));
  const call=ui.personnelRpcCalls.find(x=>x.name==='save_my_registration');
  assert.equal(call.args.p_submit,false);
  assert.equal(call.args.p_data.requested_department_id,'');
  assert.match(call.args.p_data.comments,/^AVISO: departamento no disponible en la lista/);
  assert.equal(ui.w.document.querySelector('.app-shell'),null);
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});


async function confirmIdentityAndAdvance(ui){
 const wizard=ui.w.document.querySelector('.approval-wizard');
 assert.ok(wizard,'No se encontró el asistente de aprobación');
 const checkbox=wizard.querySelector('.personnel-check input[type="checkbox"]');
 assert.ok(checkbox,'No se encontró confirmación de identidad');
 if(!checkbox.checked)checkbox.click();
 await pause();
 const next=[...wizard.querySelectorAll('button')].find(b=>b.textContent.trim()==='Siguiente');
 assert.ok(next,'No se encontró botón Siguiente dentro del asistente');
 assert.equal(next.disabled,false,'El botón Siguiente sigue deshabilitado');
 next.click();
 await pause();
 try{await until(()=>ui.body().includes('Paso 3: guardar y aprobar'))}
 catch(e){
  const alert=wizard.querySelector('[role="alert"]')?.textContent?.trim()||'sin alerta';
  const wizardText=wizard.textContent?.replace(/\s+/g,' ').slice(0,1100)||'';
  throw new Error('El paso 2 no avanzó. Casilla seleccionada='+checkbox.checked+'; alerta='+alert+'; pantalla='+wizardText,{cause:e});
 }
}

test('Revisar usuario presenta tres pasos; rechazo no crea fichas ni aprueba',async()=>{
 const ui=await setup('admin','approved',false,true,{personnelFeature:true});try{
  await ui.openAdmin();await ui.review('usuario2@example.invalid');
  await until(()=>ui.body().includes('Paso 1: revisa los datos'));
  assert.ok(ui.w.document.querySelector('[aria-label="Buscar ficha del Padrón"]'));
  assert.equal(ui.findButton('Guardar y aprobar'),undefined,'no se debe aprobar antes de revisar la identidad');
  await ui.click('Siguiente');await until(()=>ui.body().includes('Paso 2: confirma identidad y ficha'));
  await ui.click('Siguiente');assert.ok(ui.body().includes('Confirma que verificaste la identidad'));
  const reason=ui.w.document.querySelector('[aria-label="Motivo de observación o rechazo"]');assert.ok(reason);
  await ui.fill('Motivo de observación o rechazo','Identidad no acreditada en el expediente');
  await ui.click('Rechazar solicitud');
  await until(()=>ui.w.document.querySelector('[aria-labelledby="user-review-title"]')?.textContent.includes('Rechazado'));
  assert.equal(ui.personnelRpcCalls.filter(x=>x.name==='admin_approve_registration_atomic').length,0);
  assert.equal(ui.personnelRpcCalls.filter(x=>x.name==='admin_create_personnel_for_review').length,0);
  assert.equal(ui.rpcCalls[0].p_action,'reject');assert.ok(ui.body().includes('Historial de aprobaciones'));
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
test('Revisar usuario crea ficha y activa cuenta mediante una sola RPC atómica',async()=>{
 const ui=await setup('admin','approved',false,true,{personnelFeature:true});try{
  await ui.openAdmin();await ui.review('usuario2@example.invalid');
  await until(()=>ui.body().includes('Paso 1: revisa los datos'));
  await ui.fill('DNI de la solicitud','12345678');
  await ui.fill('Rol de la ficha','jefe');
  await ui.click('Siguiente');await until(()=>ui.body().includes('Paso 2: confirma identidad y ficha'));
  await confirmIdentityAndAdvance(ui);
  await ui.fill('Motivo o evidencia','Verificado expediente laboral y DNI de prueba');
  await ui.click('Guardar y aprobar');
  await until(()=>ui.w.document.querySelector('[aria-labelledby="user-review-title"]')?.textContent.includes('Activo'));
  const calls=ui.personnelRpcCalls.filter(x=>x.name==='admin_approve_registration_atomic');
  assert.equal(calls.length,1);assert.equal(calls[0].args.p_dni,'12345678');
  assert.equal(calls[0].args.p_personnel_id,null);assert.equal(calls[0].args.p_personnel_data.authorized_role,'jefe');
  assert.equal(ui.personnelRpcCalls.filter(x=>x.name==='admin_update_pending_dni').length,0);
  assert.equal(ui.personnelRpcCalls.filter(x=>x.name==='admin_create_personnel_for_review').length,0);
  assert.equal(ui.personnelRpcCalls.filter(x=>x.name==='admin_review_personnel_request').length,0);
  assert.equal(ui.rpcCalls.length,0);assert.ok(ui.body().includes('Historial de aprobaciones'));
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
test('Revisar usuario revierte aprobación cuando Google no confirma la identidad',async()=>{
 const ui=await setup('admin','approved',false,true,{personnelFeature:true,invalidGoogle:true});try{
  await ui.openAdmin();await ui.review('usuario2@example.invalid');
  await until(()=>ui.body().includes('Paso 1: revisa los datos'));
  await ui.click('Siguiente');await until(()=>ui.body().includes('Paso 2: confirma identidad y ficha'));
  await confirmIdentityAndAdvance(ui);
  await ui.click('Guardar y aprobar');
  await until(()=>ui.body().includes('Identidad Google no verificada'));
  assert.equal(ui.personnelRpcCalls.filter(x=>x.name==='admin_approve_registration_atomic').length,1);
  assert.equal(ui.personnelRpcCalls.filter(x=>x.name==='admin_create_personnel_for_review').length,0);
  assert.ok(ui.w.document.querySelector('[aria-labelledby="user-review-title"]').textContent.includes('Pendiente'));
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
test('Revisar usuario reutiliza y corrige una ficha reservada sin duplicarla',async()=>{
 const request={id:id(302),auth_user_id:id(2),candidate_personnel_id:id(402),google_email:'usuario2@example.invalid',match_method:'email',status:'pending'};
 const person={id:id(402),personnel_code:'SUP-002',given_names:'Nombre',paternal_surname:'Errado',maternal_surname:null,job_title:'Supervisor',authorized_role:'supervisor',department_id:department.id,authorized_email:'usuario2@example.invalid',employment_status:'active',link_status:'pending',auth_user_id:null,revision:0};
 const ui=await setup('admin','approved',false,true,{personnelFeature:true,personnelRequests:[request],personnelRoster:[person]});try{
  await ui.openAdmin();await ui.review('usuario2@example.invalid');
  await until(()=>ui.body().includes('Paso 1: revisa los datos'));
  assert.equal(ui.w.document.querySelector('[aria-label="Ficha del Padrón"]')?.value,id(402));
  await ui.fill('Nombres oficiales','María');await ui.fill('Apellido paterno','Quispe');
  await ui.fill('Cargo oficial','Supervisora');
  await ui.click('Siguiente');await until(()=>ui.body().includes('Paso 2: confirma identidad y ficha'));
  await confirmIdentityAndAdvance(ui);
  await ui.fill('Motivo o evidencia','Expediente oficial cotejado y actualizado');
  await ui.click('Guardar y aprobar');
  await until(()=>ui.w.document.querySelector('[aria-labelledby="user-review-title"]')?.textContent.includes('Activo'));
  const atomic=ui.personnelRpcCalls.filter(x=>x.name==='admin_approve_registration_atomic');assert.equal(atomic.length,1);
  assert.equal(atomic[0].args.p_personnel_id,id(402));assert.equal(atomic[0].args.p_expected_personnel_revision,0);
  assert.equal(atomic[0].args.p_personnel_data.given_names,'MARÍA');
  assert.equal(ui.personnelRpcCalls.filter(x=>x.name==='admin_create_personnel_for_review').length,0);
  assert.equal(ui.personnelRpcCalls.filter(x=>x.name==='admin_correct_personnel').length,0);
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
test('la sesión restaurada tras F5 mantiene la carga hasta verificar perfil y evita getSession concurrente',async()=>{
 const ui=await setup('admin','approved',false,true,{initialDelayMs:80});try{
  assert.ok(ui.initialBody.includes('Verificando tu sesión...'));
  assert.ok(!ui.initialBody.includes('Continuar con Google'));
  assert.equal(ui.getSessionCalls(),0);
  assert.ok(ui.body().includes('Resumen de trabajo'));
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('un refresco de token del mismo usuario no reinicia el perfil ni deja una carga permanente',async()=>{
 const ui=await setup('admin');try{
  await until(()=>ui.calls.includes('activity_directory'),'carga inicial del catálogo');
  const calls=ui.calls.length;ui.emitAuth('TOKEN_REFRESHED',{user:{id:id(1)}});await pause();
  assert.ok(ui.body().includes('Resumen de trabajo'));
  assert.equal(ui.calls.length,calls);
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('cuentas pendientes, rechazadas y desactivadas no acceden a módulos operativos',async()=>{
 for(const status of ['pending','rejected','disabled']){
  const ui=await setup('supervisor',status);try{
   assert.equal(ui.w.document.querySelector('.app-shell'),null);
   assert.equal(ui.findButton('Tareo diario'),undefined);
   assert.ok(ui.calls.every(table=>['profiles','user_registration_requests'].includes(table)));
   assert.deepEqual(ui.errors,[]);
  }finally{ui.close()}
 }
});

test('un error de perfil presenta recuperación y el reintento vuelve a verificar',async()=>{
 const ui=await setup('admin','approved',false,true,{profileFailure:true});try{
  assert.ok(ui.body().includes('No se pudo verificar el acceso'));
  assert.equal(ui.w.document.querySelector('.app-shell'),null);
  ui.setProfileFailure(false);await ui.click('Reintentar verificación');
  await until(()=>ui.body().includes('Resumen de trabajo'));
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('barra móvil navega; Más contiene solo administración y se cierra con X, fondo y Atrás',async()=>{
 const ui=await setup();try{
  for(const label of ['Tareo','Salidas','Acomp.','Reportes','Inicio']){
   const button=[...ui.w.document.querySelectorAll('.mobile-tabs button')].find(b=>b.textContent.trim()===label);
   assert.ok(button,label);button.click();await pause();
   assert.ok(ui.w.document.querySelector('.workspace .page-head h1'));
  }
  for(const label of ['Catálogos','Administración de usuarios']){
   await ui.click('Más');const menu=ui.w.document.querySelector('.mobile-more');assert.ok(menu);
   assert.ok(!menu.textContent.includes('Tareo diario'));
   assert.ok(!menu.textContent.includes('Salidas'));
   assert.ok(!menu.textContent.includes('Acompañamiento'));
   await ui.click(label);await until(()=>!ui.w.document.querySelector('.mobile-more'));
  }
  await ui.click('Más');await ui.click('Cerrar menú');assert.equal(ui.w.document.querySelector('.mobile-more'),null);
  await ui.click('Más');await ui.click('Cerrar menú tocando fuera');assert.equal(ui.w.document.querySelector('.mobile-more'),null);
  await ui.click('Más');ui.w.history.back();await until(()=>!ui.w.document.querySelector('.mobile-more'));
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('sin migración administrativa el administrador usa formularios sin llamar RPC ni guardar borradores locales',async()=>{
 const ui=await setup('admin','approved',false,true,{legacy:true});try{
  ui.w.localStorage.setItem(`tareo360_draft_${id(1)}`,JSON.stringify({task_detail:'No debe cargarse como persistencia'}));
  await ui.click('Administración de usuarios');await until(()=>ui.body().includes('Aprobaciones pendientes de activar'));
  assert.equal(ui.w.document.querySelector('[aria-label="Administración de usuarios"]'),null);assert.equal(ui.rpcCalls.length,0);
  await ui.click('Tareo diario');await ui.click('Nuevo');await ui.fill('Detalle de la tarea *','Formulario conectado sin migración');
  assert.ok(ui.w.document.querySelector('[aria-label="Editar registro"]'));assert.ok(!ui.body().includes('formulario pendiente en este dispositivo'));
  assert.equal(JSON.parse(ui.w.localStorage.getItem(`tareo360_draft_${id(1)}`)).task_detail,'No debe cargarse como persistencia');assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
for(const role of ['supervisor','jefe'])test(`${role} no tiene módulo, selector de rol ni indicador administrativo`,async()=>{
 const ui=await setup(role);try{
  assert.equal(ui.findButton('Administración de usuarios'),undefined);
  assert.equal(ui.w.document.querySelector('.admin-pending-button'),null);
  assert.equal(ui.w.document.querySelector('[aria-label="Rol asignado"]'),null);
  assert.equal(ui.w.document.querySelectorAll('.mobile-tabs button').length,6);
  await ui.click('Más');
  assert.ok(ui.w.document.querySelector('.mobile-more')?.textContent.includes('Cambiar cuenta'));
  assert.deepEqual([...ui.w.document.querySelectorAll('.mobile-more-link')].map(button=>button.textContent.trim()),['Metas y excepciones','Cambiar cuenta']);
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('sin departamentos el administrador crea uno con confirmación y lo usa al aprobar',async()=>{
 const ui=await setup('admin','approved',false,true,{emptyDepartments:true});try{
  await ui.openAdmin();assert.ok(ui.body().includes('No hay departamentos'));
  await ui.fill('Nombre del departamento','Área elegida localmente');await ui.click('Crear departamento');
  assert.equal(ui.departmentWrites.length,0);await ui.click('Confirmar departamento');
  await until(()=>ui.body().includes('Departamento guardado'));
  assert.equal(ui.departmentWrites.length,1);assert.equal(ui.departmentWrites[0].action,'insert');
  await ui.review('usuario2@example.invalid');await ui.fill('Departamento asignado',id(200));
  await ui.click('Aprobar solicitud');assert.equal(ui.rpcCalls.length,0);await ui.click('Confirmar decisión');
  await until(()=>ui.rpcCalls.length===1);assert.equal(ui.rpcCalls[0].p_department_id,id(200));assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('departamentos se renombran y desactivan sin ofrecer borrado ni asignaciones nuevas',async()=>{
 const ui=await setup();try{
  await ui.openAdmin();await ui.click('Editar departamento Área sintética');await ui.fill('Nombre del departamento','Área conservada');
  await ui.fill('Estado del departamento','inactive');await ui.click('Guardar departamento');assert.equal(ui.departmentWrites.length,0);
  await ui.click('Confirmar departamento');await until(()=>ui.body().includes('Departamento guardado'));
  assert.deepEqual(ui.departmentWrites[0],{action:'update',value:{name:'Área conservada',active:false}});
  assert.equal(ui.findButton('Eliminar departamento'),undefined);
  await ui.review('usuario2@example.invalid');const select=ui.w.document.querySelector('[aria-label="Departamento asignado"]');
  assert.ok([...select.options].filter(o=>o.value).every(o=>o.disabled));assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('un error RLS al guardar departamento no produce éxito ni crea opciones de aprobación',async()=>{
 const ui=await setup('admin','approved',false,true,{emptyDepartments:true});try{
  await ui.openAdmin();ui.setDepartmentError({code:'42501',message:'Acceso administrativo revocado'});
  await ui.fill('Nombre del departamento','No debe aparecer');await ui.click('Crear departamento');await ui.click('Confirmar departamento');
  await until(()=>ui.body().includes('Acceso administrativo revocado'));assert.ok(!ui.body().includes('Departamento guardado'));assert.equal(ui.w.document.querySelectorAll('.department-list article').length,0);
 }finally{ui.close()}
});

test('supervisor ve registros del equipo, consulta otros en solo lectura y usa catálogos globales',async()=>{
 const report=(n,departmentId)=>({id:id(n),owner_id:id(n),department_id:departmentId,kind:'tareo',work_date:'2026-11-12',status:'borrador',task_detail:`Trabajo sintético ${n}`,created_at:'2026-11-12T12:00:00Z'});
 const ui=await setup('supervisor','approved',false,true,{records:[report(3,department.id),report(4,id(102))],catalog:[{id:id(301),kind:'unidad',name:'Catálogo de otra área',department_id:id(102),active:true}]});try{
  await ui.click('Tareo diario');await ui.fill('Periodo','todo');assert.ok(ui.body().includes('Trabajo sintético 3'));assert.ok(!ui.body().includes('Trabajo sintético 4'));
  assert.equal(ui.w.document.querySelector('[aria-label="Administración de departamentos"]'),null);
  ui.w.document.querySelector('.rows-desktop tbody tr').click();await until(()=>ui.w.document.querySelector('[aria-label="Editar registro"]'));
  assert.equal(ui.w.document.querySelector('.record-fields').disabled,true);assert.equal(ui.findButton('Guardar registro'),undefined);
  await ui.click('Cerrar');await ui.click('Nuevo');assert.ok([...ui.w.document.querySelectorAll('#units option')].some(o=>o.value==='Catálogo de otra área'));
  assert.ok(!ui.filters.some(f=>f.table==='catalog_items'&&f.column==='department_id'));assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
test('administrador ve pendientes, estados, tabla, tarjetas y búsqueda',async()=>{
 const ui=await setup();try{
  await ui.openAdmin();assert.ok(ui.w.document.querySelector('.user-admin-table'));assert.ok(ui.w.document.querySelector('.user-admin-cards'));assert.equal(ui.w.document.querySelectorAll('.user-admin-table tbody tr').length,1);
  await ui.click('Todos 5');assert.equal(ui.w.document.querySelectorAll('.user-admin-table tbody tr').length,5);
  await ui.fill('Buscar usuarios','usuario4@');assert.equal(ui.w.document.querySelectorAll('.user-admin-table tbody tr').length,1);assert.ok(ui.w.document.querySelector('.user-admin-table tbody').textContent.includes('Desactivado'));
 }finally{ui.close()}
});
test('aprobar pide confirmación, usa RPC y muestra aprobación e historial',async()=>{
 const ui=await setup();try{
  await ui.openAdmin();await ui.review('usuario2@example.invalid');await ui.fill('Rol asignado','jefe');await ui.click('Aprobar solicitud');
  assert.equal(ui.rpcCalls.length,0);assert.ok(ui.w.document.querySelector('[role="alertdialog"]'));await ui.click('Volver');assert.equal(ui.rpcCalls.length,0);
  await ui.click('Aprobar solicitud');await ui.click('Confirmar decisión');await until(()=>ui.rpcCalls.length===1&&ui.body().includes('cambio confirmado'));
  assert.equal(ui.rpcCalls[0].p_role,'jefe');assert.equal(ui.rpcCalls[0].p_target_id,id(2));assert.equal(ui.rpcCalls[0].p_expected_revision,0);assert.ok(!('p_actor_id' in ui.rpcCalls[0]));
  await ui.click('Activo 3');await ui.review('usuario2@example.invalid');await until(()=>ui.body().includes('Solicitud validada')||ui.w.document.querySelectorAll('.user-approval-history article').length===1);
  assert.ok(ui.body().includes('Usuario sintético 1'));assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
test('un administrador puede revisar y aprobar un borrador completo y ve el DNI declarado',async()=>{
 const registration={auth_user_id:id(2),given_names:'JULIO CESAR MARTIN',paternal_surname:'TAPIA',maternal_surname:'RAMIREZ',dni:'72914422',
  requested_department_id:department.id,requested_section_id:section.id,job_title:'Supervisor',claimed_code:null,requested_role:'supervisor',
  comments:null,status:'draft',observation:null,observed_by:null,observed_at:null,verified_by:null,verified_at:null,verification_reason:null,
  revision:2,created_at:'2026-12-11T17:28:11Z',updated_at:'2026-12-11T17:29:10Z',submitted_at:'2026-12-11T17:28:41Z'};
 const ui=await setup('admin','approved',false,true,{personnelFeature:true,registrationRequests:[registration],
  pendingProfile:{full_name:'Martin Tapia Ramirez',email:'mtapia94@gmail.com',dni:null,department_id:null}});
 try{
  await ui.openAdmin();
  const row=[...ui.w.document.querySelectorAll('.user-admin-table tbody tr')].find(x=>x.textContent.includes('mtapia94@gmail.com'));
  assert.ok(row);assert.ok(row.textContent.includes('72914422'));assert.ok(row.textContent.includes('Área sintética'));
  await ui.review('mtapia94@gmail.com');
  await until(()=>ui.body().includes('Código oficial'));
  assert.ok(ui.body().includes('DNI: 72914422 · Pendiente'));
  assert.ok(ui.body().includes('El formulario contiene los datos obligatorios'));
  await until(()=>ui.w.document.querySelector('[aria-label="Sección de la ficha"]')?.options.length===2,'secciones '+JSON.stringify(ui.registrationSectionCalls));
  await ui.fill('Código de personal','SUP-777');
  await ui.click('Siguiente');
  const identity=ui.w.document.querySelector('input[type="checkbox"]');
  assert.ok(identity);identity.click();await pause();
  await ui.click('Siguiente');
  assert.ok(ui.body().includes('Paso 3: guardar y aprobar'));
  await ui.fill('Motivo o evidencia','Revisé el expediente y confirmé los datos con Recursos Humanos.');
  await ui.click('Guardar y aprobar');
  await until(()=>ui.body().includes('Aprobación registrado'));
  const call=ui.personnelRpcCalls.find(x=>x.name==='admin_approve_registration_atomic');
  assert.ok(call);assert.equal(call.args.p_user,id(2));assert.equal(call.args.p_dni,'72914422');
  assert.equal(call.args.p_personnel_data.personnel_code,'SUP-777');
  assert.equal(call.args.p_identity_confirmed,true);
  const savedRegistration=ui.getRegistrationRequests().find(r=>r.auth_user_id===id(2));
  assert.equal(savedRegistration.status,'submitted');assert.equal(savedRegistration.verified_by,id(1));
  const approved=ui.getPersonnelRoster().find(p=>p.auth_user_id===id(2));
  assert.ok(approved);assert.equal(approved.link_status,'linked');assert.equal(approved.personnel_code,'SUP-777');
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('Revisar usuario permite corregir y recuperar una cuenta rechazada sin salir de la ventana',async()=>{
 const ui=await setup('admin','approved',false,true,{personnelFeature:true});try{
  await ui.openAdmin();await ui.click('Rechazado 1');await ui.review('usuario5@example.invalid');
  await until(()=>ui.body().includes('Datos del usuario y ficha oficial'));
  assert.ok(ui.w.document.querySelector('[aria-label="Ficha oficial existente"]'));
  await ui.fill('Código oficial del usuario','SUP-REC-005');
  await ui.fill('Nombres oficiales del usuario','JOSE');
  await ui.fill('Apellido paterno oficial del usuario','GARCIA');
  await ui.fill('Cargo oficial del usuario','Jefe de sección');
  await ui.fill('DNI oficial del usuario','12345678');
  await ui.fill('Rol oficial del usuario','jefe');
  await ui.fill('Departamento oficial del usuario',department.id);
  await ui.fill('Justificación de los cambios','Identidad y cargo confirmados con Recursos Humanos');
  const verified=ui.w.document.querySelector('[aria-label="Confirmo identidad independiente"]');assert.ok(verified);verified.click();await pause();
  await ui.click('Guardar y recuperar cuenta');
  await until(()=>ui.w.document.querySelector('[aria-labelledby="user-review-title"]')?.textContent.includes('Activo'));
  const calls=ui.personnelRpcCalls.filter(x=>x.name==='admin_save_user_personnel_atomic');
  assert.equal(calls.length,1);assert.equal(calls[0].args.p_auth_user_id,id(5));
  assert.equal(calls[0].args.p_action,'approve');assert.equal(calls[0].args.p_personnel_id,null);
  assert.equal(calls[0].args.p_personnel_data.authorized_role,'jefe');
  assert.equal(calls[0].args.p_personnel_data.personnel_code,'SUP-REC-005');
  assert.equal(calls[0].args.p_dni,'12345678');assert.equal(calls[0].args.p_identity_verified,true);
  assert.equal(ui.getPersonnelRoster()[0].auth_user_id,id(5));assert.equal(ui.getPersonnelRoster()[0].link_status,'linked');
  assert.equal(ui.rpcCalls.length,0);assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
test('Revisar usuario permite corregir nombre, DNI, cargo y área de una cuenta activa vinculada',async()=>{
 const person={id:id(402),personnel_code:'SUP-003',given_names:'USUARIO',paternal_surname:'SINTETICO',maternal_surname:'3',job_title:'Supervisor',authorized_role:'supervisor',department_id:department.id,authorized_email:'usuario3@example.invalid',employment_status:'active',link_status:'linked',auth_user_id:id(3),revision:2};
 const ui=await setup('admin','approved',false,true,{personnelFeature:true,personnelRoster:[person]});try{
  await ui.openAdmin();await ui.click('Activo 2');await ui.review('usuario3@example.invalid');
  await until(()=>ui.body().includes('Datos del usuario y ficha oficial'));
  await ui.fill('Código oficial del usuario','SUP-003');
  await ui.fill('Nombres oficiales del usuario','NOMBRE CORREGIDO');
  await ui.fill('Apellido paterno oficial del usuario','APELLIDO');
  await ui.fill('Cargo oficial del usuario','Jefe de sección');
  await ui.fill('DNI oficial del usuario','87654321');
  await ui.fill('Rol oficial del usuario','jefe');
  await ui.fill('Justificación de los cambios','Corrección autorizada y cotejada con el padrón');
  await ui.click('Guardar cambios');
  await until(()=>ui.body().includes('Cambios del usuario y del Padrón guardados correctamente.'));
  const call=ui.personnelRpcCalls.find(x=>x.name==='admin_save_user_personnel_atomic');
  assert.ok(call);assert.equal(call.args.p_auth_user_id,id(3));assert.equal(call.args.p_personnel_id,id(402));assert.equal(call.args.p_expected_personnel_revision,2);
  assert.equal(call.args.p_action,'save');assert.equal(call.args.p_dni,'87654321');
  assert.equal(call.args.p_personnel_data.given_names,'NOMBRE CORREGIDO');assert.equal(ui.rpcCalls.length,0);
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('Revisar usuario permite seleccionar Administrador sin cambiar el rol operativo del Padrón',async()=>{
 const person={id:id(402),personnel_code:'SUP-003',given_names:'USUARIO',paternal_surname:'SINTETICO',maternal_surname:'3',
  job_title:'Supervisor',authorized_role:'supervisor',department_id:department.id,authorized_email:'usuario3@example.invalid',
  employment_status:'active',link_status:'linked',auth_user_id:id(3),revision:2};
 const ui=await setup('admin','approved',false,true,{personnelFeature:true,personnelRoster:[person]});try{
  await ui.openAdmin();await ui.click('Activo 2');await ui.review('usuario3@example.invalid');
  await until(()=>ui.body().includes('Datos del usuario y ficha oficial'));
  await ui.fill('Justificación de los cambios','Asignación de Administrador autorizada por gerencia');
  await ui.fill('Rol oficial del usuario','admin');
  const role=ui.w.document.querySelector('[aria-label="Rol oficial del usuario"]');
  assert.ok(role.querySelector('option[value="admin"]'),'el selector muestra Administrador');
  assert.equal(role.value,'admin');
  await ui.click('Guardar cambios');
  await until(()=>ui.getUserProfile(id(3))?.role==='admin');
  const call=ui.personnelRpcCalls.find(x=>x.name==='admin_save_user_personnel_atomic');
  assert.ok(call);assert.equal(call.args.p_personnel_data.account_role,'admin');
  assert.equal(call.args.p_personnel_data.authorized_role,'supervisor');
  assert.equal(ui.getUserProfile(id(3)).role,'admin');
  assert.equal(ui.getPersonnelRoster()[0].authorized_role,'supervisor');
  assert.equal(ui.getPersonnelRoster()[0].auth_user_id,id(3));
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('conflicto de revisión actualiza usuario y ficha antes de permitir otro guardado',async()=>{
 const person={id:id(402),personnel_code:'SUP-STALE',given_names:'USUARIO',paternal_surname:'SINTETICO',maternal_surname:'3',job_title:'Supervisor',authorized_role:'supervisor',department_id:department.id,section_id:section.id,authorized_email:'usuario3@example.invalid',employment_status:'active',link_status:'linked',auth_user_id:id(3),revision:2};
 const ui=await setup('admin','approved',false,true,{personnelFeature:true,sections:[{...section,active:true,department_id:department.id}],personnelRoster:[person],stalePersonnelSave:true});try{
  await ui.openAdmin();await ui.click('Activo 2');await ui.review('usuario3@example.invalid');
  await until(()=>ui.body().includes('Datos del usuario y ficha oficial'));
  await ui.fill('Justificación de los cambios','Asignación revisada con el padrón oficial');
  await ui.click('Guardar cambios');
  await until(()=>ui.body().includes('Los datos habían cambiado en el servidor. Actualizamos la cuenta y la ficha oficial'));
  const calls=()=>ui.personnelRpcCalls.filter(x=>x.name==='admin_save_user_personnel_atomic');
  assert.equal(calls().length,1,'no debe repetir automáticamente una escritura con revisión obsoleta');
  assert.ok(ui.findButton('Revisa los datos actualizados')?.disabled,'no permite repetir el guardado obsoleto sin revisar los datos');
  await ui.fill('Cargo oficial del usuario','Supervisor actualizado');
  assert.ok(ui.findButton('Guardar cambios')&&!ui.findButton('Guardar cambios').disabled,'un cambio revisado habilita el guardado con la nueva revisión');
  await ui.click('Guardar cambios');
  await until(()=>calls().length===2&&ui.body().includes('Cambios del usuario y del Padrón guardados correctamente.'));
  assert.equal(calls()[0].args.p_expected_profile_revision,0);
  assert.equal(calls()[1].args.p_expected_profile_revision,1,'el segundo intento utiliza la revisión recargada');
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('Revisar usuario permite reactivar una ficha laboral inactiva desde la misma ventana',async()=>{
 const person={id:id(404),personnel_code:'JEFE-004',given_names:'USUARIO',paternal_surname:'CUATRO',maternal_surname:null,
  job_title:'Jefe de sección',authorized_role:'jefe',department_id:department.id,authorized_email:'usuario4@example.invalid',
  employment_status:'inactive',link_status:'linked',auth_user_id:id(4),revision:3};
 const ui=await setup('admin','approved',false,true,{personnelFeature:true,personnelRoster:[person]});try{
  await ui.openAdmin();await ui.click('Desactivado 1');await ui.review('usuario4@example.invalid');
  await until(()=>ui.body().includes('Datos del usuario y ficha oficial'));
  const status=ui.w.document.querySelector('[aria-label="Estado laboral oficial del usuario"]');
  assert.ok(status);assert.equal(status.disabled,false);
  await ui.fill('Estado laboral oficial del usuario','active');
  await ui.fill('Justificación de los cambios','Reincorporación confirmada por Recursos Humanos');
  const verified=ui.w.document.querySelector('[aria-label="Confirmo identidad independiente"]');assert.ok(verified);verified.click();await pause();
  await ui.click('Guardar y reactivar acceso');
  await until(()=>ui.body().includes('Cuenta recuperada y aprobada.'));
  const call=ui.personnelRpcCalls.find(x=>x.name==='admin_save_user_personnel_atomic');
  assert.ok(call);assert.equal(call.args.p_action,'approve');assert.equal(call.args.p_expected_personnel_revision,3);assert.equal(call.args.p_personnel_data.employment_status,'active');
  assert.equal(ui.getPersonnelRoster()[0].employment_status,'active');
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('rechazar y desactivar exigen motivo y confirmación explícita',async()=>{
 const ui=await setup();try{
  await ui.openAdmin();await ui.review('usuario2@example.invalid');await ui.click('Rechazar solicitud');assert.ok(ui.body().includes('Indica el motivo'));assert.equal(ui.rpcCalls.length,0);
  await ui.fill('Motivo de la decisión','Solicitud no autorizada');await ui.click('Rechazar solicitud');assert.equal(ui.rpcCalls.length,0);await ui.click('Confirmar decisión');await until(()=>ui.rpcCalls.length===1&&ui.body().includes('cambio confirmado'));
  await ui.click('Activo 2');await ui.review('usuario3@example.invalid');await ui.fill('Motivo de la decisión','Acceso suspendido');await ui.click('Desactivar acceso');assert.equal(ui.rpcCalls.length,1);await ui.click('Confirmar decisión');await until(()=>ui.rpcCalls.length===2);
  assert.equal(ui.rpcCalls[0].p_action,'reject');assert.equal(ui.rpcCalls[1].p_action,'disable');
 }finally{ui.close()}
});
test('el acceso propio es de solo lectura y no ofrece altas de administradores',async()=>{
 const ui=await setup();try{
  await ui.openAdmin();await ui.click('Activo 2');await ui.review('usuario1@example.invalid');assert.ok(ui.body().includes('Tu propio acceso es de solo lectura'));assert.equal(ui.findButton('Desactivar acceso'),undefined);assert.equal(ui.findButton('Guardar permisos'),undefined);assert.equal(ui.rpcCalls.length,0);
 }finally{ui.close()}
});
test('fallos del servidor no se presentan como aprobaciones exitosas',async()=>{
 const ui=await setup();try{
  await ui.openAdmin();ui.setError({code:'40001',message:'Cambió el perfil'});await ui.review('usuario2@example.invalid');await ui.click('Aprobar solicitud');await ui.click('Confirmar decisión');await until(()=>ui.body().includes('El usuario cambió durante la revisión'));
  assert.ok(!ui.body().includes('cambio confirmado'));assert.equal(ui.rpcCalls.length,1);assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
test('al perder acceso se retiran el módulo y los datos al revalidar',async()=>{
 const ui=await setup();try{
  await ui.openAdmin();ui.suspend();ui.advanceTime(30000);ui.w.dispatchEvent(new ui.w.Event('focus'));await until(()=>ui.body().includes('Acceso desactivado'));
  assert.equal(ui.w.document.querySelector('.app-shell'),null);assert.equal(ui.findButton('Administración de usuarios'),undefined);assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
test('sin migración el módulo falla cerrado y no vuelve a la actualización directa',async()=>{
 const ui=await setup();try{
  await ui.openAdmin();ui.setListError({code:'PGRST202',message:'Function not found'});await ui.click('Actualizar');await until(()=>ui.body().includes('la migración SQL local aún debe revisarse'));
  assert.equal(ui.rpcCalls.length,0);assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
test('Actividad reciente combina departamento y sección sin ampliar los permisos',async()=>{
 const extraProfiles=[{...createProfile(6),department_id:departmentTwo.id,section_id:sectionTwo.id},{...createProfile(7),section_id:sectionThree.id}];
 const records=[activityRecord('activity-a',id(1),department.id,'Actividad área A sección A'),activityRecord('activity-b',id(7),department.id,'Actividad área A sección C'),activityRecord('activity-c',id(6),departmentTwo.id,'Actividad área B sección B')];
 const ui=await setup('admin','approved',false,true,{departments:[department,departmentTwo],sections:[section,sectionTwo,sectionThree],extraProfiles,records});try{
  await ui.fill('Periodo','todo');
  assert.ok(ui.body().includes('Actividad área A sección A'));assert.ok(ui.body().includes('Actividad área A sección C'));assert.ok(ui.body().includes('Actividad área B sección B'));
  await ui.fill('Departamento',departmentTwo.id);
  assert.ok(ui.body().includes('Actividad área B sección B'));assert.ok(!ui.body().includes('Actividad área A sección A'));assert.ok(!ui.body().includes('Actividad área A sección C'));
  const sectionSelect=ui.w.document.querySelector('select[aria-label="Sección"]');assert.ok([...sectionSelect.options].some(option=>option.value===sectionTwo.id));assert.ok(![...sectionSelect.options].some(option=>option.value===sectionThree.id));
  await ui.fill('Sección',sectionTwo.id);assert.ok(ui.body().includes('Actividad área B sección B'));assert.equal([...ui.w.document.querySelectorAll('.record-tile')].length,1);
  await ui.fill('Departamento','');await ui.fill('Sección',sectionThree.id);assert.ok(ui.body().includes('Actividad área A sección C'));assert.ok(!ui.body().includes('Actividad área B sección B'));
  await ui.fill('Buscar','área A sección C');assert.ok(ui.body().includes('Actividad área A sección C'));assert.ok(!ui.body().includes('Actividad área A sección A'));assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
 const limited=await setup('supervisor','approved',false,true,{departments:[department,departmentTwo],sections:[section,sectionTwo,sectionThree],extraProfiles,records});try{
  await limited.fill('Periodo','todo');
  const departmentSelect=limited.w.document.querySelector('select[aria-label="Departamento"]'),sectionSelect=limited.w.document.querySelector('select[aria-label="Sección"]');
  assert.ok([...departmentSelect.options].some(option=>option.value===department.id));assert.ok(![...departmentSelect.options].some(option=>option.value===departmentTwo.id));
  assert.ok([...sectionSelect.options].some(option=>option.value===sectionThree.id));assert.ok(![...sectionSelect.options].some(option=>option.value===sectionTwo.id));
  assert.ok(limited.body().includes('Actividad área A sección A'));assert.ok(!limited.body().includes('Actividad área B sección B'));assert.deepEqual(limited.errors,[]);
 }finally{limited.close()}
});

test('Inicio resume jornadas, registros y borradores por supervisor con filtros compartidos',async()=>{
 const extraProfiles=[{...createProfile(6),department_id:departmentTwo.id,section_id:sectionTwo.id},createProfile(7)];
 const rows=[{...activityRecord('a',id(3),department.id,'Actividad A'),kind:'tareo',status:'borrador'},{...activityRecord('b',id(3),department.id,'Actividad B'),kind:'tareo',status:'borrador'},activityRecord('c',id(3),department.id,'Salida C'),{...activityRecord('d',id(6),departmentTwo.id,'Acompañamiento D'),kind:'acompanamiento'}];
 const ui=await setup('admin','approved',false,true,{departments:[department,departmentTwo],sections:[section,sectionTwo],extraProfiles,records:rows});
 try{
  await ui.fill('Periodo','todo');
  const panel=ui.w.document.querySelector('[aria-label="Seguimiento por supervisor"]');
  assert.ok(panel);
  assert.ok(ui.w.document.querySelector('.workspace.tracking-dashboard'));
  const findRow=n=>[...panel.querySelectorAll('tbody tr')].find(r=>r.textContent.includes('Usuario sintético '+n));
  assert.deepEqual([...findRow(3).querySelectorAll('td')].slice(1,8).map(t=>t.textContent),['1','1','0','1','1','0','0']);
  assert.equal(panel.querySelectorAll('table').length,1);
  assert.ok(panel.querySelector('.tracking-summary'));
  assert.deepEqual([...findRow(3).querySelectorAll('.tracking-metric')].map(t=>t.dataset.label),['Tareo','Salidas','Acomp.','Borradores','Por revisar','Observados','Aprobados']);
  assert.ok(findRow(3).querySelector('.tracking-borrador.has-value'));
  assert.ok(findRow(3).querySelector('.tracking-person small'));
  assert.equal(ui.w.document.querySelectorAll('.tracking-home .tracking-filter select').length,5);
  assert.deepEqual([...findRow(7).querySelectorAll('td')].slice(1,8).map(t=>t.textContent),['0','0','0','0','0','0','0']);
  assert.equal(findRow(2),undefined);
  await ui.fill('Departamento',departmentTwo.id);
  assert.equal(findRow(3),undefined);assert.ok(findRow(6));
  await ui.fill('Departamento','');await ui.fill('Supervisor',id(3));
  assert.equal(findRow(6),undefined);assert.ok(findRow(3));
  assert.equal(ui.w.document.querySelectorAll('.rows-desktop tbody tr').length,2);
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
 const assistant=await setup('asistente_operativo','approved',false,true,{departments:[department,departmentTwo],sections:[section,sectionTwo],extraProfiles,records:rows});
 try{
  await assistant.fill('Periodo','todo');
  const panel=assistant.w.document.querySelector('[aria-label="Seguimiento por supervisor"]');
  assert.ok(panel);assert.ok(!panel.textContent.includes('Usuario sintético 6'));
  assert.ok(assistant.body().includes('Solo lectura operativa'));
  const row=[...assistant.w.document.querySelectorAll('.rows-desktop tbody tr')].find(r=>r.textContent.includes('Salida C'));row.click();
  await until(()=>assistant.w.document.querySelector('[aria-label="Editar registro"]'));
  assert.equal(assistant.w.document.querySelector('.review-actions'),null);
  assert.equal(assistant.w.document.querySelector('.editor-save-actions'),null);
  assert.deepEqual(assistant.errors,[]);
 }finally{assistant.close()}
 const supervisor=await setup('supervisor','approved');
 try{assert.equal(supervisor.w.document.querySelector('[aria-label="Seguimiento por supervisor"]'),null);assert.equal(supervisor.w.document.querySelector('.workspace.tracking-dashboard'),null)}finally{supervisor.close()}
});

test('supervisor puede filtrar por estado en Inicio sin ampliar sus registros autorizados',async()=>{
 const rows=[
  {...activityRecord('supervisor-draft',id(1),department.id,'Tareo borrador'),kind:'tareo',status:'borrador',work_date:'2026-11-10',jornada_date:'2026-11-10'},
  {...activityRecord('supervisor-sent',id(1),department.id,'Salida enviada'),kind:'salida',status:'enviado',work_date:'2026-11-11'},
  {...activityRecord('supervisor-observed',id(1),department.id,'Acompañamiento observado'),kind:'acompanamiento',status:'observado',work_date:'2026-11-12'},
  {...activityRecord('supervisor-approved',id(1),department.id,'Tareo aprobado'),kind:'tareo',status:'aprobado',work_date:'2026-11-13',jornada_date:'2026-11-13'},
  {...activityRecord('supervisor-mixed-a',id(1),department.id,'Actividad mixta buscable'),kind:'tareo',status:'borrador',work_date:'2026-11-14',jornada_date:'2026-11-14'},
  {...activityRecord('supervisor-mixed-b',id(1),department.id,'Otra actividad de jornada'),kind:'tareo',status:'enviado',work_date:'2026-11-14',jornada_date:'2026-11-14'},
  {...activityRecord('outside-department',id(1),departmentTwo.id,'Registro de otra área'),kind:'acompanamiento',status:'aprobado',work_date:'2026-11-15'}
 ];
 const ui=await setup('supervisor','approved',false,true,{records:rows});
 try{
  await ui.fill('Periodo','todo');
  const tableRows=()=>[...ui.w.document.querySelectorAll('.rows-desktop tbody tr')];
  const state=()=>tableRows().map(row=>row.querySelector('.status').textContent);
  const statusSelect=ui.w.document.querySelector('select[aria-label="Estado"]');
  assert.ok(statusSelect,'El supervisor debe ver el filtro Estado en Inicio');
  assert.equal(statusSelect.value,'');
  assert.equal(tableRows().length,5);
  assert.ok(!ui.body().includes('Registro de otra área'));
  assert.equal(ui.w.document.querySelector('select[aria-label="Supervisor"]'),null);
  assert.equal(ui.w.document.querySelector('.supervisor-tracking'),null);
  for(const [value,label] of [['borrador','Borrador'],['enviado','Enviado'],['observado','Observado'],['aprobado','Aprobado'],['mixed','Estados mixtos']]){
   await ui.fill('Estado',value);
   assert.deepEqual(state(),[label]);
  }
  await ui.fill('Buscar','Actividad mixta buscable');
  assert.deepEqual(state(),['Estados mixtos']);
  await ui.fill('Estado','borrador');
  assert.equal(tableRows().length,0);
  assert.ok(ui.body().includes('Sin registros para el estado seleccionado'));
  await ui.fill('Buscar','');await ui.fill('Estado','');
  assert.equal(tableRows().length,5);
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('Inicio filtra estados después de agrupar jornadas y conserva los filtros combinados',async()=>{
 const extraProfiles=[{...createProfile(6),department_id:departmentTwo.id,section_id:sectionTwo.id},createProfile(7)];
 const rows=[
  {...activityRecord('mixed-a',id(3),department.id,'Actividad mixta buscable'),kind:'tareo',status:'borrador'},
  {...activityRecord('mixed-b',id(3),department.id,'Otra actividad'),kind:'tareo',status:'enviado'},
  {...activityRecord('draft',id(3),department.id,'Borrador individual'),kind:'acompanamiento',status:'borrador'},
  {...activityRecord('sent',id(3),department.id,'Salida enviada'),status:'enviado'},
  {...activityRecord('observed',id(6),departmentTwo.id,'Salida observada'),status:'observado'},
  {...activityRecord('approved',id(6),departmentTwo.id,'Tareo aprobado'),kind:'tareo',status:'aprobado'}
 ];
 const ui=await setup('admin','approved',false,true,{departments:[department,departmentTwo],sections:[section,sectionTwo],extraProfiles,records:rows});
 try{
  await ui.fill('Periodo','todo');
  const tableRows=()=>[...ui.w.document.querySelectorAll('.rows-desktop tbody tr')];
  const supervisors=()=>[...ui.w.document.querySelectorAll('.tracking-table tbody tr')];
  const state=()=>tableRows().map(row=>row.querySelector('.status').textContent);
  const stats=()=>[...ui.w.document.querySelectorAll('.stats .stat strong')].map(e=>e.textContent);
  assert.equal(tableRows().length,5);
  assert.ok(supervisors().some(r=>r.textContent.includes('Usuario sintético 7')));
  for(const [value,label,owner] of [['borrador','Borrador',3],['enviado','Enviado',3],['observado','Observado',6],['aprobado','Aprobado',6],['mixed','Estados mixtos',3]]){
   await ui.fill('Estado',value);
   assert.deepEqual(state(),[label]);
   assert.equal(stats()[0],'1');
   assert.equal(supervisors().length,1);
   assert.ok(supervisors()[0].textContent.includes('Usuario sintético '+owner));
   if(value==='mixed')assert.equal(stats()[4],'0');
  }
  await ui.fill('Buscar','Actividad mixta buscable');assert.deepEqual(state(),['Estados mixtos']);
  await ui.fill('Estado','borrador');assert.equal(tableRows().length,0);assert.equal(supervisors().length,0);
  await ui.fill('Buscar','');await ui.fill('Departamento',departmentTwo.id);
  assert.equal(tableRows().length,0);
  await ui.fill('Estado','aprobado');assert.deepEqual(state(),['Aprobado']);
  await ui.fill('Departamento','');await ui.fill('Estado','');
  assert.equal(tableRows().length,5);
  assert.ok(supervisors().some(r=>r.textContent.includes('Usuario sintético 7')));
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('Tareo, Salidas y Acompañamiento filtran estados sin alterar jornadas ni permisos',async()=>{
 const modules=[['Tareo diario','tareo'],['Salidas','salida'],['Acompañamiento','acompanamiento']];
 const statuses=[['borrador','Borrador'],['enviado','Enviado'],['observado','Observado'],['aprobado','Aprobado']];
 const records=modules.flatMap(([,kind])=>[
  ...statuses.map(([status],i)=>({...activityRecord(kind+'-'+status,id(3),department.id,kind+' '+status),kind,status,work_date:'2026-11-'+(10+i)})),
  {...activityRecord(kind+'-externo',id(6),departmentTwo.id,'Registro de otra área'),kind,status:'aprobado'},
  ...(kind==='acompanamiento'?[]:['borrador','enviado'].map((status,i)=>({...activityRecord(kind+'-mixto-'+i,id(3),department.id,i?'Otra actividad':'Actividad mixta buscable'),kind,status,work_date:'2026-11-14'})))
 ]);
 const extraProfiles=[{...createProfile(6),department_id:departmentTwo.id,section_id:sectionTwo.id}];
 const options={departments:[department,departmentTwo],sections:[section,sectionTwo],extraProfiles,records};
 const ui=await setup('admin','approved',false,true,options);
 try{
  const rows=()=>[...ui.w.document.querySelectorAll('.rows-desktop tbody tr')];
  const state=()=>rows().map(r=>r.querySelector('.status').textContent);
  const select=()=>ui.w.document.querySelector('.filters select[aria-label="Estado"]');
  await ui.fill('Periodo','todo');
  for(const [name,kind] of modules){
   await ui.click(name);
   assert.equal(select().value,'');
   assert.equal(rows().length,kind==='acompanamiento'?5:6);
   await ui.fill('Departamento',department.id);
   for(const [value,label] of statuses){
    await ui.fill('Estado',value);assert.deepEqual(state(),[label]);
    assert.deepEqual([...ui.w.document.querySelectorAll('.rows-mobile .status')].map(x=>x.textContent),[label]);
   }
   assert.equal([...select().options].some(o=>o.value==='mixed'),kind!=='acompanamiento');
   if(kind!=='acompanamiento'){
    await ui.fill('Estado','mixed');assert.deepEqual(state(),['Estados mixtos']);
    await ui.fill('Buscar','Actividad mixta buscable');assert.deepEqual(state(),['Estados mixtos']);
    await ui.fill('Estado','borrador');assert.equal(rows().length,0);
    assert.ok(ui.body().includes('Sin registros para el estado seleccionado'));
    await ui.fill('Buscar','');
   }
   await ui.fill('Estado','');assert.equal(rows().length,kind==='acompanamiento'?4:5);
   await ui.fill('Departamento','');await ui.fill('Estado','observado');
  }
  await ui.click('Reportes');assert.equal(select(),null);assert.equal(rows().length,17);
  await ui.click('Inicio');assert.equal(select().value,'');
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
 const supervisor=await setup('supervisor','approved',false,true,options);
 try{
  for(const [name] of modules){
   await supervisor.click(name);await supervisor.fill('Periodo','todo');await supervisor.fill('Estado','aprobado');
   const rows=[...supervisor.w.document.querySelectorAll('.rows-desktop tbody tr')];
   assert.equal(rows.length,1);assert.ok(!rows[0].textContent.includes('Registro de otra área'));
  }
  assert.deepEqual(supervisor.errors,[]);
 }finally{supervisor.close()}
});

test('Inicio conserva registros antiguos tras superar 1000 filas y refleja una aprobación remota',async()=>{
 const older={...activityRecord('old-salida',id(3),department.id,'Salida antigua visible'),created_at:'2026-11-01T09:00:00Z',updated_at:'2026-11-01T09:00:00Z',status:'observado'};
 const records=[older,...Array.from({length:1001},(_,i)=>({...activityRecord(id(5000+i),id(1),department.id,'Actividad reciente de otro usuario'),kind:'tareo'}))];
 const ui=await setup('admin','approved',false,true,{records});
 try{
  await ui.fill('Periodo','todo');
  await ui.fill('Supervisor',id(3));
  const row=()=>[...ui.w.document.querySelectorAll('.tracking-table tbody tr')].find(r=>r.textContent.includes('Usuario sintético 3'));
  const metric=label=>row()?.querySelector('[data-label="'+label+'"]')?.textContent;
  assert.equal(metric('Salidas'),'1');assert.equal(metric('Observados'),'1');
  assert.ok(ui.body().includes('Salida antigua visible'));
  const previousReads=ui.calls.filter(table=>table==='work_records').length;
  assert.ok(previousReads>=4,'Debe completar todas las páginas');
  ui.advanceTime(30000);ui.w.dispatchEvent(new ui.w.Event('focus'));await pause();
  assert.equal(ui.calls.filter(table=>table==='work_records').length,previousReads,'No debe consultar registros cada 30 segundos');
  older.status='aprobado';older.updated_at='2026-12-14T16:00:00Z';
  ui.advanceTime(90000);ui.w.dispatchEvent(new ui.w.Event('focus'));
  await until(()=>metric('Aprobados')==='1','aprobación remota');
  assert.equal(metric('Observados'),'0');assert.equal(metric('Salidas'),'1');assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('Inicio conserva secciones y filtros después de actualizar usuarios desde Administración',async()=>{
 const extraProfiles=[{...createProfile(6),section_id:sectionThree.id},{...createProfile(7),section_id:null},{...createProfile(8),section_id:id(999)}];
 const ui=await setup('admin','approved',false,true,{sections:[section,sectionThree],extraProfiles});
 try{
  const row=n=>[...ui.w.document.querySelectorAll('.tracking-table tbody tr')].find(r=>r.textContent.includes('Usuario sintético '+n));
  const sectionLabel=n=>row(n).querySelectorAll('.tracking-person small')[1].textContent;
  assert.equal(sectionLabel(3),section.name);
  await ui.openAdmin();
  await ui.click('Actualizar');
  await until(()=>ui.body().includes('1 solicitudes pendientes'));
  await ui.click('Inicio');
  assert.equal(sectionLabel(3),section.name);
  assert.equal(sectionLabel(6),sectionThree.name);
  assert.equal(sectionLabel(7),'Sin sección');
  assert.equal(sectionLabel(8),'Sección no disponible');
  const filter=ui.w.document.querySelector('select[aria-label="Sección"]');
  assert.ok([...filter.options].some(option=>option.value===sectionThree.id&&option.textContent===sectionThree.name));
  await ui.fill('Sección',sectionThree.id);
  assert.ok(row(6));assert.equal(row(3),undefined);
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('desarrollo conserva la demo y el tareo operativo sin llamadas al backend',async()=>{
 const ui=await setup('supervisor','approved',true,false);try{
  await ui.click('Supervisor');await until(()=>ui.body().includes('VISTA DEMO'));await ui.click('Tareo diario');
  const period=ui.w.document.querySelector('.date-wrap input');Object.getOwnPropertyDescriptor(ui.w.HTMLInputElement.prototype,'value').set.call(period,'2025-03-10');period.dispatchEvent(new ui.w.Event('input',{bubbles:true}));await pause();
  await ui.click('Nuevo');
  await ui.fill('Fecha','2025-03-10');await ui.fill('Inicio','09:00');await ui.fill('Fin','10:00');await ui.fill('Detalle de la tarea *','Tareo sintético de regresión');await ui.click('Guardar registro');await until(()=>ui.body().includes('Guardado en modo demostración'));
  assert.ok(ui.body().includes('Tareo sintético de regresión'));assert.equal(ui.calls.length,0);assert.equal(ui.rpcCalls.length,0);assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('Eliminar borrador exige marcar la casilla y confirmar de nuevo tras cancelar',async()=>{
 for(const [kind,module] of [['tareo','Tareo diario'],['salida','Salidas'],['acompanamiento','Acompañamiento']]){
  const item={...activityRecord('draft-'+kind,id(1),department.id,'Borrador propio'),kind,status:'borrador'};
  const ui=await setup('supervisor','approved',false,true,{records:[item]});
  try{
   await ui.click(module);await ui.fill('Periodo','todo');
   ui.w.document.querySelector('.rows-desktop tbody tr').click();
   await until(()=>ui.findButton('Eliminar borrador'),module);
   for(const cancel of [true,false]){
    await ui.click('Eliminar borrador');
    const dialog=ui.w.document.querySelector('.delete-confirm-dialog');
    const accept=dialog.querySelector('.delete-confirm-accept');
    assert.equal(accept.disabled,true);
    dialog.querySelector('input').click();await until(()=>!accept.disabled);
    assert.equal(ui.recordDeletionRpcCalls.length,0);
    if(cancel)await ui.click('Conservar registro');
    else{accept.click();accept.click();await until(()=>ui.recordDeletionRpcCalls.length===1)}
   }
   assert.equal(ui.recordDeletionRpcCalls[0].p_expected[item.id],item.updated_at);
  }finally{ui.close()}
 }
});

test('Calendario desplegable por supervisor respeta permisos y separa la búsqueda de actividad',async()=>{
 const extraProfiles=[createProfile(7),{...createProfile(6),section_id:sectionThree.id}];
 const ui=await setup('jefe','approved',false,true,{extraProfiles,sections:[section,sectionThree]});
 try{
  const doc=ui.w.document;
  const toggle=doc.querySelector('.sc-toggle');
  assert.equal(toggle.getAttribute('aria-expanded'),'false');
  assert.ok(!ui.calls.includes('read_goals360'));
  toggle.click();
  await until(()=>doc.querySelector('.sc-day'));
  assert.equal(toggle.getAttribute('aria-expanded'),'true');
  assert.equal(ui.calls.filter(c=>c==='read_goals360').length,1);
  await ui.fill('Buscar','actividad inexistente');
  await ui.fill('Estado','aprobado');
  await ui.fill('Módulo del calendario','acompanamiento');
  assert.equal(doc.querySelectorAll('.sc-day.gap').length,0);
  assert.equal(doc.querySelectorAll('.sc-person').length,2);
  assert.ok(!doc.querySelector('.sc-detail').textContent.includes('Usuario sintético 6'));
  await ui.fill('Buscar supervisor en el calendario','sintetico 7');
  assert.equal(doc.querySelectorAll('.sc-person').length,1);
  const month=doc.querySelector('.sc-nav strong').textContent;
  await ui.click('Mes anterior');
  await until(()=>doc.querySelector('.sc-day'));
  assert.notEqual(doc.querySelector('.sc-nav strong').textContent,month);
  doc.querySelector('.sc-day').click();await pause();
  assert.equal(doc.querySelector('.sc-day').getAttribute('aria-pressed'),'true');
  toggle.click();await pause();
  assert.equal(doc.querySelector('.sc-day'),null);assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('Una consulta de metas fallida no produce alertas de registros faltantes',async()=>{
 const ui=await setup('admin','approved',false,true,{goalError:true});
 try{
  const doc=ui.w.document;
  doc.querySelector('.sc-toggle').click();await until(()=>doc.querySelector('.sc [role=alert]'));
  assert.equal(doc.querySelectorAll('.sc-day.gap').length,0);
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});

test('Mi calendario muestra solo envíos propios y permite retomar una salida de la fecha elegida',async()=>{
 const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Lima'}).format(new Date());
 const records=[{...activityRecord('self',id(1),department.id,'Salida personal'),work_date:date,status:'borrador'},
  {...activityRecord('other',id(3),department.id,'Salida ajena'),work_date:date,status:'aprobado'},
  {...activityRecord('other-t',id(3),department.id,'Tareo ajeno'),work_date:date,kind:'tareo'}];
 const ui=await setup('supervisor','approved',false,true,{records});
 try{
  const doc=ui.w.document,box=doc.querySelector('.sc-self');
  assert.ok(box);assert.ok(!ui.calls.includes('read_goals360'));
  box.querySelector('.sc-toggle').click();await until(()=>box.querySelector('.sc-day'));
  assert.equal(box.querySelector('.sc-day[aria-pressed=true]').dataset.date,date);
  assert.ok(box.querySelector('.sc-line .borrador'));
  assert.ok(!box.querySelector('.sc-line .enviado,.sc-line .mixed,.sc-search'));
  assert.ok(box.querySelector('.sc-more button[aria-pressed=true]'));
  await ui.fill('Módulo de mis envíos','acompanamiento');
  assert.equal(box.querySelectorAll('.sc-more button').length,0);
  await ui.fill('Módulo de mis envíos','salida');
  await ui.click('Continuar Salidas');
  await until(()=>doc.querySelector('[aria-label="Editar registro"]'));
  assert.deepEqual(ui.errors,[]);
 }finally{ui.close()}
});
test('Mi calendario sin metas evita faltantes y queda reservado a supervisores',async()=>{
 for(const role of ['admin','jefe','asistente_operativo','supervisor']){
  const ui=await setup(role,'approved',false,true,{goalError:true});
  try{
   const box=ui.w.document.querySelector('.sc-self');
   if(role!=='supervisor'){assert.equal(box,null);continue}
   box.querySelector('.sc-toggle').click();await until(()=>box.querySelector('[role=alert]'));
   assert.equal(box.querySelectorAll('.gap.sc-day,.sc-line button').length,0);
   assert.deepEqual(ui.errors,[]);
  }finally{ui.close()}
 }
});

test('Dashboard V5.3 solo para administradores activos y aprobados, en escritorio y móvil',async()=>{
 for(const role of ['supervisor','jefe','asistente_operativo','admin']){
  const ui=await setup(role)
  try{
   const doc=ui.w.document
   const entry=scope=>[...doc.querySelectorAll(scope+' button')].find(b=>b.textContent==='Dashboard')
   assert.equal(Boolean(entry('.sidebar')),role==='admin')
   await ui.click('Más')
   assert.equal(Boolean(entry('.mobile-more')),role==='admin')
   if(role!=='admin')continue
   entry('.mobile-more').click()
   await until(()=>doc.querySelector('.d-bands'),'Dashboard')
   assert.ok(doc.querySelector('.d53').textContent.includes('Cumplimiento de supervisores'))
   assert.ok(!doc.querySelector('.table-card'))
   const press=async text=>{[...doc.querySelectorAll('.d53 button')].find(b=>b.textContent===text).click();await pause()}
   await press('Meta completa')
   assert.ok(doc.querySelector('.d-split section div').shadowRoot.querySelector('.plot'))
   await press('Prioridades')
   await press('Estado')
   for(const [tab,title] of [['Tareo','Tiempo promedio por jornada'],['Salidas','Tiempos de las cuadrillas'],['Acompañamiento','Incidencias y tiempos de visita']]){
    await press(tab)
    assert.equal(doc.querySelector('.d53 h1').textContent,title)
   }
   await ui.click('Inicio')
   assert.ok(!doc.querySelector('.d53'))
   assert.equal(ui.calls.filter(x=>x==='read_goals360').length,1)
   assert.deepEqual(ui.errors,[])
  }finally{ui.close()}
 }
})
test('Dashboard informa errores de metas y no muestra cifras parciales',async()=>{
 const ui=await setup('admin','approved',false,true,{goalError:true})
 try{
  await ui.click('Dashboard')
  await until(()=>ui.body().includes('No se pudieron consultar las metas'))
  assert.ok(!ui.w.document.querySelector('.d-card'))
  await ui.click('Reintentar')
  await until(()=>ui.calls.filter(x=>x==='read_goals360').length===2)
 }finally{ui.close()}
})
