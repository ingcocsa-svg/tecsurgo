export const ACCESS_POLL_INTERVAL=30000;
const MAX_ACCESS_COOLDOWN=5*60*1000;

export function isAccessPoolTimeout(error:unknown,status?:number){
 const value=error as {code?:string;status?:number}|null;
 return value?.code==='PGRST003'||status===504||value?.status===504;
}

export function accessCooldown(failures:number){
 return Math.min(ACCESS_POLL_INTERVAL*2**Math.max(0,failures-1),MAX_ACCESS_COOLDOWN);
}

export function canStartAccessCheck(now:number,lastCheck:number,retryAt:number,inFlight:boolean){
 return !inFlight&&now>=retryAt&&now-lastCheck>=ACCESS_POLL_INTERVAL;
}

export async function abortableRequest<T>(request:(signal:AbortSignal)=>PromiseLike<T>,milliseconds=15000):Promise<T>{
 const controller=new AbortController();let timedOut=false;
 const timer=globalThis.setTimeout(()=>{timedOut=true;controller.abort()},milliseconds);
 try{
  const result=await request(controller.signal);
  if(timedOut)throw new Error('La verificación está tardando demasiado. Comprueba tu conexión e inténtalo de nuevo.');
  return result;
 }catch(error){
  if(timedOut)throw new Error('La verificación está tardando demasiado. Comprueba tu conexión e inténtalo de nuevo.');
  throw error;
 }finally{globalThis.clearTimeout(timer)}
}
