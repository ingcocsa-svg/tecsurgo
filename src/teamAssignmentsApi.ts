import {supabase} from './supabase';

export type TeamAssignment={
 id:string;supervisor_id:string;chief_id:string;department_id:string;
 valid_from:string;valid_until:string|null;reason:string;verified_by:string;
 revision:number;created_at:string
};
export type TeamAssignmentAudit={
 id:number;assignment_id:string;actor_id:string|null;changed_at:string;
 before_data:Record<string,unknown>|null;after_data:Record<string,unknown>
};

function client(){
 if(!supabase)throw new Error('Supabase no está configurado.');
 return supabase;
}
function report(error:{message:string}|null){
 if(error)throw new Error(error.message);
}
export async function teamAssignmentAvailable(){
 if(!supabase)return false;
 const {data,error}=await supabase.rpc('team_assignment_status');
 if(error)return false;
 return data===1;
}
export async function listTeamAssignments():Promise<TeamAssignment[]>{
 const {data,error}=await client().from('team_assignments').select('*').order('created_at',{ascending:false});
 report(error);
 return (data||[]) as TeamAssignment[];
}
export async function listTeamAssignmentAudit():Promise<TeamAssignmentAudit[]>{
 const {data,error}=await client().rpc('admin_list_team_assignment_audit');
 report(error);
 return (data||[]) as TeamAssignmentAudit[];
}
export async function createTeamAssignment(supervisorId:string,chiefId:string,from:string,reason:string):Promise<TeamAssignment>{
 const {data,error}=await client().rpc('admin_create_team_assignment',{
  p_supervisor_id:supervisorId,p_chief_id:chiefId,p_valid_from:from,p_reason:reason
 });
 report(error);
 if(!data)throw new Error('El servidor no confirmó la asignación.');
 return data as TeamAssignment;
}
export async function closeTeamAssignment(assignment:TeamAssignment,until:string,reason:string):Promise<TeamAssignment>{
 const {data,error}=await client().rpc('admin_close_team_assignment',{
  p_assignment_id:assignment.id,p_expected_revision:assignment.revision,p_valid_until:until,p_reason:reason
 });
 report(error);
 if(!data)throw new Error('El servidor no confirmó el cierre.');
 return data as TeamAssignment;
}
