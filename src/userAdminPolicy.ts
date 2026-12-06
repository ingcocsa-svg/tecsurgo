import type {ApprovalStatus,Profile,Role,UserAction} from './types';

export const approvalLabels:Record<ApprovalStatus,string>={pending:'Pendiente',approved:'Activo',rejected:'Rechazado',disabled:'Desactivado'};
export const actionLabels:Record<UserAction,string>={approve:'Aprobar',reject:'Rechazar',update:'Guardar cambios',disable:'Desactivar'};
export function approvalStatus(profile:Profile):ApprovalStatus{
 return profile.approval_status||(profile.active?'approved':'pending');
}
export function canManageUsers(profile:Profile|null){return Boolean(profile?.active&&profile.role==='admin')}
export function validateUserAction(actor:Profile,target:Profile,action:UserAction,role:Role,department:string|null,reason:string){
 if(!canManageUsers(actor))return 'Solo un administrador activo puede gestionar usuarios.';
 if(actor.id===target.id)return 'No puedes modificar tu propio acceso desde este módulo.';
 if(target.role==='admin'&&role!=='admin')return 'Los administradores no se reasignan desde este módulo.';
 if(target.role!=='admin'&&role!=='supervisor'&&role!=='jefe'&&role!=='asistente_operativo')return 'Rol operativo no permitido.';
 if((action==='approve'||action==='update')&&target.role!=='admin'&&!department)return 'Selecciona un departamento.';
 if((action==='reject'||action==='disable')&&!reason.trim())return 'Indica el motivo de la decisión.';
 const status=approvalStatus(target);
 if(action==='reject'&&status!=='pending')return 'Solo puedes rechazar solicitudes pendientes.';
 if(action==='disable'&&status!=='approved')return 'La cuenta ya no está activa.';
 if(action==='approve'&&status==='approved')return 'La cuenta ya está aprobada.';
 if(action==='update'&&status!=='approved')return 'Aprueba la solicitud antes de cambiar sus permisos.';
 return null;
}

export function userAdministrationError(error:{code?:string;message?:string}){
 if(['PGRST202','PGRST205','42883','42703','42P01'].includes(error.code||''))return 'Administración pendiente de activar: la migración SQL local aún debe revisarse y aplicarse con autorización.';
 if(error.code==='42501'){
  const detail=error.message||'';
  if(detail.includes('Primero vincula una ficha autorizada del padrón'))return 'Esta cuenta no tiene una ficha vinculada al Padrón maestro. Vincúlala antes de aprobarla.';
  if(detail.includes('Rol, departamento o nombre no coinciden'))return 'Los datos de la cuenta no coinciden con su ficha oficial. Corrige el Padrón maestro antes de aprobar.';
  if(detail.includes('administrador activo')||detail.includes('Administrador activo')||detail.includes('Acceso administrativo revocado'))return 'Tu cuenta no tiene permisos administrativos activos. Actualiza tu sesión.';
  return 'Supabase bloqueó la operación por una regla de seguridad. Revisa la ficha del Padrón maestro o actualiza tu sesión.';
 }
 if(error.code==='40001')return 'El usuario cambió durante la revisión. Actualiza la lista y vuelve a intentarlo.';
 if(error.code==='23505')return 'El DNI ya está asignado a otra cuenta. Revisa los datos del usuario.';
 return error.message||'No se pudo completar la operación. Inténtalo de nuevo.';
}
