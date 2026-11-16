// Scheduled worker. Secrets are never returned to the browser or committed to GitHub.
const KINDS=['work_records','profiles','departments','catalog_items','record_audit'];
const PAGE=500;
async function getAll(env,table,cutoff){
 const rows=[]; let from=0;
 for(let p=0;p<200;p++){
  const url=new URL(`${env.SUPABASE_URL.replace(/\/$/,'')}/rest/v1/${table}`);
  url.searchParams.set('select','*');url.searchParams.set('order',table==='work_records'?'created_at.asc':table==='record_audit'?'changed_at.asc':'id.asc');
  if(table==='work_records')url.searchParams.set('updated_at',`gte.${cutoff}`);
  if(table==='record_audit')url.searchParams.set('changed_at',`gte.${cutoff}`);
  url.searchParams.set('limit',String(PAGE));url.searchParams.set('offset',String(from));
  const res=await fetch(url,{headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:`Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`}});
  if(!res.ok)throw new Error(`${table} REST ${res.status}: ${(await res.text()).slice(0,400)}`);
  const batch=await res.json();rows.push(...batch);if(batch.length<PAGE)return rows;from+=PAGE;
 }
 throw new Error(`Excedido límite de paginación: ${table}`);
}
async function backup(env){
 for(const key of ['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','GAS_BACKUP_URL','BACKUP_SHARED_SECRET'])if(!env[key])throw new Error(`Falta secreto ${key}`);
 const now=new Date();const since=new Date(now.getTime()-48*3600*1000).toISOString();
 const data={};for(const kind of KINDS)data[kind]=await getAll(env,kind,since);
 const date=now.toISOString().slice(0,10);
 // Apps Script backup endpoint - ONLY this server-to-server job can write; secret stays in Worker.
 const res=await fetch(env.GAS_BACKUP_URL,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify({secret:env.BACKUP_SHARED_SECRET,date,window_since:since,schema_version:'20261112',data})});
 if(!res.ok)throw new Error(`Apps Script backup HTTP ${res.status}`);
 const text=await res.text();if(!text.includes('"ok":true'))throw new Error(`Backup sin confirmación: ${text.slice(0,200)}`);
 console.log('Tareo360 backup OK',date,Object.fromEntries(Object.entries(data).map(([k,v])=>[k,v.length])));
}
// Deliberately inactive in source until a recoverable backup is proven.
// This local change does not alter any already deployed Worker.
export default {async scheduled(){console.warn('Tareo360: respaldo parcial deshabilitado; revisar procedimiento recuperable.');},async fetch(request){return new Response('Tareo360: respaldo parcial deshabilitado.',{status:request.method==='GET'?200:405});}};
