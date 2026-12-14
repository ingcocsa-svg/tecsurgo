import {supabase} from './supabase';
import type {PersonnelInput} from './personnelImport';
import type {Role} from './types';

export type Personnel={id:string;section_id?:string|null;personnel_code:string;given_names:string;paternal_surname:string;maternal_surname:string|null;job_title:string;authorized_role:'jefe'|'supervisor'|'asistente_operativo';department_id:string;authorized_email:string|null;employment_status:'active'|'inactive';link_status:'unlinked'|'pending'|'linked';auth_user_id:string|null;revision:number;created_at:string;updated_at:string};
export type PersonnelRequest={id:string;auth_user_id:string;candidate_personnel_id:string|null;claimed_code:string|null;google_email:string;match_method:'email'|'code'|'manual';status:'pending'|'approved'|'rejected';created_at:string;reviewed_at:string|null;reviewed_by:string|null;review_reason:string|null};
export type PersonnelAudit={id:number;personnel_id:string|null;request_id:string|null;auth_user_id:string|null;actor_id:string|null;action:string;details:Record<string,unknown>;occurred_at:string};
const client=()=>{if(!supabase)throw new Error('Supabase no está configurado.');return supabase};
const message=(error:{code?:string;message:string})=>['PGRST202','PGRST205','42883','42P01'].includes(error.code||'')?'El padrón aún no está activado en Supabase.':error.message;

export async function personnelFeatureStatus(){const {data,error}=await client().rpc('personnel_feature_status');if(error)throw new Error(message(error));return data===true}
export async function listPersonnel(){const rows:Personnel[]=[];for(let from=0;;from+=500){const {data,error}=await client().from('personnel_directory').select('*').order('personnel_code').range(from,from+499);if(error)throw new Error(message(error));rows.push(...(data||[]) as Personnel[]);if(!data||data.length<500)return rows}}
export async function listPersonnelRequests(){const rows:PersonnelRequest[]=[];for(let from=0;;from+=500){const {data,error}=await client().from('personnel_link_requests').select('*').order('created_at',{ascending:false}).range(from,from+499);if(error)throw new Error(message(error));rows.push(...(data||[]) as PersonnelRequest[]);if(!data||data.length<500)return rows}}
export async function listPersonnelAudit(){const {data,error}=await client().from('personnel_link_audit').select('*').order('occurred_at',{ascending:false}).limit(50);if(error)throw new Error(message(error));return (data||[]) as PersonnelAudit[]}
export async function importPersonnel(rows:PersonnelInput[]){const {data,error}=await client().rpc('admin_import_personnel',{p_rows:rows});if(error)throw new Error(message(error));return data as {created:number;updated:number}}
export async function getPersonnelPreview(){const {data,error}=await client().rpc('personnel_match_preview');if(error)throw new Error(message(error));return data as {matched:boolean;official_name?:string}}
export async function getMyPersonnelRequestStatus(){const {data,error}=await client().rpc('personnel_my_request_status');if(error)throw new Error(message(error));return data as 'none'|'pending'|'approved'|'rejected'}
export async function submitPersonnelRequest(code:string){const {data,error}=await client().rpc('personnel_request_link',{p_code:code.trim()||null});if(error)throw new Error(message(error));return data as {status:'pending'}}
export async function preparePersonnelReview(targetId:string,expectedRevision:number){const {data,error}=await client().rpc('admin_prepare_personnel_review',{p_target_id:targetId,p_expected_revision:expectedRevision});if(error)throw new Error(message(error));return data as {id:string;google_email:string;status:'pending'}}
export async function updatePendingDni(targetId:string,expectedRevision:number,dni:string,reason:string){const {data,error}=await client().rpc('admin_update_pending_dni',{p_target_id:targetId,p_expected_revision:expectedRevision,p_dni:dni.trim()||null,p_reason:reason.trim()});if(error)throw new Error(message(error));return data as import('./types').Profile}
export async function createPersonnelForReview(row:PersonnelInput){const {data,error}=await client().rpc('admin_create_personnel_for_review',{p_data:row});if(error)throw new Error(message(error));return data as Personnel}
export async function releasePersonnelCandidate(requestId:string,reason:string){const {data,error}=await client().rpc('admin_release_personnel_candidate',{p_request_id:requestId,p_reason:reason.trim()});if(error)throw new Error(message(error));return data as {status:'pending';released_personnel_id:string}}
export async function reviewPersonnelRequest(requestId:string,personnelId:string|null,action:'approve'|'reject',reason:string,identityVerified:boolean){const {data,error}=await client().rpc('admin_review_personnel_request',{p_request_id:requestId,p_personnel_id:personnelId,p_action:action,p_reason:reason.trim(),p_identity_verified:identityVerified});if(error)throw new Error(message(error));return data as {status:string}}
export async function reopenPersonnelRequest(requestId:string,reason:string){const {data,error}=await client().rpc('admin_reopen_personnel_request',{p_request_id:requestId,p_reason:reason.trim()});if(error)throw new Error(message(error));return data as {status:'pending'}}
export async function correctPersonnel(person:Personnel,changes:PersonnelInput,reason:string){const {data,error}=await client().rpc('admin_correct_personnel',{p_id:person.id,p_expected_revision:person.revision,p_data:changes,p_reason:reason.trim()});if(error)throw new Error(message(error));return data as Personnel}

