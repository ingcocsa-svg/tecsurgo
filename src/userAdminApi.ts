import {supabase} from './supabase';
import type {Profile,Role,UserAction,UserApprovalAudit} from './types';
import {userAdministrationError} from './userAdminPolicy';

export async function listManagedUsers():Promise<Profile[]>{
 if(!supabase)throw new Error('Supabase no está configurado.');
 const all:Profile[]=[];
 for(let from=0;;from+=500){
  const {data,error}=await supabase.rpc('admin_list_users').range(from,from+499);
  if(error)throw new Error(userAdministrationError(error));
  all.push(...(data||[]) as Profile[]);
  if(!data||data.length<500)return all;
 }
}
export async function listUserHistory(targetId:string,from=0):Promise<UserApprovalAudit[]>{
 if(!supabase)throw new Error('Supabase no está configurado.');
 const {data,error}=await supabase.from('user_approval_audit').select('*').eq('target_id',targetId).order('changed_at',{ascending:false}).order('id',{ascending:false}).range(from,from+49);
 if(error)throw new Error(userAdministrationError(error));
 return (data||[]) as UserApprovalAudit[];
}
export async function manageUser(target:Profile,action:UserAction,role:Role,department:string|null,reason:string,fullName:string,dni:string):Promise<Profile>{
 if(!supabase)throw new Error('Supabase no está configurado.');
 if(target.revision===undefined)throw new Error('La migración de administración de usuarios todavía no está disponible.');
 const {data,error}=await supabase.rpc('admin_manage_user',{p_target_id:target.id,p_action:action,p_role:role,p_department_id:department,p_reason:reason.trim()||null,p_expected_revision:target.revision,p_full_name:fullName.trim(),p_dni:dni.trim()||null});
 if(error)throw new Error(userAdministrationError(error));
 const saved=Array.isArray(data)?data[0]:data;
 if(!saved)throw new Error('Supabase no confirmó el cambio. Actualiza la lista antes de volver a intentarlo.');
 return saved as Profile;
}
