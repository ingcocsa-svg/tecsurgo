export const APP_VERSION_CHECK_INTERVAL_MS=15*60*1000;
export const APP_VERSION_RETRY_INTERVAL_MS=60*1000;

const COMMIT_SHA=/^[a-f0-9]{40}$/i;

export function isAppBuildOutdated(currentBuild:string,latestBuild:string|null|undefined){
 if(!COMMIT_SHA.test(currentBuild)||!latestBuild||!COMMIT_SHA.test(latestBuild))return false;
 return currentBuild.toLowerCase()!==latestBuild.toLowerCase();
}

export async function fetchLatestAppBuild(fetcher:typeof fetch=fetch):Promise<string|null>{
 const response=await fetcher('/build-info.json',{method:'GET',cache:'no-store',headers:{Accept:'application/json','Cache-Control':'no-cache'}});
 if(!response.ok)throw new Error('No se pudo consultar la versión publicada.');
 const info=await response.json() as {git_commit?:unknown};
 return typeof info.git_commit==='string'&&COMMIT_SHA.test(info.git_commit)?info.git_commit:null;
}
