import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

function sourceFingerprint(){
 const hash=createHash('sha256');
 function add(path:string){
  hash.update(path+'\0');
  if(path==='src'||path==='public'||path.startsWith('src/')||path.startsWith('public/')){
   try{const entries=readdirSync(path,{withFileTypes:true});for(const entry of entries.sort((a,b)=>a.name.localeCompare(b.name,'en')))if(entry.isDirectory()||entry.isFile())add(`${path}/${entry.name}`);return}catch{}
  }
  hash.update(readFileSync(path));
 }
 for(const path of ['src','public','index.html','package.json','package-lock.json','tsconfig.json','vite.config.ts'])add(path);
 return hash.digest('hex');
}

// VITE_ values are public: stop before building if backend credentials are supplied.
export default defineConfig(({mode,command})=>{
 const env=loadEnv(mode,process.cwd(),'VITE_');
 for(const [name,value] of Object.entries(env)){
  let privilegedJwt=false;
  if(value.startsWith('eyJ')){
   try{privilegedJwt=JSON.parse(Buffer.from(value.split('.')[1]||'','base64url').toString()).role==='service_role'}catch{}
  }
  if(/secret|password|private|service_role|token/i.test(name)||value.includes('sb_secret_')||value.includes('PRIVATE KEY-----')||privilegedJwt){
   throw new Error(`Variable pública no permitida: ${name}. Las credenciales backend no pueden usar VITE_.`);
  }
 }
 if(command==='build'){
  const url=env.VITE_SUPABASE_URL,key=env.VITE_SUPABASE_PUBLISHABLE_KEY||'';let anon=false;
  try{anon=JSON.parse(Buffer.from(key.split('.')[1]||'','base64url').toString()).role==='anon'}catch{}
  if(url!=='https://lzinqccixnlxjyghozyf.supabase.co'||!(key.startsWith('sb_publishable_')||anon)||key.includes('TU_CLAVE'))throw new Error('Configura VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY públicas del proyecto Tareo360 antes de compilar.');
 }
 const sourceSha=sourceFingerprint();let commit=process.env.CF_PAGES_COMMIT_SHA||null;let dirty=true;
 try{commit=commit||execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8',windowsHide:true}).trim();dirty=Boolean(execFileSync('git',['status','--porcelain'],{encoding:'utf8',windowsHide:true}).trim())}catch{}
 return {define:{__APP_BUILD_VERSION__:JSON.stringify(commit||'local')},plugins:[react(),{name:'tareo360-build-info',generateBundle(){this.emitFile({type:'asset',fileName:'build-info.json',source:JSON.stringify({source_sha256:sourceSha,git_commit:commit,working_tree_dirty:dirty,project_ref:'lzinqccixnlxjyghozyf',mode},null,2)})}}],build:{outDir:'dist'}};
});