export async function saveUserPersonnelAtomic(args:{
 userId:string;profileRevision:number;personnelId:string|null;personnelRevision:number|null;personnelData:PersonnelInput;
 accountRole:Role;dni:string;reason:string;identityVerified:boolean;action:'save'|'approve';
}):Promise<{profile:import('./types').Profile;personnel:Personnel;recovered:boolean;createdPersonnel:boolean}>{
 const {data,error}=await client().rpc('admin_save_user_personnel_atomic',{
  p_auth_user_id:args.userId,p_expected_profile_revision:args.profileRevision,p_personnel_id:args.personnelId,
  p_expected_personnel_revision:args.personnelRevision,p_personnel_data:{...args.personnelData,account_role:args.accountRole},p_dni:args.dni.trim()||null,p_reason:args.reason.trim(),
  p_identity_verified:args.identityVerified,p_action:args.action
 });
 if(error)throw new Error(message(error));
 if(data?.status==='conflict')throw new Error(typeof data.message==='string'?data.message:'El usuario cambió durante la revisión; actualiza la lista.');
 if(!data?.profile||!data?.personnel)throw new Error('Supabase no confirmó la actualización integral del usuario.');
 return {profile:data.profile as import('./types').Profile,personnel:data.personnel as Personnel,recovered:Boolean(data.recovered),createdPersonnel:Boolean(data.created_personnel)};
}

export async function transferPersonnelAccount(args:{
 newUserId:string;newProfileRevision:number;oldUserId:string;oldProfileRevision:number;
 personnelId:string;personnelRevision:number;registrationRevision:number;dni:string;personnelCode:string;
 reason:string;identityVerified:boolean;
}):Promise<{status:'transferred';profile:import('./types').Profile;previous_profile:import('./types').Profile;personnel:Personnel}>{
 const {data,error}=await client().rpc('admin_transfer_personnel_account',{
  p_new_auth_user_id:args.newUserId,p_expected_new_profile_revision:args.newProfileRevision,
  p_old_auth_user_id:args.oldUserId,p_expected_old_profile_revision:args.oldProfileRevision,
  p_personnel_id:args.personnelId,p_expected_personnel_revision:args.personnelRevision,
  p_expected_registration_revision:args.registrationRevision,p_dni:args.dni.trim(),
  p_personnel_code:args.personnelCode.trim().toUpperCase(),p_reason:args.reason.trim(),
  p_identity_verified:args.identityVerified
 });
 if(error)throw new Error(message(error));
 if(data?.status!=='transferred'||!data.profile||!data.personnel)throw new Error('Supabase no confirmó la transferencia de la ficha.');
 return data as {status:'transferred';profile:import('./types').Profile;previous_profile:import('./types').Profile;personnel:Personnel};
}

export async function attachExistingPersonnel(personnelId:string,authUserId:string,reason:string,identityVerified:boolean){const {data,error}=await client().rpc('admin_attach_existing_personnel',{p_personnel_id:personnelId,p_auth_user_id:authUserId,p_reason:reason.trim(),p_identity_verified:identityVerified});if(error)throw new Error(message(error));return data as {status:string}}

/** Aprobación transaccional: conserva RLS, validación de Google y auditorías existentes. */
export async function approveRegistrationAtomic(args:{
 userId:string;profileRevision:number;registrationRevision:number;
 personnelId:string|null;personnelRevision:number|null;personnelData:PersonnelInput;
 dni:string;reason:string;identityConfirmed:boolean;
}){
 const {data,error}=await client().rpc('admin_approve_registration_atomic',{
  p_user:args.userId,
  p_expected_profile_revision:args.profileRevision,
  p_expected_registration_revision:args.registrationRevision,
  p_personnel_id:args.personnelId,
  p_expected_personnel_revision:args.personnelRevision,
  p_personnel_data:args.personnelData,
  p_dni:args.dni.trim()||null,
  p_reason:args.reason.trim(),
  p_identity_confirmed:args.identityConfirmed
 });
 if(error)throw new Error(message(error));
 if(!data||data.status!=='approved')throw new Error('Supabase no confirmó la aprobación. Actualiza la lista.');
 return data as {status:'approved';personnel_id:string;personnel_code:string;created_personnel:boolean;approved_user_id:string};
}

export type OrganizationalSection={id:string;department_id:string;name:string;active:boolean};
export async function organizationalSectionsAvailable(){
 if(!supabase)return false;
 const {data,error}=await client().rpc('organizational_sections_status');
 if(error)return false;
 return data===1;
}
export async function listOrganizationalSections():Promise<OrganizationalSection[]>{
 const {data,error}=await client().from('organizational_sections').select('id,department_id,name,active').order('name');
 if(error)throw new Error(message(error));
 return (data||[]) as OrganizationalSection[];
}
