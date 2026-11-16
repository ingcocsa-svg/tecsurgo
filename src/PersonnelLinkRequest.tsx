import {userError} from './userMessages';
import {useEffect,useState} from 'react';
import {getMyPersonnelRequestStatus,getPersonnelPreview,submitPersonnelRequest} from './personnelApi';

export default function PersonnelLinkRequest({email}:{email:string|null}){
 const [available,setAvailable]=useState(true),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false);
 const [matchedName,setMatchedName]=useState(''),[status,setStatus]=useState<'none'|'pending'|'approved'|'rejected'>('none');
 const [code,setCode]=useState(''),[error,setError]=useState('');
 useEffect(()=>{let live=true;(async()=>{try{const current=await getMyPersonnelRequestStatus();if(!live)return;setStatus(current);if(current==='none'){const match=await getPersonnelPreview();if(live)setMatchedName(match.matched?match.official_name||'':'')}}catch{if(live)setAvailable(false)}finally{if(live)setLoading(false)}})();return()=>{live=false}},[]);
 async function submit(){if(saving)return;setSaving(true);setError('');try{await submitPersonnelRequest(code);setStatus('pending')}catch(e){setError(e instanceof Error?e.message:'No se pudo registrar la solicitud.')}finally{setSaving(false)}}
 if(loading)return <p role="status">Comprobando el padrón autorizado…</p>;
 if(!available)return <p className="hint">La vinculación con el padrón aún no está activada. Tu cuenta sigue pendiente.</p>;
 return <section className="personnel-request" aria-label="Vinculación de personal"><h3>Vincular identidad laboral</h3><p>Cuenta Google verificada: <strong>{email||'Sin correo disponible'}</strong></p>
  {status==='pending'?<p className="hint">Tu solicitud está pendiente de revisión administrativa. No tienes acceso operativo todavía.</p>:status==='approved'?<p className="hint">La vinculación fue aprobada. Actualiza tu estado de solicitud.</p>:status==='rejected'?<p className="hint">La solicitud fue rechazada. Contacta al administrador para revisar tu identidad.</p>:<>
   {matchedName?<p>La ficha asociada a tu correo indica: <strong>{matchedName}</strong>. Confirma que corresponde a tu identidad antes de solicitar la vinculación.</p>:<><p>Si tu correo no coincide con el padrón, puedes indicar tu código de personal. El código no concede acceso ni muestra datos de otras personas.</p><label className="field"><span>Código de personal (opcional)</span><input value={code} maxLength={32} autoComplete="off" onChange={e=>setCode(e.target.value.toUpperCase())}/></label></>}
   <button className="btn primary full" disabled={saving} onClick={()=>void submit()}>{saving?'Registrando…':'Solicitar vinculación'}</button>
  </>}{error&&<p role="alert" className="validation">{userError(error,'No se pudo registrar la solicitud. Inténtalo nuevamente.')}</p>}
 </section>;
}
