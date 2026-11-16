import {createClient} from '@supabase/supabase-js';
const url=import.meta.env.VITE_SUPABASE_URL||'';
const key=import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY||'';
let anonKey=false;
try{anonKey=JSON.parse(atob((key.split('.')[1]||'').replace(/-/g,'+').replace(/_/g,'/'))).role==='anon'}catch{}
export const configured=Boolean(url==='https://lzinqccixnlxjyghozyf.supabase.co'&&(key.startsWith('sb_publishable_')||anonKey)&&!key.includes('TU_CLAVE'));
export const supabase=configured?createClient(url,key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}}):null;
