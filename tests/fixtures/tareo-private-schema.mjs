import fs from 'node:fs/promises';

export const canonicalHelpers=['is_admin()','is_active()','is_manager_of(uuid)','touch_updated_at()','create_pending_profile()','prevent_unauthorized_record_change()'];

// Synthetic fixture ONLY: relocate the known historical LOCAL definitions by
// OID. These bodies are not a copy or verification of the hosted functions.
export async function installTareoPrivateSchema(db,{managerArgument='p_department'}={}){
 if(!/^[a-z_][a-z0-9_]*$/.test(managerArgument))throw new Error('Invalid fixture argument name');
 const initial=await fs.readFile(new URL('../../supabase/review/202611120001_initial_legacy_local.sql',import.meta.url),'utf8');
 await db.exec(initial.replace('create extension if not exists pgcrypto;','').replace(/\bp_department\b/g,managerArgument));
 await db.exec('create schema tareo_private;revoke all on schema tareo_private from public,anon,authenticated;grant usage on schema tareo_private to authenticated;');
 for(const signature of canonicalHelpers)await db.exec(`alter function public.${signature} set schema tareo_private`);
}
