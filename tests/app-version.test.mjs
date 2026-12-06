import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import ts from 'typescript';

async function helpers(){
 const source=await fs.readFile('src/appVersion.ts','utf8');
 const output=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
 return import(`data:text/javascript;base64,${Buffer.from(output).toString('base64')}`);
}

test('solo identifica como obsoleta una compilación con SHA válido diferente',async()=>{
 const {isAppBuildOutdated}=await helpers();
 const oldBuild='a'.repeat(40),newBuild='b'.repeat(40);
 assert.equal(isAppBuildOutdated(oldBuild,newBuild),true);
 assert.equal(isAppBuildOutdated(oldBuild,oldBuild),false);
 assert.equal(isAppBuildOutdated('local',newBuild),false);
 assert.equal(isAppBuildOutdated(oldBuild,null),false);
 assert.equal(isAppBuildOutdated(oldBuild,'invalid'),false);
});

test('consulta el manifiesto de Cloudflare sin caché y lee el commit publicado',async()=>{
 const {fetchLatestAppBuild,APP_VERSION_CHECK_INTERVAL_MS}=await helpers();
 const commit='c'.repeat(40);let request;
 const latest=await fetchLatestAppBuild(async(url,options)=>{
  request={url,options};
  return {ok:true,json:async()=>({git_commit:commit})};
 });
 assert.equal(latest,commit);
 assert.equal(request.url,'/build-info.json');
 assert.equal(request.options.cache,'no-store');
 assert.equal(request.options.headers['Cache-Control'],'no-cache');
 assert.equal(APP_VERSION_CHECK_INTERVAL_MS,15*60*1000);
});

test('una respuesta sin SHA válida no fuerza una actualización y los errores HTTP se detectan',async()=>{
 const {fetchLatestAppBuild}=await helpers();
 assert.equal(await fetchLatestAppBuild(async()=>({ok:true,json:async()=>({git_commit:null})})),null);
 await assert.rejects(fetchLatestAppBuild(async()=>({ok:false,status:503})),/versión publicada/);
});

test('Cloudflare no almacena el HTML ni el manifiesto de versión y puede cachear assets con hash',async()=>{
 const headers=await fs.readFile('public/_headers','utf8');
 assert.match(headers,/^\/\n[ \t]+Cache-Control: no-store$/m);
 assert.match(headers,/^\/index\.html\n[ \t]+Cache-Control: no-store$/m);
 assert.match(headers,/^\/build-info\.json\n[ \t]+Cache-Control: no-store$/m);
 assert.match(headers,/^\/assets\/\*\n[ \t]+Cache-Control: public, max-age=31536000, immutable$/m);
});
