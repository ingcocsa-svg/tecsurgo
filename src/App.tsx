import {createPortal} from 'react-dom';

const saveConfirmation=/^(Borrador guardado|Registro enviado a revisión|Salida (enviada a revisión|de jornada guardada)|\d+ actividades de la jornada (guardadas|enviadas))/;

function correctionTarget(form:Element,message:string){
 const row=message.match(/(?:^Actividad|desplazamiento|intervalo)\s+(\d+)/i);
 const scope=row?form.querySelectorAll('.journey-card')[Number(row[1])-1]:form;
 if(!scope)return;
 const rules:[RegExp,RegExp][]=[
  [/contratista y un SST/i,/^(Contratista|SST asociado)/],[/contratista y el capataz/i,/^(Contratista|Capataz)/],
  [/contratista/i,/^Contratista/],[/capataz|responsable de la cuadrilla/i,/^Capataz/],
  [/descripción/i,/^Descripción/],[/detalle del bloque/i,/^Detalle de la tarea/],
  [/actividad operativa|actividad del desplazamiento/i,/^Actividad operativa/],
  [/motivo del estado/i,/^Motivo del estado/],[/reprogramación|nueva fecha y hora/i,/^Nueva fecha/],
  [/retorno|salida de obra|llegada a base/i,/^(Salida de obra|Llegada a base)/],
  [/hora programada/i,/^Hora programada/],
  [/hora|inicio|fin del intervalo|salida y llegada|cruce|superponen/i,/^(Hora de (inicio|fin)|Salida de base|Llegada a obra)/],
  [/\bSST\b/i,/^(SST|Número SST)/],[/parámetro/i,/^Parámetro/],[/tipo válido/i,/^Tipo de registro/]
 ];
 const title=rules.find(([test])=>test.test(message))?.[1];
 if(!title)return;
 const fields=Array.from(scope.querySelectorAll('label.field'))
  .filter(label=>title.test(label.querySelector('span')?.textContent?.trim()||''))
  .map(label=>label.querySelector<HTMLInputElement|HTMLTextAreaElement|HTMLSelectElement>('input:not([type=hidden]),textarea,select'))
  .filter(field=>field && field.getClientRects().length && !field.matches(':disabled,[readonly]'));
 if(/contratista y un SST/i.test(message)){
  const missingContractor=!fields.some(field=>field?.closest('label')?.textContent?.startsWith('Contratista')&&field.value.trim());
  return fields.find(field=>field?.closest('label')?.textContent?.startsWith(missingContractor?'Contratista':'SST asociado')&&!field.value.trim());
 }
 return fields.find(field=>!field?.value.trim()||!field.validity.valid)||fields[0];
}

function RecordAlert({message,action,clear}:{message:string;action:string;clear:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [target,setTarget]=useState<HTMLElement|null>(null);
 const overlap=/cruce|superponen|solapa/i.test(message);
 const network=/failed to fetch|networkerror|load failed|network request failed/i.test(message);
 const detail=network?'No se pudo confirmar la operación. Comprueba tu conexión y revisa si el registro ya se guardó antes de volver a intentarlo.':message;
 useEffect(()=>{
  const box=dialog.current!;
  const form=box.closest('.drawer-content')?.querySelector('.record-fields');
  const field=form&&!network?correctionTarget(form,message):null;
  setTarget(field||null);
  box.showModal();
  if(!field)return ()=>box.close();
  const previous=field.getAttribute('aria-describedby');
  field.setAttribute('aria-describedby',[previous,'record-tip'].filter(Boolean).join(' '));
  field.setAttribute('aria-invalid','true');
  field.classList.add('record-invalid');
  field.addEventListener('input',clear);
  return ()=>{
   box.close();
   field.removeEventListener('input',clear);
   field.classList.remove('record-invalid');
   field.removeAttribute('aria-invalid');
   if(previous)field.setAttribute('aria-describedby',previous);
   else field.removeAttribute('aria-describedby');
  };
 },[message,network,clear]);
 function correct(){
  dialog.current?.close();
  if(target){
   target.focus({preventScroll:true});
   target.scrollIntoView({block:'center'});
  }else dialog.current?.parentElement?.scrollIntoView({block:'center'});
 }
 return <>
  <style>{`
   dialog.record-alert{position:fixed;inset:0;margin:auto;width:min(400px,calc(100vw - 32px));max-height:85dvh;overflow:auto;padding:22px;border:none;border-radius:18px;color:#102f50;background:white;box-shadow:0 14px 60px #061b3740;overflow-wrap:anywhere}
   .record-alert::backdrop{background:#071f39aa}
   .record-alert h2{font-size:19px;line-height:1.3;margin:10px 0}
   .record-alert p{font-size:16px;line-height:1.5;margin:0 0 20px;color:#263f57}
   .record-alert button.btn{width:100%;min-height:46px;font-size:16px}
   .record-fields .field .record-invalid{border:2px solid #b42318!important;outline-offset:2px;background:#fff8f7}
   .record-fields .field #record-tip{display:block;color:#a51d17;font-size:14px;line-height:1.4;font-weight:600}
  `}</style>
  <dialog ref={dialog} className="record-alert" role="alertdialog" aria-labelledby="record-title" aria-describedby="record-message" onCancel={event=>{event.preventDefault();correct()}}>
   <strong style={{color:overlap?'#914400':'#ab211b'}}>{overlap?'⚠ Cruce de horarios':'⚠ Atención'}</strong>
   <h2 id="record-title">{network?'Revisa tu conexión':action||'Revisa el registro'}</h2>
   <p id="record-message">{detail}</p>
   <button type="button" className="btn primary" onClick={correct}>{target?'Ir a corregir':'Entendido'}</button>
  </dialog>
  {target?.closest('label')&&createPortal(<small id="record-tip">{detail}</small>,target.closest('label')!)}
  {detail}
 </>
}

import SectionRanking,{AdminRanking} from './SectionRanking'
import Goals from './Goals'
import SupervisorCalendar,{PersonalCalendar} from './SupervisorCalendar'
import {Directory,ActivityDirectory,useDirectory} from './ActivityDirectory'
import {Component,lazy,Suspense,useEffect,useMemo,useRef,useState} from 'react';
import type {ReactNode} from 'react';
import type {Session} from '@supabase/supabase-js';
import {Activity,ChartSpline,BarChart3,CalendarDays,Check,ChevronRight,ClipboardList,Clock3,Cloud,Database,Download,FileSpreadsheet,LayoutDashboard,LogOut,Menu,Plus,RefreshCw,Settings2,ShieldCheck,Trash2,Truck,Users,X} from 'lucide-react';
import {buildReportWorkbook} from './reportExport';
import type {ReportExportMetadata,ReportExportSelection} from './reportExport';
import ReportExportCenter from './ReportExportCenter';
import {groupSalidaJourneys} from './salidaJourney';
import {buildMonthFilterOptions} from './monthFilter';
import {supabase,configured} from './supabase';
import {APP_VERSION_CHECK_INTERVAL_MS,APP_VERSION_RETRY_INTERVAL_MS,fetchLatestAppBuild,isAppBuildOutdated} from './appVersion';
import {ACCESS_POLL_INTERVAL,abortableRequest,accessCooldown,canStartAccessCheck,isAccessPoolTimeout} from './accessPolling';
import {readWorkRecords,workRecordsChanged,RECORD_REFRESH_INTERVAL} from './recordLoading';
import type {Catalog,Department,Kind,Profile,Report,Role,Status} from './types';
import {labels,roles} from './types';
import {blank,conflict,day,duration,emptyDisplacement,formatDuration,hhmm,salidaDisplacements} from './utils';
import UserAdministration from './UserAdministration';
import DepartmentAdministration from './DepartmentAdministration';
import PersonnelAdministration from './PersonnelAdministration';
import TeamAdministration from './TeamAdministration';
import ActivityImportPanel from './ActivityImportPanel';
import ImportDiagnostics from './ImportDiagnosticPanel';
import NewUserRegistration from './NewUserRegistration';
import {saveOperationalRecord,validateOperationalRecord,operationalDetailsEditable,operationalReviewAllowed} from './operationalRecords';
import {approvalLabels,approvalStatus} from './userAdminPolicy';
import OperationalModuleFields from './OperationalModuleFields';
import TareoJourneyFields from './TareoJourneyFields';
import OperationalRecordHeader from './OperationalRecordHeader';
import {assessActivity,editActivity,executionLabels,executionState,groupTareoJourneys,journeyActivities as groupJourneyActivities,mergeJourneyActivity,mergeTareoActivities,normalizeTareoReference,peruNow,prepareActivity,rebaseJourneyEndDate,reconcileTareoRevisionConflict,tareoActivityProblem,tareoJourneyDateProblem,tareoReferenceInfo} from './tareoExecution';
import {executionAvailable,isTareoRevisionConflict,listOwnerActivities,reviewJourney,saveJourney} from './tareoExecutionApi';

const Dashboard=lazy(()=>import('./dashboard/Dashboard'));
class DashboardBoundary extends Component<{children:ReactNode},{failed:boolean}>{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true}}
 render(){
  return this.state.failed?<section role="alert">No se pudo abrir Dashboard. <button className="btn light" onClick={()=>window.location.reload()}>Recargar aplicación</button></section>:this.props.children
 }
}
type View='dashboard'|'metas'|'inicio'|'tareo'|'salida'|'acompanamiento'|'reportes'|'catalogos'|'personas';
type RecordStatusFilter=Status|'mixed'|'';
const statusText:Record<Status,string>={borrador:'Borrador',enviado:'Enviado',aprobado:'Aprobado',observado:'Observado'};
const demoProfiles:Profile[]=[{id:'demo-supervisor',full_name:'Supervisor · DEMO',dni:null,department_id:'demo-dept',role:'supervisor',active:true,email:'demo@local.invalid'},{id:'demo-jefe',full_name:'Jefe de sección · DEMO',dni:null,department_id:'demo-dept',role:'jefe',active:true,email:'demo.jefe@local.invalid'},{id:'demo-assistant',full_name:'Asistente operativo · DEMO',dni:null,department_id:'demo-dept',role:'asistente_operativo',active:true,email:'demo.asistente@local.invalid'},{id:'demo-admin',full_name:'Administrador · DEMO',dni:null,department_id:null,role:'admin',active:true,email:'demo.admin@local.invalid'}];
const demoRecords:Report[]=[{id:'demo-1',owner_id:'demo-supervisor',department_id:'demo-dept',kind:'tareo',work_date:day(),status:'borrador',shift:'Noche 21:30 - 07:30',unit_name:'Emergencia Redes BT-MT',service_name:'Emergencia BT',sst:'DEMO-001',contractor:'',foreman:'',task_detail:'Coordinación de recursos y materiales',parameter:'C',start_time:'21:30',end_time:'22:30',duration_minutes:60,comments:'',crew:null,updated_at:new Date().toISOString(),created_at:new Date().toISOString()}];
const demoCatalog:Catalog[]=[{id:'a',kind:'actividad',name:'Supervisión efectiva en campo',department_id:null,active:true},{id:'b',kind:'actividad',name:'Traslado entre frentes',department_id:null,active:true},{id:'c',kind:'actividad',name:'Trabajo de oficina y coordinación',department_id:null,active:true},{id:'d',kind:'actividad',name:'Reuniones',department_id:null,active:true},{id:'e',kind:'unidad',name:'Emergencia Redes BT-MT',department_id:'demo-dept',active:true},{id:'f',kind:'contratista',name:'Contratista de prueba',department_id:null,active:true}];
const kindIcons:Record<Kind,typeof Clock3>={tareo:Clock3,salida:Truck,acompanamiento:Users};
function operationalFormSnapshot(editor:Partial<Report>|null,activities:Partial<Report>[],planningTasks:string[],reviewComment:string){return JSON.stringify({editor,activities,planningTasks,reviewComment})}
function referenceLabel(record:Report,departments:Department[]){return record.kind==='tareo'?tareoReferenceInfo(departments.find(item=>item.id===record.department_id)?.name).type:'SST'}
function IconButton({children,onClick,title}:{children:ReactNode;onClick:()=>void;title:string}){return <button className="icon-button" aria-label={title} title={title} onClick={onClick}>{children}</button>}
function Field({title,children,span}:{title:string;children:ReactNode;span?:boolean}){return <label className={'field '+(span?'wide':'')}><span>{title}</span>{children}</label>}
function normalizeCatalogName(value:string){return value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toLocaleLowerCase('es')}
type AccessState='initializing'|'signedOut'|'loadingProfile'|'active'|'pending'|'inactive'|'error';
function withTimeout<T>(work:PromiseLike<T>,milliseconds=15000):Promise<T>{return new Promise((resolve,reject)=>{const timer=window.setTimeout(()=>reject(new Error('La verificación está tardando demasiado. Comprueba tu conexión e inténtalo de nuevo.')),milliseconds);Promise.resolve(work).then(value=>{window.clearTimeout(timer);resolve(value)},reason=>{window.clearTimeout(timer);reject(reason)})})}

export default function App(){
 const [session,setSession]=useState<Session|null>(null),[demo,setDemo]=useState(false),[demoRole,setDemoRole]=useState<Role>('supervisor');
 const loadVersion=useRef(0),lastRecordsCheck=useRef(0);
 const loadInFlight=useRef(false),lastAccessCheck=useRef(0),accessRetryAt=useRef(0),accessFailures=useRef(0);
 const lastAuthUser=useRef<string|null>(null);
 const [attempt,setAttempt]=useState({id:0,title:''});
 const menuHistory=useRef(false);
 const [accessState,setAccessState]=useState<AccessState>(configured?'initializing':'signedOut');
 const demoAllowed=import.meta.env.DEV;
 const demoMode=demoAllowed&&demo;
 const buildVersion=__APP_BUILD_VERSION__.slice(0,7);
 const [updateRequired,setUpdateRequired]=useState(false),[latestBuild,setLatestBuild]=useState('');
 const versionCheckInFlight=useRef(false),versionNextCheckAt=useRef(0),versionUpdateDetected=useRef(false);
 const [profile,setProfile]=useState<Profile|null>(null),[rawProfiles,setProfiles]=useState<Profile[]>([]),[deps,setDeps]=useState<Department[]>([]),[catalog,setCatalog]=useState<Catalog[]>([]),[records,setRecords]=useState<Report[]>([]);
 const [sectionNames,setSectionNames]=useState<Map<string,string>>(()=>new Map());
 // Administrative RPCs return raw profiles. Derive display names from the authorized catalog on every list update.
 const profiles=useMemo(()=>rawProfiles.map(person=>({...person,section_name:person.section_id?sectionNames.get(person.section_id)||null:null})),[rawProfiles,sectionNames]);
 const [view,setView]=useState<View>('inicio'),[date,setDate]=useState(peruNow().date),[query,setQuery]=useState(''),[departmentFilter,setDepartmentFilter]=useState(''),[sectionFilter,setSectionFilter]=useState(''),[supervisorFilter,setSupervisorFilter]=useState(''),[statusFilter,setStatusFilter]=useState<RecordStatusFilter>(''),[editor,setEditor]=useState<Partial<Report>|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[authWarning,setAuthWarning]=useState(''),[notice,setNotice]=useState(''),[mobileMenu,setMobileMenu]=useState(false);
 const [draftAvailable,setDraftAvailable]=useState(false);
 const [personnelEnabled,setPersonnelEnabled]=useState<boolean|null>(null);
 const [executionEnabled,setExecutionEnabled]=useState(false),[planningTasks,setPlanningTasks]=useState<string[]>([]);
 const [journeyActivities,setJourneyActivities]=useState<Partial<Report>[]>([]),[reviewComment,setReviewComment]=useState('');
 const editorBaseline=useRef<string|null>(null),formHistoryGuard=useRef(false),allowUnload=useRef(false);
 const [draftCheck,setDraftCheck]=useState('');
 const [pendingLeave,setPendingLeave]=useState<(()=>void)|null>(null),[submitConfirmation,setSubmitConfirmation]=useState(false),[deleteConfirmation,setDeleteConfirmation]=useState(false);
 const editorDirty=Boolean(editor&&editorBaseline.current!==operationalFormSnapshot(editor,journeyActivities,planningTasks,reviewComment));
 const originalJourneyActivities=useRef<Partial<Report>[]>([]);
 const [reservationRecords,setReservationRecords]=useState<Report[]>([]),[reservationState,setReservationState]=useState<'loading'|'ready'|'error'>('loading'),[reservationError,setReservationError]=useState(''),[reservationOwner,setReservationOwner]=useState('');
 const [executionConflict,setExecutionConflict]=useState<{ownerId:string;latest:Report[]}|null>(null);
 useEffect(()=>{
  if(!saveConfirmation.test(notice))return;
  const timer=window.setTimeout(()=>setNotice(''),5500);
  return ()=>window.clearTimeout(timer);
 },[notice]);
 const planningKeys=useRef(new Map<string,string>());const savingActivity=useRef(false),submitConfirmationLock=useRef(false),deleteConfirmationLock=useRef(false);
 const executionReady=demoMode||executionEnabled;
 useEffect(()=>{
  if(!editor||editor.kind!=='tareo'||!executionReady||!profile)return;
  const owner=editor.owner_id||profile.id;if(reservationOwner===owner&&reservationState==='ready')return;let live=true;setReservationOwner(owner);setReservationState('loading');setReservationError('');
  if(demoMode){setReservationRecords(records.filter(r=>r.kind==='tareo'&&r.owner_id===owner));setReservationState('ready');return}
  if(!supabase){setReservationState('error');setReservationError('Supabase no está configurado');return}
  listOwnerActivities(supabase,owner).then(rows=>{if(live){setReservationRecords(rows);setReservationState('ready')}})
   .catch(e=>{if(live){setReservationState('error');setReservationError(e instanceof Error?e.message:'Error de consulta')}});
  return()=>{live=false};
 },[Boolean(editor),editor?.id,editor?.owner_id,editor?.kind,executionReady,demoMode,profile?.id]);
 const [catalogEditor,setCatalogEditor]=useState<Partial<Catalog>|null>(null),[scope,setScope]=useState('dia'),[selectedMonth,setSelectedMonth]=useState(peruNow().date.slice(0,7));
 const [exportOpen,setExportOpen]=useState(false),[exportBusy,setExportBusy]=useState(false),[exportError,setExportError]=useState('');
 useEffect(()=>{if(!supabase)return;let initialized=false;const timer=window.setTimeout(()=>{if(!initialized){setAccessState('error');setError('No se pudo iniciar la sesión. Comprueba tu conexión e inténtalo de nuevo.')}},15000);const {data:{subscription}}=supabase.auth.onAuthStateChange((event,s)=>{if(event==='INITIAL_SESSION'){initialized=true;window.clearTimeout(timer)}if(event==='INITIAL_SESSION'||event==='SIGNED_IN'||event==='SIGNED_OUT'||event==='USER_UPDATED'||event==='TOKEN_REFRESHED'){const userId=s?.user.id||null;const changed=lastAuthUser.current!==userId;lastAuthUser.current=userId;if(!s){setSession(null);setAccessState('signedOut')}else if(changed){setSession(s);setAccessState('loadingProfile')}}});return()=>{window.clearTimeout(timer);subscription.unsubscribe()}},[]);
 useEffect(()=>{lastRecordsCheck.current=0;setProfile(null);setRecords([]);setProfiles([]);setSectionNames(new Map());setDeps([]);setCatalog([]);setSupervisorFilter('');setStatusFilter('');editorBaseline.current=null;setPendingLeave(null);setEditor(null);setCatalogEditor(null);setView('inicio');if(demoMode){setProfile(demoProfiles.find(x=>x.role===demoRole)!);setProfiles(demoProfiles);setDeps([{id:'demo-dept',name:'Emergencia BT/MT'}]);setCatalog(demoCatalog);setRecords(demoRecords);setAccessState('active');setBusy(false);return;}if(!session||!supabase)return;setAccessState('loadingProfile');void load();return()=>{loadVersion.current++}},[session?.user.id,demoMode,demoRole]);
 
 useEffect(()=>{
  if(import.meta.env.DEV||!/^[a-f0-9]{40}$/i.test(__APP_BUILD_VERSION__))return;
  let live=true;
  const check=async()=>{
   const now=Date.now();
   if(!live||versionUpdateDetected.current||versionCheckInFlight.current||now<versionNextCheckAt.current)return;
   versionCheckInFlight.current=true;
   versionNextCheckAt.current=now+APP_VERSION_CHECK_INTERVAL_MS;
   try{
    const latest=await fetchLatestAppBuild();
    if(live&&latest&&isAppBuildOutdated(__APP_BUILD_VERSION__,latest)){
     versionUpdateDetected.current=true;
     setLatestBuild(latest.slice(0,7));
     setUpdateRequired(true);
    }
   }catch{
    if(live)versionNextCheckAt.current=Date.now()+APP_VERSION_RETRY_INTERVAL_MS;
   }finally{
    versionCheckInFlight.current=false;
   }
  };
  void check();
  const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void check()},APP_VERSION_CHECK_INTERVAL_MS);
  const onFocus=()=>void check();
  const onVisibility=()=>{if(document.visibilityState==='visible')void check()};
  window.addEventListener('focus',onFocus);
  document.addEventListener('visibilitychange',onVisibility);
  return()=>{
   live=false;
   window.clearInterval(timer);
   window.removeEventListener('focus',onFocus);
   document.removeEventListener('visibilitychange',onVisibility);
  };
 },[]);
 useEffect(()=>{if(!editor)return;if(!formHistoryGuard.current){window.history.pushState({tareo360FormGuard:true},'',window.location.href);formHistoryGuard.current=true}return()=>{if(formHistoryGuard.current){formHistoryGuard.current=false;if(window.history.state?.tareo360FormGuard)window.history.back()}}},[Boolean(editor)]);
 useEffect(()=>{const onBack=()=>{if(menuHistory.current){menuHistory.current=false;setMobileMenu(false);return}if(!editor)return;if(pendingLeave){window.history.pushState({tareo360FormGuard:true},'',window.location.href);return}if(editorDirty){window.history.pushState({tareo360FormGuard:true},'',window.location.href);setPendingLeave(()=>()=>{})}else clearEditor()};window.addEventListener('popstate',onBack);return()=>window.removeEventListener('popstate',onBack)},[editor,editorDirty,pendingLeave]);
 useEffect(()=>{if(!editorDirty)return;const onBeforeUnload=(event:BeforeUnloadEvent)=>{if(allowUnload.current)return;event.preventDefault();event.returnValue=''};window.addEventListener('beforeunload',onBeforeUnload);return()=>window.removeEventListener('beforeunload',onBeforeUnload)},[editorDirty]);
 useEffect(()=>{if(!mobileMenu)return;const previous=document.body.style.overflow;document.body.style.overflow='hidden';return()=>{document.body.style.overflow=previous}},[mobileMenu]);
 function openMobileMenu(){if(mobileMenu)return;window.history.pushState({tareo360Menu:true},'');menuHistory.current=true;setMobileMenu(true)}
 function closeMobileMenu(){setMobileMenu(false);if(menuHistory.current){menuHistory.current=false;if(window.history.state?.tareo360Menu)window.history.back()}}
 const resetRecordError=useMemo(()=>()=>{setError('');setAttempt(prev=>({...prev,title:''}))},[]);
 function clearEditor(){setAttempt({id:0,title:''});editorBaseline.current=null;setEditor(null);setJourneyActivities([]);setPlanningTasks([]);setExecutionConflict(null);setReviewComment('');setSubmitConfirmation(false);setDeleteConfirmation(false);setError('');discardDraft()}
 function requestLeave(action:()=>void){if(editor&&editorDirty){setPendingLeave(()=>action);return}if(editor)clearEditor();action()}
 function requestView(nextView:View,after?:()=>void){if(nextView===view&&!after){closeMobileMenu();return}requestLeave(()=>{setView(nextView);setQuery('');setSupervisorFilter('');if(nextView!==view)setStatusFilter('');closeMobileMenu();after?.()})}
 function requestCloseEditor(){requestLeave(()=>{})}
 function requestSubmitReview(){if(!editor||busy||executionConflict||savingActivity.current||submitConfirmationLock.current)return;if((editor.kind==='salida'||editor.kind==='acompanamiento')&&!operationalDetailsEditable(editor,profile)){setError('Registro de solo lectura.');return;}setSubmitConfirmation(true)}
 function cancelSubmitReview(){if(busy||submitConfirmationLock.current)return;setSubmitConfirmation(false)}
 async function confirmSubmitReview(){if(!submitConfirmation||!editor||busy||submitConfirmationLock.current)return;submitConfirmationLock.current=true;try{await saveReport('enviado')}finally{submitConfirmationLock.current=false;setSubmitConfirmation(false)}}
 function getEditorDeleteInfo(value:Partial<Report>){
  const dateLabel=value.kind==='tareo'?(value.jornada_date||value.work_date||date):(value.work_date||date);
  const ownerLabel=profiles.find(person=>person.id===value.owner_id)?.full_name||'Responsable no disponible';
  const departmentLabel=deps.find(item=>item.id===value.department_id)?.name||'Sin departamento';
  const recordTitle=value.task_detail||value.unit_name||value.sst||'Sin descripción';
  const statusLabel=value.journey_status_mixed?'Estados mixtos':statusText[value.status||'borrador'];
  if(value.kind==='tareo'){
   const ids=groupJourneyActivities(records,value as Report).map(row=>row.id).filter((id):id is string=>Boolean(id));
   const recordIds=[...new Set(ids.length?ids:[value.id].filter((id):id is string=>Boolean(id)))];
   return {recordIds,label:'jornada de Tareo',buttonLabel:'Eliminar jornada',count:recordIds.length,countLabel:recordIds.length===1?'actividad':'actividades',dateLabel,ownerLabel,departmentLabel,recordTitle,statusLabel,extra:''};
  }
  if(value.kind==='salida'){
   const ids=value.salida_record_ids?.length?value.salida_record_ids:[value.id].filter((id):id is string=>Boolean(id));
   const sourceRows=records.filter(row=>row.kind==='salida'&&(ids.includes(row.id)||
    (role==='supervisor'&&row.owner_id===value.owner_id&&row.department_id===value.department_id&&row.work_date===value.work_date)));
   const sourceIds=sourceRows.map(row=>row.id);
   const recordIds=[...new Set(sourceIds.length?sourceIds:ids)];
   const displacementCount=value.journey_activity_count||value.displacements?.length||0;
   return {recordIds,label:'jornada de Salidas',buttonLabel:'Eliminar jornada',count:recordIds.length,countLabel:recordIds.length===1?'registro de origen':'registros de origen',dateLabel,ownerLabel,departmentLabel,recordTitle,statusLabel,extra:displacementCount?'Incluye '+displacementCount+' desplazamiento(s).':''};
  }
  const recordIds=value.id?[value.id]:[];
  return {recordIds,label:'registro de Acompañamiento',buttonLabel:'Eliminar registro',count:recordIds.length,countLabel:'registro',dateLabel,ownerLabel,departmentLabel,recordTitle,statusLabel,extra:''};
 }
 async function confirmDeleteEditorRecord(){
  if(!deleteConfirmation||!editor?.id||(!isAdmin&&!draftConfirmed)||!profile||busy||deleteConfirmationLock.current)return;
  const info=getEditorDeleteInfo(editor);
  if(!info.recordIds.length){setDeleteConfirmation(false);setError('No se encontraron los registros que componen esta jornada. Actualiza la lista y vuelve a intentarlo.');return}
  deleteConfirmationLock.current=true;setBusy(true);setError('');
  try{
   let deletedCount=info.count;
   if(demoMode){
    setRecords(previous=>previous.filter(row=>!info.recordIds.includes(row.id)));
   }else{
    if(!supabase)throw new Error('No se pudo conectar con Supabase.');
    const {data,error:deleteError}=isAdmin?await supabase.rpc('admin_delete_work_record',{p_record_id:editor.id}):await supabase.rpc('delete_own_draft',{p_record_id:editor.id,p_expected:draftVersions});
    if(deleteError)throw deleteError;
    deletedCount=Number(data);
    if(!Number.isInteger(deletedCount)||deletedCount<1)throw new Error('El servidor no confirmó la eliminación. Actualiza los datos antes de volver a intentarlo.');
    setRecords(previous=>previous.filter(row=>!info.recordIds.includes(row.id)));
   }
   setDeleteConfirmation(false);
   setNotice('Se eliminó '+info.label+' ('+deletedCount+' '+(deletedCount===1?'registro':'registros')+'). El historial de auditoría se conservó.');
   clearEditor();
   if(!demoMode)void load();
  }catch(reason){
   setDeleteConfirmation(false);
   setError(isAdmin?(reason instanceof Error?reason.message:'No se pudo eliminar el registro.'):'No se eliminó el borrador. Actualiza y verifica que siga en borrador y que el periodo esté abierto.');
  }finally{
   setBusy(false);deleteConfirmationLock.current=false;
  }
 }
 function continueWithoutSaving(){const action=pendingLeave;setPendingLeave(null);clearEditor();action?.()}
 function requestSignOut(){requestLeave(()=>{closeMobileMenu();if(demoMode){setDemo(false);setProfile(null)}else void supabase?.auth.signOut();setView('inicio')})}
 useEffect(()=>{
  if(!session||demoMode||accessState!=='active'||!profile?.active||approvalStatus(profile)!=='approved')return;
  const recheck=()=>{
   const now=Date.now();
   if(document.visibilityState!=='visible'||busy||exportBusy||!canStartAccessCheck(now,lastAccessCheck.current,accessRetryAt.current,loadInFlight.current))return;
   const manager=['admin','jefe','asistente_operativo'].includes(profile.role);
   const refresh=manager&&!editor&&!catalogEditor&&view!=='catalogos'&&view!=='personas'&&now-lastRecordsCheck.current>=RECORD_REFRESH_INTERVAL;
   void load(true,refresh);
  };
  const timer=window.setInterval(recheck,ACCESS_POLL_INTERVAL);
  window.addEventListener('focus',recheck);document.addEventListener('visibilitychange',recheck);
  return()=>{window.clearInterval(timer);window.removeEventListener('focus',recheck);document.removeEventListener('visibilitychange',recheck)};
 },[session?.user.id,demoMode,accessState,profile?.active,profile?.approval_status,profile?.role,profile?.department_id,profile?.section_id,busy,exportBusy,editor,catalogEditor,view,records]);
 useEffect(()=>{if(!demoMode||!profile)return;try{setDraftAvailable(Boolean(localStorage.getItem(`tareo360_draft_${profile.id}`)))}catch{}},[profile?.id]);
 useEffect(()=>{if(!demoMode||!editor||!profile)return;try{localStorage.setItem(`tareo360_draft_${profile.id}`,JSON.stringify(editor));setDraftAvailable(true)}catch{}},[editor,profile?.id]);
 function discardDraft(){if(!profile)return;try{localStorage.removeItem(`tareo360_draft_${profile.id}`)}catch{}setDraftAvailable(false)}
 function restoreDraft(){if(!demoMode||!profile)return;try{const saved=localStorage.getItem(`tareo360_draft_${profile.id}`);if(saved)setEditor(JSON.parse(saved))}catch{}}

 useEffect(()=>{
  if(!profile||demoMode)return;
  const key='tareo360:update-draft:v1';
  let raw:string|null=null;
  try{raw=sessionStorage.getItem(key)}catch{return}
  if(!raw)return;
  try{
   const saved=JSON.parse(raw);
   if(saved.userId!==profile.id||!Number.isFinite(saved.savedAt)||Date.now()-saved.savedAt>24*60*60*1000){
    sessionStorage.removeItem(key);return;
   }
   sessionStorage.removeItem(key);
   if(saved.editor&&typeof saved.editor==='object'&&['tareo','salida','acompanamiento'].includes(saved.editor.kind)){
    const restored=saved.editor as Partial<Report>;
    editorBaseline.current=null;
    setEditor(restored);
    setJourneyActivities(Array.isArray(saved.journeyActivities)?saved.journeyActivities as Partial<Report>[]:[]);
    originalJourneyActivities.current=Array.isArray(saved.originalJourneyActivities)?saved.originalJourneyActivities as Partial<Report>[]:[];
    setPlanningTasks(Array.isArray(saved.planningTasks)?saved.planningTasks as string[]:[]);
    planningKeys.current=new Map<string,string>(Array.isArray(saved.planningKeys)?saved.planningKeys as [string,string][]:[]);
    setReviewComment(typeof saved.reviewComment==='string'?saved.reviewComment:'');
    if(typeof restored.work_date==='string')setDate(restored.work_date);
    setNotice('Recuperamos el formulario que estaba abierto antes de actualizar. Revísalo y vuelve a guardarlo.');
   }
   if(saved.catalogEditor&&typeof saved.catalogEditor==='object')setCatalogEditor(saved.catalogEditor as Partial<Catalog>);
   if(typeof saved.view==='string'&&['inicio','tareo','salida','acompanamiento','reportes','catalogos','personas'].includes(saved.view))setView(saved.view as View);
  }catch{
   try{sessionStorage.removeItem(key)}catch{}
  }
 },[profile?.id,demoMode]);
 function refreshForLatestVersion(){
  if(busy)return;
  const hasOpenForm=Boolean(editor||catalogEditor);
  let preserved=!hasOpenForm;
  if(profile&&hasOpenForm){
   try{
    sessionStorage.setItem('tareo360:update-draft:v1',JSON.stringify({
     userId:profile.id,savedAt:Date.now(),view,editor,journeyActivities,
     originalJourneyActivities:originalJourneyActivities.current,planningTasks,
     planningKeys:[...planningKeys.current.entries()],reviewComment,catalogEditor
    }));
    preserved=true;
   }catch{}
  }
  if(hasOpenForm&&!preserved&&!window.confirm('No se pudo conservar el formulario temporalmente en este navegador. Si actualizas ahora, los cambios que aún no guardaste podrían perderse. ¿Deseas continuar?'))return;
  allowUnload.current=true;
  window.location.reload();
 }

 const [reviewDeps,setReviewDeps]=useState<string[]>([]);
 async function load(checkOnly=false,refreshRecords=false){
  const started=Date.now();if(demoMode||!supabase||!session||loadInFlight.current||(checkOnly&&!canStartAccessCheck(started,lastAccessCheck.current,accessRetryAt.current,loadInFlight.current)))return;loadInFlight.current=true;if(checkOnly)lastAccessCheck.current=started;const client=supabase;const version=++loadVersion.current;if(!checkOnly){setBusy(true);setError('');setAuthWarning('')}
  const current=()=>version===loadVersion.current;
  const clearAccess=()=>{setReviewDeps([]);editorBaseline.current=null;setPendingLeave(null);setRecords([]);setProfiles([]);setSectionNames(new Map());setDeps([]);setCatalog([]);setEditor(null);setCatalogEditor(null);setDraftAvailable(false)};
  let invalidSession=false;
  try{
   // auth-js 2.57 getUser() has no AbortSignal API. Keep this load locked until it settles;
   // a local timeout would only hide a still-running Auth request.
   const {data:identity,error:identityError}=await client.auth.getUser();
   if(!current())return;if(identityError){invalidSession=identityError.status===401||identityError.name==='AuthSessionMissingError';throw identityError}if(!identity.user||identity.user.id!==session.user.id){invalidSession=true;setProfile(null);clearAccess();throw new Error('No se pudo verificar tu sesión. Vuelve a iniciar sesión con Google.')}
   const profileResult=await abortableRequest(signal=>{
    const query=checkOnly
     ?client.from('profiles').select('id,active,approval_status,role,department_id,section_id,revision').eq('id',identity.user.id)
     :client.from('profiles').select('*').eq('id',identity.user.id);
    return typeof query.abortSignal==='function'?query.abortSignal(signal).maybeSingle():query.maybeSingle();
   });
   const {data:user,error:ue,status:profileStatus}=profileResult;
   if(!current())return;if(ue)throw Object.assign(new Error(ue.message),ue,{status:profileStatus});if(!user){invalidSession=true;setProfile(null);clearAccess();throw new Error('Tu perfil todavía no está disponible. Actualiza la solicitud.')}
   const real=(checkOnly?{...profile,...user}:user) as Profile;
   if(checkOnly){accessFailures.current=0;accessRetryAt.current=0}
   if(!real.active||approvalStatus(real)!=='approved'){if(!checkOnly)lastAccessCheck.current=Date.now();clearAccess();setProfile(real);setAuthWarning('');setAccessState(approvalStatus(real)==='pending'?'pending':'inactive');return}
   if(checkOnly){
    const accessChanged=Boolean(profile?.active&&(real.role!==profile.role||real.department_id!==profile.department_id||real.section_id!==profile.section_id));
    if(accessChanged){clearAccess();setAuthWarning('Tus permisos cambiaron. Actualiza los datos autorizados para continuar.')}else setAuthWarning('');
    setProfile(real);setAccessState('active');
     if(refreshRecords&&!accessChanged){
      lastRecordsCheck.current=Date.now();
      try{
       if(await workRecordsChanged(client,records)&&current()){
        const fresh=await readWorkRecords(client,current);
        if(current())setRecords(previous=>previous===records?fresh:previous);
       }
      }catch(e){if(current())setAuthWarning('No se pudieron actualizar los registros. Se conserva la última consulta completa. Usa Actualizar datos para reintentar.');}
     }
     return;
   }
   const grants=real.role==='asistente_operativo'?await withTimeout(client.from('assistant_reviews').select('department_id').eq('assistant_id',real.id)):null;
   if(!current())return;
   if(grants?.error)throw new Error('No se pudieron consultar los permisos de observación.');
   setReviewDeps((grants?.data||[]).map(row=>String(row.department_id)));
   const [people,departments,cats,sections]=await withTimeout(Promise.all([client.from('profiles').select('*').order('full_name'),client.from('departments').select('*').order('name'),client.from('catalog_items').select('*').order('name'),client.from('organizational_sections').select('id,name').order('name')]));
   if(!current())return;const failed=[people,departments,cats,sections].find(result=>result.error);if(failed?.error)throw new Error(failed.error.message)
    const reports=await readWorkRecords(client,current);if(!current())return;
   const execution=await withTimeout(executionAvailable(client)).catch(()=>false);if(!current())return;setExecutionEnabled(execution);
   const sectionNames=new Map<string,string>((sections.data||[]).map(section=>[section.id,section.name] as [string,string]));const withSectionName=(person:Profile):Profile=>({...person,section_name:person.section_id?sectionNames.get(person.section_id)||null:null});setSectionNames(sectionNames);setProfile(withSectionName(real));setProfiles((people.data||[]) as Profile[]);setDeps((departments.data||[]) as Department[]);setCatalog((cats.data||[]) as Catalog[]);setRecords(reports);lastRecordsCheck.current=Date.now();lastAccessCheck.current=Date.now();accessFailures.current=0;accessRetryAt.current=0;setAuthWarning('');setAccessState('active');
  }catch(e){if(current()){if(!invalidSession&&profile){if(checkOnly&&isAccessPoolTimeout(e)){accessFailures.current++;accessRetryAt.current=Date.now()+accessCooldown(accessFailures.current)}const previouslyApproved=profile.active&&approvalStatus(profile)==='approved';if(previouslyApproved){if(checkOnly)setAuthWarning('No se pudo actualizar la verificación de sesión. Tu acceso y tus registros no se han modificado; comprueba tu conexión e inténtalo de nuevo.');else setError(e instanceof Error?e.message:'No se pudo actualizar tu perfil.')}else{setAuthWarning('');setError('No se pudo actualizar el estado de tu solicitud. Tu registro sigue abierto; comprueba tu conexión e inténtalo de nuevo.')}}else{setProfile(null);clearAccess();setAccessState('error');setError(e instanceof Error?e.message:'No se pudo cargar tu perfil.')}}}
  finally{loadInFlight.current=false;if(current()&&!checkOnly)setBusy(false)}
 }
 const directory=useDirectory(!demoMode&&accessState==='active'&&profile?.active&&approvalStatus(profile)==='approved'?profile.id:undefined)
 const role=profile?.role||'supervisor',isAdmin=role==='admin',isJefe=role==='jefe',isAssistant=role==='asistente_operativo',canReview=isAdmin||isJefe||(isAssistant&&reviewDeps.length>0),canApprove=isAdmin||isJefe;
 const administrationAvailable=profile?.revision!==undefined&&profile.approval_status!==undefined;
 const supports=(id?:string|null)=>isAssistant&&!!id&&reviewDeps.includes(id);
 const allowed=useMemo(()=>records.filter(r=>isAdmin||supports(r.department_id)||Boolean(profile?.department_id&&r.department_id===profile.department_id&&(!isJefe||!profile.section_id||profiles.some(person=>person.id===r.owner_id&&person.section_id===profile.section_id)))),[records,profile?.department_id,profile?.section_id,isAdmin,isJefe,isAssistant,profiles,reviewDeps]);
 const currentMonth=peruNow().date.slice(0,7);
 const monthRecords=useMemo(()=>allowed.filter(r=>
  (!departmentFilter||r.department_id===departmentFilter)&&
  (!sectionFilter||profiles.find(person=>person.id===r.owner_id)?.section_id===sectionFilter)&&
  (!supervisorFilter||view!=='inicio'||r.owner_id===supervisorFilter)
 ),[allowed,departmentFilter,sectionFilter,profiles,supervisorFilter,view]);
 const monthOptions=useMemo(()=>buildMonthFilterOptions(monthRecords,currentMonth),[monthRecords,currentMonth]);
 useEffect(()=>{if(scope==='mes'&&!monthOptions.some(option=>option.value===selectedMonth)&&monthOptions[0])setSelectedMonth(monthOptions[0].value)},[scope,monthOptions,selectedMonth]);
 const departmentOptions=useMemo(()=>deps.filter(d=>isAdmin||supports(d.id)||d.id===profile?.department_id),[deps,isAdmin,isAssistant,reviewDeps,profile?.department_id]);
 const sectionOptions=useMemo(()=>{const departmentIds=new Set(departmentOptions.map(d=>d.id));const unique=new Map<string,string>();profiles.forEach(person=>{if(person.section_id&&person.section_name&&departmentIds.has(person.department_id||'')&&(!isJefe||!profile?.section_id||person.section_id===profile.section_id)&&(!departmentFilter||person.department_id===departmentFilter))unique.set(person.section_id,person.section_name)});return [...unique].map(([id,name])=>({id,name})).sort((a,b)=>a.name.localeCompare(b.name,'es'))},[profiles,departmentOptions,departmentFilter,isJefe,profile?.section_id]);
 useEffect(()=>{if(departmentFilter&&!departmentOptions.some(d=>d.id===departmentFilter))setDepartmentFilter('')},[departmentFilter,departmentOptions]);
 useEffect(()=>{if(sectionFilter&&!sectionOptions.some(section=>section.id===sectionFilter))setSectionFilter('')},[sectionFilter,sectionOptions]);
 const showTracking=view==='inicio'&&(isAdmin||isJefe||isAssistant);
 const showModuleStatus=view==='tareo'||view==='salida'||view==='acompanamiento';
 const showStatusFilter=showTracking||showModuleStatus||view==='inicio';
 const activeStatusFilter=showStatusFilter?statusFilter:'';
 const visible=useMemo(()=>{
  const filtered=allowed.filter(r=>
   (view!=='inicio'||!supervisorFilter||r.owner_id===supervisorFilter)&&
   (!departmentFilter||r.department_id===departmentFilter)&&
   (!sectionFilter||profiles.find(person=>person.id===r.owner_id)?.section_id===sectionFilter)&&
   (scope==='todo'||(scope==='dia'?(r.kind==='tareo'?r.jornada_date||r.work_date:r.work_date)===date:(r.kind==='tareo'?r.jornada_date||r.work_date:r.work_date).startsWith(selectedMonth)))&&
   ((view==='inicio'||view==='reportes'||view==='catalogos'||view==='personas')||r.kind===view)
  );
  const matchesRecord=(r:Report)=>!query||[r.task_detail,r.sst,r.unit_name,r.service_name,profiles.find(x=>x.id===r.owner_id)?.full_name].join(' ').toLowerCase().includes(query.toLowerCase());
  const matchesSalida=(r:Report)=>!query||[
   r.task_detail,r.sst,r.unit_name,r.service_name,profiles.find(x=>x.id===r.owner_id)?.full_name,
   ...(r.displacements||[]).flatMap(item=>[item.activity,item.sst,item.contractor,item.foreman,item.comments,item.incidents,item.status_reason])
  ].join(' ').toLowerCase().includes(query.toLowerCase());
  const matchesStatus=(r:Report)=>!activeStatusFilter||(activeStatusFilter==='mixed'?Boolean(r.journey_status_mixed):!r.journey_status_mixed&&r.status===activeStatusFilter);
  const completeTareo=(rows:Report[])=>{
   const matchingDays=new Set(query?rows.filter(matchesRecord).map(r=>`${r.owner_id}|${r.jornada_date||r.work_date}`):[]);
   return groupTareoJourneys(rows).filter(r=>!query||matchingDays.has(`${r.owner_id}|${r.jornada_date||r.work_date}`));
  };
  if(view==='tareo')return completeTareo(filtered).filter(matchesStatus);
  if(view==='salida')return groupSalidaJourneys(filtered).filter(matchesSalida).filter(matchesStatus);
  if(view==='inicio'||view==='reportes'){
   const tareoRecords=filtered.filter(r=>r.kind==='tareo');
   // Keep complete journeys in tracking, including when a search matches only one activity.
   const tareo=view==='inicio'?completeTareo(tareoRecords):groupTareoJourneys(tareoRecords.filter(matchesRecord));
   const salidas=groupSalidaJourneys(filtered.filter(r=>r.kind==='salida')).filter(matchesSalida);
   const other=filtered.filter(r=>r.kind!=='tareo'&&r.kind!=='salida'&&matchesRecord(r));
   return [...tareo,...salidas,...other].filter(matchesStatus).sort((a,b)=>b.created_at.localeCompare(a.created_at));
  }
  return filtered.filter(matchesRecord).filter(matchesStatus);
 },[allowed,date,scope,selectedMonth,view,query,profiles,departmentFilter,sectionFilter,supervisorFilter,showTracking,activeStatusFilter]);
 const trackingPeople=useMemo(()=>profiles.filter(person=>person.role==='supervisor'&&person.active&&approvalStatus(person)==='approved'&&(isAdmin||supports(person.department_id)||Boolean(profile?.department_id&&person.department_id===profile.department_id))&&(!isJefe||!profile?.section_id||person.section_id===profile.section_id)&&(!departmentFilter||person.department_id===departmentFilter)&&(!sectionFilter||person.section_id===sectionFilter)),[profiles,isAdmin,isJefe,isAssistant,reviewDeps,profile?.department_id,profile?.section_id,departmentFilter,sectionFilter]);
 useEffect(()=>{if(supervisorFilter&&!trackingPeople.some(person=>person.id===supervisorFilter))setSupervisorFilter('')},[supervisorFilter,trackingPeople]);
 const trackingRows=useMemo(()=>{
  if(!showTracking)return [];
  const totals=new Map<string,{tareo:number;salida:number;acompanamiento:number;borrador:number;enviado:number;observado:number;aprobado:number;mixed:number}>();
  for(const r of visible){
   const count=totals.get(r.owner_id)||{tareo:0,salida:0,acompanamiento:0,borrador:0,enviado:0,observado:0,aprobado:0,mixed:0};
   count[r.kind]++;if(r.journey_status_mixed)count.mixed++;else count[r.status]++;totals.set(r.owner_id,count);
  }
  return trackingPeople.filter(person=>(!supervisorFilter||person.id===supervisorFilter)&&(!activeStatusFilter||totals.has(person.id))&&(!query||person.full_name.toLocaleLowerCase('es').includes(query.toLocaleLowerCase('es'))||totals.has(person.id))).map(person=>({person,counts:totals.get(person.id)||{tareo:0,salida:0,acompanamiento:0,borrador:0,enviado:0,observado:0,aprobado:0,mixed:0}})).sort((a,b)=>a.person.full_name.localeCompare(b.person.full_name,'es'));
 },[visible,trackingPeople,supervisorFilter,query,showTracking,activeStatusFilter]);
 const scopedOperationalEditor=editor?.kind==='salida'||editor?.kind==='acompanamiento';
 const editorDetailsReadOnly=scopedOperationalEditor? !operationalDetailsEditable(editor!,profile):Boolean(editor?.id&&(isAssistant||(editor.kind==='tareo'&&executionReady?(editor.owner_id!==profile?.id||editor.department_id!==profile?.department_id||editor.journey_status_mixed||!['borrador','observado'].includes(editor.status||'borrador')):!isAdmin&&(editor.owner_id!==profile?.id||editor.department_id!==profile?.department_id||editor.status==='aprobado'||(role==='supervisor'&&editor.status==='enviado')))));
 const deleteInfo=editor?.id?getEditorDeleteInfo(editor):null;
 const draftRows=deleteInfo&&!isAdmin?records.filter(r=>deleteInfo.recordIds.includes(r.id)):[];
 const ownDraft=Boolean(profile&&role==='supervisor'&&editor?.id&&editor.status==='borrador'&&!editor.journey_status_mixed&&!editorDetailsReadOnly&&
  draftRows.length&&draftRows.length===deleteInfo?.count&&draftRows.some(r=>r.id===editor.id)&&
  draftRows.every(r=>r.owner_id===profile.id&&r.department_id===profile.department_id&&r.status==='borrador'&&r.kind===editor.kind&&r.updated_at&&
   (r.kind==='tareo'?(r.jornada_date||r.work_date):r.work_date)===deleteInfo.dateLabel));
 const draftVersions=Object.fromEntries(draftRows.map(r=>[r.id,r.updated_at]));
 const draftSignature=ownDraft?JSON.stringify([editor?.id,draftVersions]):'';
 const draftConfirmed=ownDraft&&draftCheck===draftSignature;
 const editorOwner=editor?.owner_id||profile?.id||'';
 const reservationReady=reservationState==='ready'&&reservationOwner===editorOwner;
 const activityCheck=editor?.kind==='tareo'&&executionReady?assessActivity(reservationReady?reservationRecords:[],{...editor,owner_id:editorOwner,kind:'tareo'}):null;
 const stats={total:visible.length,borradores:visible.filter(r=>r.status==='borrador'&&!r.journey_status_mixed).length,horas:visible.filter(r=>r.kind==='tareo').reduce((n,r)=>n+(r.duration_minutes||0),0),enviados:visible.filter(r=>r.status==='enviado'&&!r.journey_status_mixed).length,aprobados:visible.filter(r=>r.status==='aprobado'&&!r.journey_status_mixed).length};
 async function logIn(){if(!supabase)return;setError('');const {error:e}=await supabase.auth.signInWithOAuth({provider:'google',options:{redirectTo:window.location.origin,queryParams:{prompt:'select_account'}}});if(e)setError(e.message)}
 async function retryAccess(){if(!supabase)return;setError('');setAccessState('loadingProfile');if(session){void load();return}try{const {data,error:e}=await withTimeout(supabase.auth.getSession());if(e)throw e;if(data.session){setSession(data.session)}else setAccessState('signedOut')}catch(e){setAccessState('error');setError(e instanceof Error?e.message:'No se pudo recuperar la sesión.')}}
 async function downloadReport(rows:Report[],metadata:ReportExportMetadata,modules:ReportExportSelection['modules']){
  const workbook=await buildReportWorkbook(rows,profiles,deps,metadata,modules);
  const bytes=await workbook.xlsx.writeBuffer();
  const blob=new Blob([new Uint8Array(bytes)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  const link=document.createElement('a'),url=URL.createObjectURL(blob);
  link.href=url;link.download='TecsurGo_Consolidado_'+day()+'.xlsx';link.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),1500);
 }
 async function exportSelected(selection:ReportExportSelection){
  setExportBusy(true);setExportError('');
  try{
   let all:Report[]=[];
   if(demoMode)all=[...records];
   else{
    if(!supabase)throw new Error('No se pudo conectar con Supabase.');
    for(let start=0;start<100000;start+=500){
     let q=supabase.from('work_records').select('*').in('kind',selection.modules)
      .order('created_at',{ascending:false}).order('id',{ascending:false}).range(start,start+499);
     if(selection.period==='dia'&&selection.date)q=q.or('work_date.eq.'+selection.date+',jornada_date.eq.'+selection.date);
     if(selection.period==='mes'&&selection.month){
      const [year,month]=selection.month.split('-').map(Number);
      const next=month===12?String(year+1)+'-01':String(year)+'-'+String(month+1).padStart(2,'0');
      q=q.or('and(work_date.gte.'+selection.month+'-01,work_date.lt.'+next+'-01),and(jornada_date.gte.'+selection.month+'-01,jornada_date.lt.'+next+'-01)');
     }
     if(selection.period==='rango'&&selection.from&&selection.to){
      q=q.or('and(work_date.gte.'+selection.from+',work_date.lte.'+selection.to+'),and(jornada_date.gte.'+selection.from+',jornada_date.lte.'+selection.to+')');
     }
     if(selection.departmentId)q=q.eq('department_id',selection.departmentId);
     if(selection.supervisorId)q=q.eq('owner_id',selection.supervisorId);
     if(selection.status!=='todos')q=q.eq('status',selection.status);
     const {data,error:e}=await q;if(e)throw e;
     all.push(...((data||[]) as Report[]));if((data||[]).length<500)break;
    }
   }
   const selectedDate=(record:Report)=>record.kind==='tareo'?(record.jornada_date||record.work_date):record.work_date;
   const filtered=all.filter(record=>{
    if(!selection.modules.includes(record.kind))return false;
    const recordDate=selectedDate(record);
    if(selection.period==='dia'&&recordDate!==selection.date)return false;
    if(selection.period==='mes'&&!recordDate.startsWith(selection.month))return false;
    if(selection.period==='rango'&&(recordDate<selection.from||recordDate>selection.to))return false;
    if(selection.departmentId&&record.department_id!==selection.departmentId)return false;
    if(selection.supervisorId&&record.owner_id!==selection.supervisorId)return false;
    if(selection.sectionId&&profiles.find(person=>person.id===record.owner_id)?.section_id!==selection.sectionId)return false;
    if(selection.status!=='todos'&&record.status!==selection.status)return false;
    return true;
   });
   if(!filtered.length)throw new Error('No se encontraron registros con los filtros seleccionados.');
   const periodLabel=selection.period==='dia'?selection.date:selection.period==='mes'?selection.month:selection.period==='rango'?selection.from+' al '+selection.to:'Todo el historial';
   const metadata:ReportExportMetadata={
    periodLabel,
    departmentLabel:deps.find(item=>item.id===selection.departmentId)?.name||'Todos los departamentos autorizados',
    sectionLabel:profiles.find(item=>item.section_id===selection.sectionId)?.section_name||'Todas las secciones autorizadas',
    supervisorLabel:profiles.find(item=>item.id===selection.supervisorId)?.full_name||'Todos los supervisores autorizados',
    statusLabel:selection.status==='todos'?'Todos los estados':({borrador:'Borrador',enviado:'Enviado',observado:'Observado',aprobado:'Aprobado'} as Record<Status,string>)[selection.status]
   };
   await downloadReport(filtered,metadata,selection.modules);
   setExportOpen(false);setExportError('');
  }catch(e){setExportError(e instanceof Error?e.message:String(e))}
  finally{setExportBusy(false)}
 }
 async function saveSalidaJourney(targetStatus?:Status){
  if(!editor||!profile)return;
  if(!operationalDetailsEditable(editor,profile)){setError('Solo el propietario puede corregir su reporte en borrador u observado.');return;}
  const ids=editor.salida_record_ids||[];
  const sourceRows=records.filter(row=>row.kind==='salida'&&ids.includes(row.id)).sort((a,b)=>a.created_at.localeCompare(b.created_at));
  if(sourceRows.length!==ids.length){setError('No se pudieron cargar todos los registros que componen esta Salida. Actualiza los datos y vuelve a abrir la jornada.');return}
  if(sourceRows.some(row=>!operationalDetailsEditable(row,profile))){setError('La jornada incluye registros bloqueados. Actualiza la consulta.');return;}
  const nextStatus=targetStatus==='borrador'&&editor.status==='observado'?'observado':targetStatus||editor.status||'borrador';
  const allItems=salidaDisplacements(editor);
  const primaryId=sourceRows[0]?.id;
  if(sourceRows.some(row=>row.status==='observado'&&!allItems.some(item=>item.source_record_id===row.id||(!item.source_record_id&&row.id===primaryId)))){setError('No se puede vaciar un registro histórico observado. Conserva al menos un desplazamiento por registro.');return;}
  if(editor.work_date!==sourceRows[0].work_date){setError('Conserva la fecha original de esta jornada histórica.');return}
  const drafts:Report[]=[];
  if(nextStatus==='enviado'){
   const invalid=validateOperationalRecord({...editor,status:nextStatus} as Report,profile,catalog);
   if(invalid){setError(invalid);return}
  }
  setBusy(true);setError('');
  try{
   for(const source of sourceRows){
    const items=allItems.filter(item=>item.source_record_id===source.id||(!item.source_record_id&&source.id===primaryId)).map(({source_record_id,...item})=>item);
    const active=items.length>0;
    const draft={
     ...source,
     owner_id:editor.owner_id||source.owner_id,
     department_id:editor.department_id??source.department_id,
     work_date:editor.work_date||source.work_date,
     status:active?nextStatus:'borrador',
     shift:editor.shift??source.shift,
     unit_name:editor.unit_name??source.unit_name,
     service_name:editor.service_name??source.service_name,
     contractor:active?(editor.contractor||source.contractor||''):'',
     foreman:active?(editor.foreman||source.foreman||''):'',
     sst:active?(editor.sst||source.sst||''):'',
     task_detail:active?(editor.task_detail||source.task_detail||''):'',
     start_time:active?(editor.start_time||source.start_time):null,
     end_time:active?(editor.end_time||source.end_time):null,
     duration_minutes:active?(editor.duration_minutes??source.duration_minutes):null,
     comments:active?(editor.journey_comment||null):null,
     journey_comment:active?(editor.journey_comment||''):null,
     displacements:active?items:[emptyDisplacement()]
    } as Report;
    const invalid=validateOperationalRecord(draft,profile,catalog);
    if(invalid)throw new Error(invalid);
    const first=items.find(item=>item.start_time&&item.end_time);
    drafts.push({...draft,contractor:items.find(item=>item.contractor?.trim())?.contractor||null,
     foreman:items[0]?.foreman||null,sst:items.find(item=>item.sst?.trim())?.sst||draft.sst||null,
     task_detail:items.find(item=>item.activity?.trim())?.activity||'',
     start_time:first?.start_time||null,end_time:first?.end_time||null,
     duration_minutes:duration(first?.start_time||null,first?.end_time||null)});
   }
   let saved=drafts;
   if(!demoMode){
    if(!supabase)throw new Error('Supabase no está configurado.');
    const {data,error}=await supabase.rpc('save_salida_batch',{items:drafts});
    if(error)throw new Error(error.message);
    if(!Array.isArray(data)||data.length!==ids.length)throw new Error('Actualiza para verificar la jornada.');
    saved=data;
   }
   setRecords(previous=>[...saved,...previous.filter(row=>!ids.includes(row.id))]);
   setNotice((targetStatus==='enviado'?'Salida enviada a revisión con ':'Salida de jornada guardada con ')+allItems.length+' desplazamiento'+(allItems.length===1?'':'s')+'.');
   clearEditor();
   if(!demoMode)await load();
  }catch(e){
   setError(e instanceof Error?e.message:'No se pudo guardar la Salida de la jornada.');
  }finally{setBusy(false)}
 }
 async function saveReport(targetStatus?:Status){
  setAttempt(prev=>({id:prev.id+1,title:targetStatus==='enviado'?'No se pudo enviar el registro':'No se pudo guardar el borrador'}));
  if(editor&&(editor.kind==='salida'||editor.kind==='acompanamiento')){if(!operationalDetailsEditable(editor,profile)){setError('Solo el propietario puede corregir su reporte en borrador u observado.');return;}if(targetStatus==='borrador'&&editor.status==='observado')targetStatus='observado';}
  if(editor?.kind==='salida'&&(editor.salida_record_ids?.length||0)>1){await saveSalidaJourney(targetStatus);return}if(isAssistant){setError('El asistente operativo no crea ni modifica registros.');return;}if(!editor||!profile||savingActivity.current)return;if(editor.kind==='tareo'&&executionReady){await saveExecution(targetStatus);return;}setError('');const d={...editor,status:targetStatus||editor.status,owner_id:editor.owner_id||profile.id,department_id:editor.id?(editor.department_id??null):(editor.department_id??profile.department_id),work_date:editor.work_date||date,kind:editor.kind||'tareo'} as Report;
 if(d.kind==='salida'&&records.some(row=>row.kind==='salida'&&row.owner_id===d.owner_id&&row.work_date===d.work_date&&row.id!==d.id)&&!records.some(row=>row.id===d.id&&row.work_date===d.work_date)){
  return setError('Ya existe una Salida para esta fecha. Abre la jornada desde Mis registros y usa Agregar desplazamiento.');
 }
 if(d.kind==='salida'){const items=Array.isArray(d.displacements)?d.displacements:[],first=items[0],primary=items.find(item=>item.status==='REALIZADA'&&item.start_time&&item.end_time)||first,activity=items.find(item=>item.activity?.trim())||first;d.contractor=items.find(item=>item.contractor?.trim())?.contractor||d.contractor||'';d.foreman=first?.foreman||items.find(item=>item.foreman?.trim())?.foreman||d.foreman||'';d.sst=items.find(item=>item.sst?.trim())?.sst||d.sst||'';d.task_detail=activity?.activity?.trim()||d.task_detail||'';d.start_time=primary?.start_time||null;d.end_time=primary?.end_time||null;d.comments=d.journey_comment?.trim()||null;}if(d.kind==='acompanamiento'){const data=d.accompaniment_data||{base:'',work:'',activity:'',activity_catalog_id:null,activity_department_id:null,ssts:(d.sst||'').split(/[,;\n]+/).map(x=>x.trim()).filter(Boolean),details:[{type:'TRABAJO OPERATIVO',start_time:d.start_time||'',end_time:d.end_time||'',start_next_day:false,end_next_day:Boolean(d.start_time&&d.end_time&&d.end_time.slice(0,5)<d.start_time.slice(0,5)),description:d.task_detail||'',incident:d.comments||''}],incidents:[]};d.accompaniment_data=data;const intervals=(data.details||[]).map(item=>{const start=Number((item.start_time||'').slice(0,2))*60+Number((item.start_time||'').slice(3,5))+(item.start_next_day?1440:0),end=Number((item.end_time||'').slice(0,2))*60+Number((item.end_time||'').slice(3,5))+(item.end_next_day?1440:0);return {item,start,end,elapsed:end-start}}).filter(item=>item.item.start_time&&item.item.end_time&&item.elapsed>0).sort((a,b)=>a.start-b.start);d.task_detail=data.activity?.trim()||'';d.sst=(data.ssts||[]).join('\n');d.start_time=intervals[0]?.item.start_time||null;d.end_time=intervals.at(-1)?.item.end_time||null;d.duration_minutes=intervals.reduce((sum,item)=>sum+item.elapsed,0)||null;}if(!d.task_detail?.trim()&&d.kind!=='salida'&&d.kind!=='acompanamiento'&&!(d.kind==='tareo'&&d.status==='borrador'))return setError('Escribe el detalle del trabajo realizado.');if(d.kind==='salida'&&d.status!=='borrador'&&(!d.contractor?.trim()||!d.sst?.trim()))return setError('Para enviar Salidas registra al menos un contratista y un SST en el reporte. Puedes guardar el borrador incompleto.');if(d.kind==='acompanamiento'&&!d.id&&records.some(row=>row.kind==='acompanamiento'&&row.owner_id===d.owner_id&&row.work_date===d.work_date))return setError('Ya existe un Acompañamiento para este supervisor y fecha. Abre el registro existente desde Mis registros.');if(d.kind==='acompanamiento'&&d.status!=='borrador'&&(!d.contractor?.trim()||!d.foreman?.trim()))return setError('Para enviar Acompañamiento completa el contratista y el capataz o responsable.');
 if(d.kind==='acompanamiento'&&records.some(r=>r.kind===d.kind&&r.id!==d.id&&r.owner_id===d.owner_id&&r.work_date===d.work_date)&&!records.some(r=>r.id===d.id&&r.work_date===d.work_date))return setError('Ya existe un acompañamiento para esta fecha. Abra el registro existente.');
 if(d.kind!=='acompanamiento'&&d.start_time&&d.end_time&&duration(d.start_time,d.end_time)===null)return setError('Completa correctamente el horario.'); const cross=conflict(records,d);if(cross)return setError(cross);if(d.kind!=='acompanamiento')d.duration_minutes=duration(d.start_time,d.end_time);d.status=d.status||'borrador';const invalid=validateOperationalRecord(d,profile,catalog);if(invalid)return setError(invalid);
 setBusy(true); if(demoMode){const updated={...d,id:d.id||crypto.randomUUID(),updated_at:new Date().toISOString(),created_at:d.created_at||new Date().toISOString()} as Report;setRecords(prev=>[updated,...prev.filter(x=>x.id!==updated.id)]);setNotice('Guardado en modo demostración (solo temporal).');clearEditor();setBusy(false);return}
 if(!supabase){setError('Supabase no está configurado. No se guardó el registro.');setBusy(false);return}
 try{const saved=await saveOperationalRecord(supabase,d,profile,catalog);setRecords(prev=>[saved,...prev.filter(r=>r.id!==saved.id)]);setNotice(`${targetStatus==='enviado'?'Registro enviado a revisión':'Borrador guardado'}. ID: ${saved.id}`);clearEditor();await load()}catch(e){setError(e instanceof Error?e.message:'No se pudo confirmar el guardado en Supabase.')}finally{setBusy(false)}}
 async function saveCatalog(){if(!catalogEditor||!isAdmin)return;const item={...catalogEditor,name:catalogEditor.name?.trim(),kind:catalogEditor.kind||'actividad',active:catalogEditor.active??true};if(!item.name)return setError('Indica el nombre del catálogo.');if(demoMode){const saved={...item,id:item.id||crypto.randomUUID(),department_id:item.department_id??null} as Catalog;setCatalog(prev=>[saved,...prev.filter(c=>c.id!==saved.id)]);setCatalogEditor(null);setNotice('Catálogo actualizado en demostración (solo temporal).');return}if(!supabase)return; const {error:e}=await supabase.from('catalog_items').upsert(item).select('id').single();if(e)setError(e.message);else{setCatalogEditor(null);setNotice('Catálogo actualizado.');await load()}}

 async function captureExecutionConflict(ownerId:string){
  if(!supabase)return;
  try{
   const latest=await listOwnerActivities(supabase,ownerId);
   setReservationRecords(latest);setReservationOwner(ownerId);setReservationState('ready');
   setRecords(previous=>reconcileTareoRevisionConflict(previous,latest,journeyActivities,ownerId).records);
   setExecutionConflict({ownerId,latest});
   setError('Otra sesión modificó este registro. Conservamos tus cambios, pero debes cargar la versión actual antes de volver a guardar.');
  }catch(reason){
   setReservationState('error');setReservationError(reason instanceof Error?reason.message:'No se pudo cargar la versión actualizada.');
   setExecutionConflict({ownerId,latest:[]});
   setError('Otra sesión modificó este registro. Tus cambios siguen en el formulario, pero no se pudo cargar la versión actual.');
  }
 }
 function discardConflictedChanges(){
  if(!executionConflict||!editor)return;
  const current=executionConflict.latest.find(row=>row.id===editor.id);
  if(!current){clearEditor();return}
  const jornada=current.jornada_date||current.work_date;
  const grouped=groupJourneyActivities(executionConflict.latest,current).map(editActivity);
  const states=new Set(grouped.map(row=>row.status));
  originalJourneyActivities.current=grouped.map(row=>({...row}));
  const initialComment=current.review_comment||'';
  const nextEditor={...editActivity(current),work_date:jornada,jornada_date:jornada,status:states.size===1?(grouped[0]?.status||'borrador'):'borrador',journey_status_mixed:states.size>1,journey_comment:current.journey_comment||null,review_comment:current.review_comment||null};
  setPlanningTasks([]);setJourneyActivities(grouped);setReviewComment(initialComment);
  editorBaseline.current=operationalFormSnapshot(nextEditor,grouped,[],initialComment);
  setEditor(nextEditor);
  setExecutionConflict(null);setError('');setNotice('Se descartaron tus cambios y se cargó la versión actualizada.');
 }
 async function saveExecution(targetStatus?:Status){
  if(!editor||!profile||savingActivity.current)return;
  if(executionConflict){setError('Carga la versión actualizada antes de volver a guardar.');return}
  setError('');savingActivity.current=true;setBusy(true);
  try{
   const source=journeyActivities.length?journeyActivities:[editor];
   const jornadaDate=editor.jornada_date||editor.work_date||date;
   const dateProblem=tareoJourneyDateProblem(jornadaDate);if(dateProblem)throw new Error(dateProblem);
   const localForms=source.map((activity,index)=>{
    const parameter=activity.parameter||'A';
    const task=parameter==='F'?'Almuerzo':activity.task_detail||'';
    const nextStatus=targetStatus==='borrador'&&editor.status==='observado'?'observado':targetStatus||activity.status||editor.status||'borrador';
    const fieldProblem=tareoActivityProblem({...activity,parameter,task_detail:task,service_name:parameter==='F'?'':activity.service_name,sst:parameter==='F'?'':activity.sst},nextStatus!=='borrador');
    if(fieldProblem)throw new Error(`Actividad ${index+1}: ${fieldProblem}`);
    const key=String(index);if(!planningKeys.current.has(key))planningKeys.current.set(key,crypto.randomUUID());
    const activityDate=activity.work_date===activity.jornada_date?jornadaDate:activity.work_date;
    const activityEndDate=activity.end_date===activity.jornada_date?jornadaDate:activity.end_date;
    const departmentName=deps.find(item=>item.id===(activity.id?activity.department_id:profile.department_id))?.name||'';
    const referenceType=tareoReferenceInfo(departmentName).type;
    return {...mergeJourneyActivity(editor,activity),work_date:activityDate,end_date:activityEndDate,task_detail:task,service_name:parameter==='F'?'':activity.service_name?.trim()||'',sst:parameter==='F'?'':normalizeTareoReference(activity.sst,referenceType),kind:'tareo' as const,jornada_date:jornadaDate,status:nextStatus,journey_comment:activity.journey_comment??editor.journey_comment??null,owner_id:editor.owner_id||profile.id,department_id:activity.id?activity.department_id:profile.department_id,client_request_id:activity.client_request_id||planningKeys.current.get(key)};
   });
   let saved:Report[]=[],deletedIds:string[]=[];
   if(demoMode){
    const ownerId=editor.owner_id||profile.id;
    const latestJourney=groupJourneyActivities(records,{owner_id:ownerId,work_date:jornadaDate,jornada_date:jornadaDate}).map(editActivity);
    const merge=mergeTareoActivities(originalJourneyActivities.current,localForms,latestJourney);
    if(merge.conflicts.length)throw new Error('Otra sesión modificó o quitó una actividad. Conservamos tus cambios; vuelve a abrir la jornada para actualizarla.');
    const allDrafts=merge.merged.map(item=>{const draft=prepareActivity(item);const invalid=validateOperationalRecord(draft,profile);if(invalid)throw new Error(invalid);return draft});
    const activityFields=['work_date','jornada_date','end_date','status','unit_name','service_name','sst','task_detail','parameter','comments','start_time','end_time'] as const;
    const changedIds=new Set(merge.changed.filter(item=>{const remote=latestJourney.find(row=>row.id===item.id);return !item.id||!remote||activityFields.some(field=>String(item[field]??'')!==String(remote[field]??''))}).map(item=>item.id||item.client_request_id));
    const drafts=allDrafts.filter(item=>changedIds.has(item.id||item.client_request_id));
    const baseComment=originalJourneyActivities.current[0]?.journey_comment??null,localComment=localForms[0]?.journey_comment??editor.journey_comment??null,mergedComment=merge.merged[0]?.journey_comment??localComment;
    const journeyCommentChanged=String(localComment??'')!==String(baseComment??'');
    const validationDrafts=allDrafts.map(item=>({...item,id:item.id||item.client_request_id!})) as Report[];
    for(const draft of validationDrafts){const cross=assessActivity([...records,...validationDrafts],draft).conflict;if(cross)throw new Error(cross)}
    deletedIds=merge.deleted.map(item=>item.id!).filter(Boolean);
    saved=(journeyCommentChanged?allDrafts:drafts).map(item=>({...item,id:item.id||item.client_request_id!,journey_comment:journeyCommentChanged?mergedComment:item.journey_comment,record_revision:(item.record_revision??-1)+1,updated_at:new Date().toISOString(),created_at:item.created_at||new Date().toISOString()}));
   }else{
    if(!supabase)throw new Error('Supabase no está configurado.');
    const ownerId=editor.owner_id||profile.id;setReservationState('loading');
    for(let attempt=0;attempt<2;attempt++){
     let latest:Report[];
     try{latest=await listOwnerActivities(supabase,ownerId)}catch(e){setReservationState('error');setReservationError(e instanceof Error?e.message:'No se pudieron comprobar las reservas');throw e}
     setReservationRecords(latest);setReservationOwner(ownerId);setReservationState('ready');
     const latestJourney=groupJourneyActivities(latest,{owner_id:ownerId,work_date:jornadaDate,jornada_date:jornadaDate}).map(editActivity);
     const merge=mergeTareoActivities(originalJourneyActivities.current,localForms,latestJourney);
     if(merge.conflicts.length){
      setRecords(previous=>reconcileTareoRevisionConflict(previous,latest,journeyActivities,ownerId).records);setExecutionConflict({ownerId,latest});
      setError(merge.conflicts.some(item=>item.deleted)?'Otra sesión eliminó una actividad que estabas editando. Conservamos tus cambios; carga la versión actualizada para continuar.':'Otra sesión modificó el mismo dato. Conservamos tus cambios y no sobrescribimos la versión remota.');return;
     }
     const allDrafts=merge.merged.map(item=>{const draft=prepareActivity(item);const invalid=validateOperationalRecord(draft,profile);if(invalid)throw new Error(invalid);return draft});
     const activityFields=['work_date','jornada_date','end_date','status','unit_name','service_name','sst','task_detail','parameter','comments','start_time','end_time'] as const;
     const changedIds=new Set(merge.changed.filter(item=>{const remote=latestJourney.find(row=>row.id===item.id);return !item.id||!remote||activityFields.some(field=>String(item[field]??'')!==String(remote[field]??''))}).map(item=>item.id||item.client_request_id));
     const drafts=allDrafts.filter(item=>changedIds.has(item.id||item.client_request_id));
     const baseComment=originalJourneyActivities.current[0]?.journey_comment??null,localComment=localForms[0]?.journey_comment??editor.journey_comment??null,mergedComment=merge.merged[0]?.journey_comment??localComment;
     const journeyCommentChanged=String(localComment??'')!==String(baseComment??'');
     const validationDrafts=allDrafts.map(item=>({...item,id:item.id||item.client_request_id!})) as Report[];
     for(const draft of validationDrafts){const cross=assessActivity([...latest,...validationDrafts],draft).conflict;if(cross)throw new Error(cross)}
     deletedIds=merge.deleted.map(item=>item.id!).filter(Boolean);
     if(!drafts.length&&!merge.deleted.length&&!journeyCommentChanged){
      setRecords(previous=>reconcileTareoRevisionConflict(previous,latest,journeyActivities,ownerId).records);
      setNotice('No hay cambios pendientes para guardar.');clearEditor();return;
     }
     try{saved=await saveJourney(supabase,ownerId,jornadaDate,drafts,merge.deleted,String(mergedComment??''),profile);break}catch(e){if(isTareoRevisionConflict(e)&&attempt===0)continue;throw e}
    }
   }
   setRecords(previous=>[...saved,...previous.filter(row=>!saved.some(item=>item.id===row.id)&&!deletedIds.includes(row.id))]);
   setDate(saved[0]?.jornada_date||saved[0]?.work_date||jornadaDate);setScope('dia');
   setNotice(demoMode?'Guardado en modo demostración (solo temporal).':`${saved.length} actividades de la jornada ${targetStatus==='enviado'?'enviadas a revisión':'guardadas'}.`);
   clearEditor();if(!demoMode)await load();
  }catch(e){
   const message=e instanceof Error?e.message:'No se pudo confirmar el guardado.';
   if(!demoMode&&isTareoRevisionConflict(e))await captureExecutionConflict(editor.owner_id||profile.id);
   else{setError(message);if(!demoMode&&supabase&&message.includes('Cruce de horario')){void listOwnerActivities(supabase,editor.owner_id||profile.id).then(rows=>{setReservationRecords(rows);setReservationState('ready')}).catch(reason=>{setReservationState('error');setReservationError(reason instanceof Error?reason.message:'No se pudo actualizar la consulta')})}}
  }finally{setBusy(false);savingActivity.current=false}
 }
 async function approve(r:Report,newStatus:Status){
  if((r.kind==='salida'||r.kind==='acompanamiento')&&!isAssistant&&!operationalReviewAllowed(r,profile)){setError('Solo puedes revisar reportes ajenos enviados u observados de tu ámbito.');return;}
  if(!canReview||(isAssistant&&(!supports(r.department_id)||r.status!=='enviado'||newStatus!=='observado'))||(newStatus==='aprobado'&&!canApprove)){setError('Tu perfil no está autorizado para revisar registros.');return;}
  if(newStatus==='observado'&&reviewComment.trim().length<10){setError('Escribe un motivo de al menos 10 caracteres antes de devolver el registro.');return;}
  if(busy)return;
  if(executionConflict){setError('Carga la versión actualizada antes de revisar el registro.');return}
  setError('');
  if(r.kind==='tareo'&&executionReady){
   const journey=groupJourneyActivities(records,r);
   if(r.journey_status_mixed||new Set(journey.map(row=>row.status)).size!==1){setError('La jornada tiene estados históricos mixtos y no se puede aprobar en bloque.');return}
   if(!journey.length||journey.some(row=>row.status!=='enviado')){setError('Solo se revisan jornadas completas y enviadas.');return}
   if(newStatus==='observado'&&reviewComment.trim().length<10){setError('Escribe un motivo de al menos 10 caracteres antes de continuar.');return}
  }
  setBusy(true);
  try{
   if(r.kind==='tareo'&&executionReady){
    const journey=groupJourneyActivities(records,r);
    let updated:Report[];
    if(demoMode){
     const ids=new Set(journey.map(row=>row.id));
     updated=journey.map(row=>({...row,status:newStatus as Status,review_comment:newStatus==='observado'?reviewComment.trim():null,record_revision:(row.record_revision??0)+1,updated_at:new Date().toISOString()}));
     setRecords(previous=>[...updated,...previous.filter(row=>!ids.has(row.id))]);
    }else{
     if(!supabase)throw new Error('Supabase no está configurado.');
     updated=await reviewJourney(supabase,r.owner_id,r.jornada_date||r.work_date,journey,newStatus as 'aprobado'|'observado',reviewComment);
     setRecords(previous=>[...updated,...previous.filter(row=>!updated.some(item=>item.id===row.id))]);
     await load();
    }
    setNotice(newStatus==='aprobado'?'Jornada completa aprobada.':'Jornada observada. El motivo quedó registrado en todas sus actividades.');
   }else if(r.kind==='salida'&&r.salida_record_ids?.length){
    const ids=r.salida_record_ids;
    if(demoMode){
     setRecords(previous=>previous.map(row=>ids.includes(row.id)?{...row,status:newStatus,review_comment:newStatus==='observado'?reviewComment.trim():null}:row));
    }else{
     if(!supabase)throw new Error('Supabase no está configurado.');
     const {data:reviewed,error:e}=await supabase.from('work_records').update({status:newStatus,review_comment:newStatus==='observado'?reviewComment.trim():null}).in('id',ids).select('id,status');
     if(e)throw e;
     if(!reviewed||reviewed.length!==ids.length||reviewed.some(row=>row.status!==newStatus))throw new Error('No se confirmó la revisión de todos los desplazamientos de esta jornada. Actualiza los datos antes de volver a intentarlo.');
     setRecords(previous=>previous.map(row=>ids.includes(row.id)?{...row,status:newStatus,review_comment:newStatus==='observado'?reviewComment.trim():null}:row));
     await load();
    }
    setNotice(newStatus==='observado'?'Salida de jornada observada. El motivo quedó registrado en todos sus desplazamientos.':'Salida de jornada aprobada.');
   }else if(demoMode){setRecords(previous=>previous.map(row=>row.id===r.id?{...row,status:newStatus,review_comment:newStatus==='observado'?reviewComment.trim():null}:row));setNotice(newStatus==='observado'?'Registro observado. El supervisor ya puede corregirlo.':'Registro aprobado.');}
   else{if(!supabase)throw new Error('Supabase no está configurado.');const {data:reviewed,error:e}=await supabase.from('work_records').update({status:newStatus,review_comment:newStatus==='observado'?reviewComment.trim():null}).eq('id',r.id).select('id,status').maybeSingle();if(e)throw e;if(!reviewed||reviewed.status!==newStatus)throw new Error('La base de datos no confirmó la revisión. Verifica que el supervisor siga asignado a tu sección y vuelve a actualizar los datos.');setRecords(previous=>previous.map(row=>row.id===r.id?{...row,status:newStatus,review_comment:newStatus==='observado'?reviewComment.trim():null}:row));await load();setNotice(newStatus==='observado'?'Registro observado. El supervisor ya puede corregirlo.':'Registro aprobado.');}
   clearEditor();
  }catch(e){if(!demoMode&&isTareoRevisionConflict(e))await captureExecutionConflict(r.owner_id);else setError(e instanceof Error?e.message:'No se pudo revisar el registro.')}
  finally{setBusy(false)}
 }
 async function changeEditorDate(work_date:string){
  if(!editor)return;
  if(editor.kind!=='tareo'||!executionReady){setEditor({...editor,work_date});return}
  if(editor.id)return;
  const problem=tareoJourneyDateProblem(work_date);if(problem){setError(problem);return}
  const previousDate=editor.jornada_date||editor.work_date||date;
  if(work_date===previousDate)return;
  if(!profile)return;
  let ownerRows:Report[];
  try{
   if(demoMode)ownerRows=records.filter(row=>row.kind==='tareo'&&row.owner_id===profile.id);
   else{if(!supabase)throw new Error('Supabase no está configurado.');setBusy(true);ownerRows=await listOwnerActivities(supabase,profile.id)}
  }catch(e){setError(e instanceof Error?e.message:'No se pudo comprobar el Tareo de esta fecha.');return}
  finally{if(!demoMode)setBusy(false)}
  setReservationRecords(ownerRows);setReservationOwner(profile.id);setReservationState('ready');
  const existing=groupJourneyActivities(ownerRows,{owner_id:profile.id,work_date,jornada_date:work_date});
  if(existing.length){
   const states=new Set(existing.map(row=>row.status));
   if(states.size!==1){setError('Ya existe un Tareo con estados históricos mixtos para esta fecha. No se creará otra jornada.');return}
   if(!['borrador','observado'].includes(existing[0].status)){
    setError(`Ya existe un Tareo ${statusText[existing[0].status].toLowerCase()} para esta fecha. Abre el registro desde la lista para consultarlo.`);
    return;
   }
   const openExisting=()=>{openEditor(existing[0],ownerRows);setNotice('Ya existe un Tareo para esta fecha. Abrimos la jornada para continuarla.');setError('')};
   requestLeave(openExisting);return;
  }
  setEditor({...editor,work_date,jornada_date:work_date,end_date:work_date});
  setJourneyActivities(items=>items.map(item=>({...item,work_date:rebaseJourneyEndDate(item.work_date||previousDate,item.jornada_date||previousDate,work_date),jornada_date:work_date,end_date:rebaseJourneyEndDate(item.end_date||item.jornada_date||previousDate,item.jornada_date||previousDate,work_date)})));
  setError('');
 }
 function openEditor(r:Report,sourceRecords:Report[]=records){
  planningKeys.current.clear();setPlanningTasks([]);setExecutionConflict(null);
  const initialComment=r.review_comment||'';
  setReviewComment(initialComment);
  if(r.kind==='tareo'&&executionReady){
   const jornada=r.jornada_date||r.work_date;
   const grouped=groupJourneyActivities(sourceRecords,r).map(editActivity);
   const states=new Set(grouped.map(row=>row.status));
   const nextEditor={...editActivity(r),work_date:jornada,jornada_date:jornada,status:states.size===1?(grouped[0]?.status||'borrador'):'borrador',journey_status_mixed:states.size>1,journey_comment:r.journey_comment||null,review_comment:r.review_comment||null};
   originalJourneyActivities.current=grouped.map(row=>({...row}));
   editorBaseline.current=operationalFormSnapshot(nextEditor,grouped,[],initialComment);
   setJourneyActivities(grouped);setEditor(nextEditor);
  }else if(r.kind==='salida'){
   const ids=r.salida_record_ids?.length?r.salida_record_ids:(r.id?[r.id]:[]);
   const sources=sourceRecords.filter(row=>row.kind==='salida'&&ids.includes(row.id));
   const grouped=sources.length?groupSalidaJourneys(sources)[0]:r;
   const items=(grouped.displacements?.length?grouped.displacements:salidaDisplacements(r)).map(item=>{
    const match=item.activity?.trim()?catalog.find(option=>option.active&&['actividad','servicio'].includes(option.kind)&&(!!option.department_id&&option.department_id===(grouped.department_id||r.department_id))&&normalizeCatalogName(option.name)===normalizeCatalogName(item.activity||'')):undefined;
    return {...item,source_record_id:item.source_record_id||sources[0]?.id,activity_catalog_id:item.activity_catalog_id??match?.id??null,activity_department_id:item.activity_department_id??match?.department_id??null};
   });
   const nextEditor={...grouped,id:sources[0]?.id||r.id,salida_record_ids:grouped.salida_record_ids||ids,displacements:items,journey_comment:grouped.journey_comment||'',comments:grouped.journey_comment||null};
   const groupComment=grouped.review_comment||'';
   setReviewComment(groupComment);
   editorBaseline.current=operationalFormSnapshot(nextEditor,[],[],groupComment);
   setJourneyActivities([]);setEditor(nextEditor);
  }else{
   originalJourneyActivities.current=[];
   editorBaseline.current=operationalFormSnapshot(r,[],[],initialComment);
   setJourneyActivities([]);setEditor({...r});
  }
  setError('');
 }

 async function newEditor(kind:Kind){
  const recordDate=date;
  return startOnDate(kind,recordDate);
 }
 async function startOnDate(kind:Kind,recordDate:string){
  if(!profile||isAssistant)return;
  if(kind==='tareo'&&executionReady){
   const dateProblem=tareoJourneyDateProblem(recordDate);if(dateProblem){setError(dateProblem);return}
   let ownerRows:Report[];
   try{
    if(demoMode)ownerRows=records.filter(row=>row.kind==='tareo'&&row.owner_id===profile.id);
    else{if(!supabase)throw new Error('Supabase no está configurado.');setBusy(true);ownerRows=await listOwnerActivities(supabase,profile.id)}
   }catch(e){setError(e instanceof Error?e.message:'No se pudo comprobar el Tareo de esta fecha.');return}
   finally{if(!demoMode)setBusy(false)}
   setReservationRecords(ownerRows);setReservationOwner(profile.id);setReservationState('ready');
   const existing=groupJourneyActivities(ownerRows,{owner_id:profile.id,work_date:recordDate,jornada_date:recordDate});
   if(existing.length){
    const states=new Set(existing.map(row=>row.status));
    if(states.size!==1){setError('Ya existe un Tareo con estados históricos mixtos para esta fecha. No se creará otra jornada.');return}
    if(!['borrador','observado'].includes(existing[0].status)){
     setError(`Ya existe un Tareo ${statusText[existing[0].status].toLowerCase()} para esta fecha. Abre el registro desde la lista para consultarlo.`);
     return;
    }
    openEditor(existing[0],ownerRows);
    setNotice('Ya existe un Tareo para esta fecha. Abrimos la jornada para continuarla.');
    setError('');
    return;
   }
  }
  if(kind==='salida'){
   let ownerRows:Report[];
   try{
    if(demoMode)ownerRows=records.filter(row=>row.kind==='salida'&&row.owner_id===profile.id&&row.work_date===recordDate);
    else{
     if(!supabase)throw new Error('Supabase no está configurado.');
     setBusy(true);
     const {data,error:readError}=await supabase.from('work_records').select('*').eq('owner_id',profile.id).eq('kind','salida').eq('work_date',recordDate).order('created_at',{ascending:true});
     if(readError)throw readError;
     ownerRows=(data||[]) as Report[];
    }
   }catch(e){setError(e instanceof Error?e.message:'No se pudo comprobar la Salida de esta fecha.');return}
   finally{if(!demoMode)setBusy(false)}
   if(ownerRows.length){
    setRecords(previous=>[...ownerRows,...previous.filter(row=>!ownerRows.some(item=>item.id===row.id))]);
    const existing=groupSalidaJourneys(ownerRows);
    if(!existing.length){openEditor(ownerRows[0],ownerRows);return}
    if(existing.length){
     openEditor(existing[0],ownerRows);
     setNotice('Ya existe una Salida para esta jornada. Abrimos el reporte para que agregues o revises todos sus desplazamientos.');
     setError('');
     return;
    }
   }
  }
  if(kind==='acompanamiento'){const existing=records.find(row=>row.kind==='acompanamiento'&&row.owner_id===profile.id&&row.work_date===recordDate);if(existing){openEditor(existing);setNotice('Ya existe un Acompañamiento para esta fecha. Abrimos el registro existente.');setError('');return;}}
  const e=blank(kind,recordDate,profile.id,profile.department_id);
  planningKeys.current.clear();setPlanningTasks([]);setExecutionConflict(null);setReviewComment('');originalJourneyActivities.current=[];
  if(kind==='tareo'&&executionReady){e.execution_version=1;e.jornada_date=recordDate;e.end_date=recordDate;e.client_request_id=crypto.randomUUID();}
  const initialActivities:Partial<Report>[]=kind==='tareo'&&executionReady?[e]:[];
  setJourneyActivities(initialActivities);
  editorBaseline.current=operationalFormSnapshot(e,initialActivities,[],'');
  setEditor(e);setError('');
 }
 const nav:[View,string,typeof Activity][]=[['inicio','Inicio',LayoutDashboard],['tareo','Tareo diario',Clock3],['salida','Salidas',Truck],['acompanamiento','Acompañamiento',Users],['metas','Metas y excepciones',CalendarDays],['reportes','Reportes',BarChart3]];
 const canDashboard=!demoMode&&accessState==='active'&&isAdmin&&profile?.active===true&&profile.approval_status==='approved';
 if(canDashboard)nav.splice(nav.findIndex(([v])=>v==='reportes'),0,['dashboard','Dashboard',ChartSpline]);
 const pendingCount=profiles.filter(p=>approvalStatus(p)==='pending').length;
 if(isAdmin)nav.push(['catalogos','Catálogos',Settings2],['personas','Administración de usuarios',ShieldCheck]);
 if(!demoMode&&(accessState==='initializing'||accessState==='loadingProfile'))return <main className="session-screen" role="status" aria-live="polite"><div className="session-screen-backdrop"/><section className="session-card"><div className="logo-mark"><img src="/tecsurgo-logo.png" alt=""/></div><h1>Tecsur<span>Go</span></h1><span className="session-spinner" aria-hidden="true"/><p>Verificando tu sesión...</p></section></main>;
 if(accessState!=='active'||!profile)return <main className="login-page"><section className="login-frame"><div className="login-brand"><div className="logo-mark"><img src="/tecsurgo-logo.png" alt=""/></div><h1>Tecsur<span>Go</span></h1><div className="brand-lines"><span><ShieldCheck size={18}/> Permisos reales por usuario</span><span><Cloud size={18}/> Registros centralizados</span><span><Activity size={18}/> Registro rápido desde campo</span></div></div><div className="login-main"><span className="eyebrow">PLATAFORMA OPERATIVA</span><h2>{accessState==='error'?'No se pudo verificar el acceso':accessState==='pending'?'Solicitud pendiente de aprobación':accessState==='inactive'&&profile?`Acceso ${approvalLabels[approvalStatus(profile)].toLowerCase()}`:'Bienvenido a tu jornada'}</h2><p>{accessState==='error'?'Comprueba tu conexión y vuelve a intentarlo.':session&&!demoMode?'Tu identidad se verifica con Google. El acceso operativo requiere aprobación de un administrador activo.':'Ingresa con tu cuenta de Google para solicitar acceso a TecsurGo.'}</p>{!configured&&<div className="hint">Configuración pendiente: copia <code>.env.example</code> a <code>.env.local</code> y añade los datos de Supabase.</div>}{!demoMode&&!session&&accessState!=='error'&&<button className="btn primary full" onClick={logIn} disabled={!configured}><ShieldCheck size={18}/> Continuar con Google</button>}{session&&<button className="btn subtle full" onClick={()=>supabase?.auth.signOut()}>Salir de esta cuenta</button>}{accessState==='error'&&<button className="btn primary full" onClick={()=>void retryAccess()}>Reintentar verificación</button>}{session&&(accessState==='pending'||accessState==='inactive')&&<button className="btn light full" disabled={busy} onClick={()=>void load()}>Actualizar estado de solicitud</button>}{session&&accessState==='pending'&&profile&&<NewUserRegistration key={profile.id} profile={profile} email={session.user.email||profile.email} onStatusCheck={()=>load()}/>} {demoAllowed&&!session&&<><div className="or">Vista previa local de desarrollo</div><div className="demo-roles">{(['supervisor','jefe','asistente_operativo','admin'] as Role[]).map(r=><button key={r} className="btn light" onClick={()=>{if(!demoAllowed)return;setDemo(true);setDemoRole(r);setView('inicio')}}>{roles[r]} <ChevronRight size={16}/></button>)}</div><small>Datos ficticios. Disponible únicamente en desarrollo.</small></>}{error&&<p className="validation">{error}</p>}</div></section></main>;
 return <Directory.Provider value={directory.rows}><div className="app-shell">{mobileMenu&&<><button className="sidebar-backdrop" aria-label="Cerrar menú tocando fuera" onClick={closeMobileMenu}/><section className="mobile-more" id="mobile-more" aria-label="Más opciones"><div className="mobile-more-head"><div><strong>Más opciones</strong><small>{profile.full_name} · {roles[role]}</small></div><button className="icon-button" aria-label="Cerrar menú" onClick={closeMobileMenu}><X size={19}/></button></div>{nav.filter(([v])=>v==='metas'||v==='dashboard'||v==='catalogos'||v==='personas').map(([v,label,Icon])=><button key={v} className={'mobile-more-link '+(view===v?'current':'')} onClick={()=>requestView(v)}><Icon size={18}/><span>{label}</span>{v==='personas'&&pendingCount>0&&<span className="pending-users-badge">{pendingCount}</span>}</button>)}<button className="mobile-more-link" onClick={requestSignOut}><LogOut size={18}/><span>Cambiar cuenta</span></button></section></>}<aside className="sidebar"><div className="sidebar-brand"><div className="logo-mark small"><img src="/tecsurgo-logo.png" alt=""/></div><div><strong>TecsurGo</strong></div></div><div className="nav-group"><span className="nav-caption">ESPACIO DE TRABAJO</span>{nav.map(([v,label,Icon])=><button key={v} className={'nav-link '+(view===v?'current':'')} onClick={()=>requestView(v)}><Icon size={18}/>{label}{v==='personas'&&pendingCount>0&&<span className="pending-users-badge" aria-label={`${pendingCount} solicitudes pendientes`}>{pendingCount}</span>}</button>)}</div><div className="sidebar-bottom"><span className="avatar">{profile.full_name.slice(0,1)}</span><div><strong>{profile.full_name}</strong><small>{roles[role]}</small></div></div></aside><main className="app-main"><header className="topbar"><div className="topbar-left"><span>TecsurGo <span className="top-sep">/</span> {nav.find(n=>n[0]===view)?.[1]}</span></div><div className="topbar-right">{isAdmin&&<button className="admin-pending-button" onClick={()=>requestView('personas')}>{pendingCount} pendientes</button>}<span className="mode-pill">{demoMode?'VISTA DEMO':'CONECTADO'}</span>{buildVersion&&<span className="app-version" title={`Código desplegado: ${__APP_BUILD_VERSION__}`}>VERSIÓN {buildVersion}</span>}{busy&&<span className="loader-dot"/>}<button className="btn subtle" onClick={requestSignOut}><LogOut size={16}/> Cambiar cuenta</button></div></header><div className={view==='dashboard'?'workspace dash-workspace':showTracking?"workspace tracking-dashboard":"workspace"} key={view}><div className="page-head" hidden={view==='dashboard'}><div><span className="eyebrow">{isAdmin?'GESTIÓN GENERAL':isJefe?'CONTROL DE SECCIÓN':isAssistant?'SEGUIMIENTO DEPARTAMENTAL':'MI JORNADA'}</span><h1>{view==='inicio'?'Resumen de trabajo':nav.find(n=>n[0]===view)?.[1]}</h1><p>{view==='inicio'?(isAssistant?(reviewDeps.length?'Seguimiento y observación de envíos autorizados.':'Seguimiento departamental · Solo lectura operativa.'):(isAdmin||isJefe)?'Centro de control operativo · Consulta el avance de los supervisores.':'Consulta el avance y registra tu trabajo del día.'):view==='reportes'?'Consulta y exporta la información permitida por tu perfil.':view==='metas'?'Selecciona una fecha para consultar el mes y su trimestre.':view==='catalogos'?'Listas únicas administrables para los tres formatos.':view==='personas'?'Aprobar y organizar cuentas Google autorizadas.':'Selecciona una fila para editar o utiliza Nuevo registro.'}</p></div><div className="head-tools"><label className="date-wrap"><CalendarDays size={17}/><input type="date" value={date} onChange={e=>{setDate(e.target.value);if(e.target.value)setSelectedMonth(e.target.value.slice(0,7))}}/></label>{view==='reportes'&&<button className="btn primary" onClick={()=>{setExportError('');setExportOpen(true)}}><Download size={17}/> Exportar Excel</button>}{!isAssistant&&(['tareo','salida','acompanamiento'] as string[]).includes(view)&&<button className="btn primary" onClick={()=>newEditor(view as Kind)}><Plus size={17}/> Nuevo</button>}</div></div>
 {draftAvailable&&!editor&&!isAssistant&&<div className="draft-banner"><span>Hay un formulario pendiente en este dispositivo.</span><button className="btn light" onClick={restoreDraft}>Retomar registro</button><button className="icon-button" onClick={discardDraft} title="Descartar borrador"><X size={16}/></button></div>}{notice&&<div className="success-banner" role="status" style={saveConfirmation.test(notice)?{position:'fixed',zIndex:1500,top:16,left:'50%',transform:'translateX(-50%)',width:'min(420px,92vw)',background:/enviad/i.test(notice)?'#086448':'#10548a',color:'white',fontSize:15,overflowWrap:'anywhere'}:undefined}><Check size={16}/>{notice}<button onClick={()=>setNotice('')}><X size={16}/></button></div>}{authWarning&&!editor&&<div className="validation" role="status">{authWarning}<button className="btn light" onClick={()=>void load()}>Reintentar</button><button aria-label="Cerrar aviso" onClick={()=>setAuthWarning('')}><X size={16}/></button></div>}{error&&!editor&&<div className="validation">{error}<button onClick={()=>setError('')}><X size={16}/></button></div>}
 {(view==='inicio'||view==='reportes')&&<section className="stats"><div className="stat"><div className="stat-icon slate"><ClipboardList/></div><div><strong>{stats.total}</strong><span>Registros</span></div></div><div className="stat"><div className="stat-icon teal"><Clock3/></div><div><strong>{formatDuration(stats.horas)}</strong><span>Horas de tareo</span></div></div><div className="stat"><div className="stat-icon orange"><FileSpreadsheet/></div><div><strong>{stats.enviados}</strong><span>Por revisar</span></div></div><div className="stat"><div className="stat-icon green"><ShieldCheck/></div><div><strong>{stats.aprobados}</strong><span>Aprobados</span></div></div>{showTracking&&<div className="stat"><div className="stat-icon slate"><ClipboardList/></div><div><strong>{stats.borradores}</strong><span>Borradores</span></div></div>}</section>}
 {view==='inicio'&&!isAssistant&&<section className="quick-actions">{(['tareo','salida','acompanamiento'] as Kind[]).map(k=>{const Icon=kindIcons[k];return <button key={k} className="quick-card" onClick={()=>requestView(k,()=>void newEditor(k))}><span className="quick-icon"><Icon size={22}/></span><span><strong>{labels[k]}</strong><small>Nuevo registro</small></span><ChevronRight size={17}/></button>})}</section>}
{view==='inicio'&&<div style={{display:'flex',gap:8,flexWrap:'wrap'}}> {view==='inicio'&&<button className="btn light" onClick={()=>requestView('metas')}><CalendarDays size={17}/> {role==='supervisor'?'Consultar mis metas':'Ver metas y excepciones'}</button>}
 {view==='inicio'&&isAdmin&&!demoMode&&<AdminRanking key={profile.id} user={profile.id} month={peruNow().date.slice(0,7)} departments={departmentOptions} people={profiles.filter(p=>p.active&&p.role==='supervisor'&&approvalStatus(p)==='approved')}/>}</div>}
 {view==='inicio'&&!demoMode&&role==='supervisor'&&<PersonalCalendar key={profile.id} person={profile} records={allowed}
   today={peruNow().date} busy={busy} refresh={()=>void load()} edit={(kind,day)=>void startOnDate(kind,day)}/>}
 {view==='inicio'&&!demoMode&&(role==='supervisor'||role==='jefe')&&profile.section_id&&date.slice(0,7)&&date.slice(0,7)<=peruNow().date.slice(0,7)&&<SectionRanking key={[profile.id,role,profile.department_id,profile.section_id,date.slice(0,7)].join(':')} month={date.slice(0,7)} section={sectionNames.get(profile.section_id)||'Mi sección'}/>}
 {view==='metas'&&<Goals key={[profile.id,role,profile.department_id,profile.section_id,date.slice(0,7)].join(':')} profile={profile} deps={deps} sections={sectionNames} month={date.slice(0,7)||peruNow().date.slice(0,7)} today={peruNow().date}/>}
 {view==='dashboard'&&(canDashboard?<DashboardBoundary><Suspense fallback={<p role="status">Abriendo Dashboard…</p>}><Dashboard key={profile.id} today={peruNow().date} records={allowed} departments={deps} sections={sectionNames} refresh={()=>void load()} busy={busy}/></Suspense></DashboardBoundary>:<button className="btn light" onClick={()=>requestView('inicio')}>Volver a Inicio</button>)}
 {view!=='dashboard'&&view!=='metas'&&view!=='catalogos'&&view!=='personas'&&<div className={showTracking?"table-card tracking-home":showModuleStatus?"table-card module-status-home":"table-card"}><div className="table-head"><div><h2>{view==='inicio'?'Actividad reciente':view==='reportes'?'Consulta y consolidación':nav.find(n=>n[0]===view)?.[1]}</h2><small>{visible.length} registros visibles · Solo información autorizada</small></div><div className="filters"><input aria-label="Buscar" placeholder="Buscar SST, actividad..." value={query} onChange={e=>setQuery(e.target.value)}/><label className="tracking-filter"><span aria-hidden="true">Departamento</span><select aria-label="Departamento" value={departmentFilter} onChange={e=>{setDepartmentFilter(e.target.value);setSectionFilter('');setSupervisorFilter('')}}><option value="">Todos los departamentos</option>{departmentOptions.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label><label className="tracking-filter"><span aria-hidden="true">Sección</span><select aria-label="Sección" value={sectionFilter} disabled={!sectionOptions.length} onChange={e=>{setSectionFilter(e.target.value);setSupervisorFilter('')}}><option value="">Todas las secciones</option>{sectionOptions.map(section=><option key={section.id} value={section.id}>{section.name}</option>)}</select></label>{showTracking&&<label className="tracking-filter"><span aria-hidden="true">Supervisor</span><select aria-label="Supervisor" value={supervisorFilter} onChange={e=>setSupervisorFilter(e.target.value)}><option value="">Todos los supervisores</option>{trackingPeople.map(person=><option key={person.id} value={person.id}>{person.full_name}</option>)}</select></label>}<label className="tracking-filter"><span aria-hidden="true">Periodo</span><select aria-label="Periodo" value={scope} onChange={e=>{const next=e.target.value;setScope(next);if(next==='mes')setSelectedMonth(date.slice(0,7)||currentMonth)}}><option value="dia">Día</option><option value="mes">Mes</option><option value="todo">Todo</option></select></label>{showStatusFilter&&<label className="tracking-filter"><span aria-hidden="true">Estado</span><select aria-label="Estado" value={statusFilter} onChange={e=>setStatusFilter(e.target.value as RecordStatusFilter)}><option value="">Todos los estados</option><option value="borrador">Borrador</option><option value="enviado">Enviado / Por revisar</option><option value="observado">Observado</option><option value="aprobado">Aprobado</option>{view!=='acompanamiento'&&<option value="mixed">Estados mixtos</option>}</select></label>}{scope==='mes'&&<label className="tracking-filter"><span aria-hidden="true">Mes</span><select aria-label="Mes" value={selectedMonth} onChange={e=>setSelectedMonth(e.target.value)}>{monthOptions.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</select></label>}</div></div>{showTracking&&<section aria-label="Seguimiento por supervisor" className="supervisor-tracking">
  <SupervisorCalendar key={[profile.id,role,profile.department_id,profile.section_id].join(':')}
    people={trackingPeople.filter(person=>!supervisorFilter||person.id===supervisorFilter)}
    records={allowed} deps={deps} busy={busy} refresh={()=>void load()} today={peruNow().date}
    anchor={scope==='mes'&&selectedMonth&&selectedMonth<currentMonth?selectedMonth+'-01':scope==='dia'&&date&&date<=peruNow().date?date:peruNow().date}
    showRecords={(id,day)=>{
      setSupervisorFilter(id);setQuery('');setStatusFilter('');setDate(day);setScope('dia');
      requestAnimationFrame(()=>Array.from(document.querySelectorAll<HTMLElement>('.tracking-home .rows-desktop,.tracking-home .rows-mobile')).find(el=>el.offsetWidth)?.scrollIntoView?.({block:'start'}));
    }}/>
  {supervisorFilter&&<button className="btn subtle" onClick={()=>setSupervisorFilter('')}>Ver todos los supervisores</button>}
  <details className="sc-totals"><summary>Totales de Actividad reciente · {trackingRows.length} supervisores</summary>
  <div className="tracking-summary" aria-label="Resumen de supervisores filtrados"><div><Users size={16} aria-hidden="true"/><strong>{trackingRows.length}</strong><span>Supervisores</span></div>{([["tareo","Tareo",Clock3],["salida","Salidas",Truck],["acompanamiento","Acomp.",Users]] as const).map(([key,label,Icon])=><div key={key}><Icon size={16} aria-hidden="true"/><strong>{trackingRows.reduce((sum,row)=>sum+row.counts[key],0)}</strong><span>{label}</span></div>)}</div>
  <div className="tracking-table-wrap"><table className="tracking-table" role="table"><thead role="rowgroup"><tr role="row">{["Supervisor / Departamento / Sección","Tareo","Salidas","Acomp.","Borradores","Por revisar","Observados","Aprobados","Acción"].map(label=><th scope="col" role="columnheader" key={label}>{label}</th>)}</tr></thead><tbody role="rowgroup">{trackingRows.map(({person,counts})=><tr role="row" key={person.id}><td role="cell" className="tracking-person"><span className="tracking-avatar" aria-hidden="true"><Users size={19}/></span><div><strong>{person.full_name}</strong><small>{deps.find(dep=>dep.id===person.department_id)?.name||'Sin departamento'}</small><small>{person.section_name||(person.section_id?'Sección no disponible':'Sin sección')}</small>{counts.mixed>0&&<small className="tracking-mixed">{counts.mixed} jornada(s) con estados mixtos</small>}</div></td>{([["tareo","Tareo"],["salida","Salidas"],["acompanamiento","Acomp."],["borrador","Borradores"],["enviado","Por revisar"],["observado","Observados"],["aprobado","Aprobados"]] as const).map(([key,label])=><td role="cell" key={key} className={"tracking-metric tracking-"+key+(counts[key]>0?" has-value":"")} data-label={label}>{counts[key]}</td>)}<td role="cell" className="tracking-action"><button type="button" className="btn light" onClick={()=>{setSupervisorFilter(person.id);setQuery('')}}>Ver registros <ChevronRight size={14} aria-hidden="true"/></button></td></tr>)}</tbody></table></div>
  {!trackingRows.length&&<p>No hay supervisores visibles con estos filtros.</p>}
  <small className="tracking-note">Conteos de todos los registros autorizados para los filtros seleccionados. Tareo y Salidas cuentan jornadas, no actividades ni desplazamientos. Actualización automática cada 2 minutos aproximadamente con la vista visible; también puedes actualizar manualmente.</small>
  </details>
 </section>}<div className="rows-desktop"><table><thead><tr><th>Fecha</th><th>Formato</th><th>Actividad / SST / INC</th><th>Responsable</th><th>Horario</th><th>Estado</th><th></th></tr></thead><tbody>{visible.map(r=><tr key={r.id} onClick={()=>openEditor(r)}><td>{r.work_date}</td><td>{labels[r.kind]}</td><td><strong>{r.task_detail||'Sin descripción'}</strong><small>{r.sst?referenceLabel(r,deps)+' '+r.sst:''}</small></td><td>{profiles.find(x=>x.id===r.owner_id)?.full_name||'—'}</td><td>{hhmm(r.start_time)} – {hhmm(r.end_time)}{r.execution_end&&peruNow(new Date(r.execution_end)).date!==r.work_date&&<small>Fin: {peruNow(new Date(r.execution_end)).date}</small>}</td><td>{(r.kind==='tareo'||r.kind==='salida')&&r.journey_status_mixed?<span className="status mixed">Estados mixtos</span>:<span className={'status '+r.status}>{statusText[r.status]}</span>}{r.kind==='tareo'&&<small>{r.journey_activity_count||1} actividades · {executionLabels[executionState(r)]}</small>}{r.kind==='salida'&&<small>{r.journey_activity_count||1} desplazamientos en la jornada</small>}</td><td><ChevronRight size={17}/></td></tr>)}</tbody></table></div><div className="rows-mobile">{visible.map(r=><button key={r.id} className="record-tile" onClick={()=>openEditor(r)}><div className="tile-row"><strong>{r.task_detail||labels[r.kind]}</strong>{(r.kind==='tareo'||r.kind==='salida')&&r.journey_status_mixed?<span className="status mixed">Estados mixtos</span>:<span className={'status '+r.status}>{statusText[r.status]}</span>}{r.kind==='tareo'&&<small>{r.journey_activity_count||1} actividades · {executionLabels[executionState(r)]}</small>}{r.kind==='salida'&&<small>{r.journey_activity_count||1} desplazamientos en la jornada</small>}</div><small>{r.work_date} · {labels[r.kind]} {r.sst?'· '+referenceLabel(r,deps)+' '+r.sst:''}</small><div className="tile-row"><span>{hhmm(r.start_time)}–{hhmm(r.end_time)}{r.execution_end&&peruNow(new Date(r.execution_end)).date!==r.work_date&&` · Fin ${peruNow(new Date(r.execution_end)).date}`}</span><ChevronRight size={17}/></div></button>)}</div>{!visible.length&&<div className="empty"><ClipboardList size={28}/><strong>{activeStatusFilter?'Sin registros para el estado seleccionado':'Sin registros para este periodo'}</strong><p>{activeStatusFilter?'Cambia el estado o los demás filtros para consultar otros registros.':'Comienza con uno de los tres formatos.'}</p></div>}</div>}
 {view==='catalogos'&&isAdmin&&<ActivityDirectory deps={deps} source={directory}/>}
 {view==='catalogos'&&isAdmin&&<div className="table-card"><div className="table-head"><h2>Otros catálogos del sistema</h2><button className="btn primary" onClick={()=>setCatalogEditor({kind:'actividad',name:'',active:true})}><Plus size={16}/> Agregar</button></div><div className="catalog-grid">{catalog.map(c=><button className="catalog-item" key={c.id} onClick={()=>setCatalogEditor(c)}><span><strong>{c.name}</strong><small>{c.kind} · {c.active?'Activo':'Inactivo'}</small></span><ChevronRight size={16}/></button>)}</div></div>}
 {view==='personas'&&isAdmin&&<>{import.meta.env.DEV&&<ImportDiagnostics currentUser={profile}/>}<DepartmentAdministration currentUser={profile} departments={deps} demo={demoMode} onChanged={setDeps} onAccessCheck={()=>{if(!demoMode)void load()}}/><ActivityImportPanel currentUser={profile} departments={deps} demo={demoMode}/><PersonnelAdministration departments={deps} profiles={profiles} demo={demoMode} onEnabledChange={setPersonnelEnabled} onAccessCheck={()=>{if(!demoMode)void load()}}/><TeamAdministration profiles={profiles} departments={deps} demo={demoMode} onAccessCheck={()=>{if(!demoMode)void load()}}/>{(demoMode||administrationAvailable)?<UserAdministration currentUser={profile} departments={deps} demo={demoMode} personnelEnabled={!demoMode&&personnelEnabled!==false} initialUsers={profiles} onUsersLoaded={setProfiles} onAccessCheck={()=>{if(!demoMode)void load()}}/>:<div className="info-panel"><ShieldCheck size={21}/><div><strong>Aprobaciones pendientes de activar</strong><p>Las operaciones de aprobación y asignación de usuarios requieren la migración administrativa. El registro de tareos está disponible para las cuentas activas existentes.</p></div></div>}</>}
 {view==='reportes'&&<div className="info-panel"><Database size={21}/><div><strong>Consolidado operativo completo</strong><p>Exporta Tareo, Salidas y Acompañamiento en hojas independientes, con una fila por actividad o detalle. El archivo también conserva los campos originales y datos estructurados para auditoría y análisis.</p></div></div>}
 </div><nav className="mobile-tabs">{nav.filter(([v])=>['inicio','tareo','salida','acompanamiento','reportes'].includes(v)).map(([v,label,Icon])=><button key={v} className={view===v?'on':''} onClick={()=>requestView(v)}><Icon size={20}/><span>{label==='Acompañamiento'?'Acomp.':label==='Tareo diario'?'Tareo':label}</span></button>)}<button className={mobileMenu||view==='dashboard'||view==='metas'||view==='catalogos'||view==='personas'?'on':''} aria-expanded={mobileMenu} aria-controls="mobile-more" onClick={()=>mobileMenu?closeMobileMenu():openMobileMenu()}><Menu size={20}/><span>Más</span></button></nav></main>
 {editor&&<div className={'overlay '+(editor.kind==='tareo'&&executionReady?'overlay-tareo':['salida','acompanamiento'].includes(editor.kind||'')?'operational-form-overlay':'')} onMouseDown={e=>{if(e.target===e.currentTarget)requestCloseEditor()}}><section className={'drawer record-dialog '+(editor.kind==='tareo'&&executionReady?'drawer-tareo':['salida','acompanamiento'].includes(editor.kind||'')?(editor.kind==='salida'?'drawer-operational-v9 drawer-salida-v9':'drawer-operational-v9'):'')} role="dialog" aria-modal="true" aria-label="Editar registro"><div className="drawer-header">
  <div className="record-title">
   {editor.kind==='salida'?<Truck/>:editor.kind==='acompanamiento'?<Users/>:<Clock3/>}
   <h2>{labels[editor.kind||'tareo']}</h2>
   <span className="record-mode">{editorDetailsReadOnly?'Solo lectura':editor.id?'Editar':'Nuevo'}</span>
   <span className={'status '+(editor.status||'borrador')}>{editor.journey_status_mixed?'Estados mixtos':statusText[editor.status||'borrador']}</span>
  </div>
  <IconButton title="Cerrar" onClick={requestCloseEditor}><X size={21}/></IconButton>
 </div><div className="drawer-content">
 {editorDetailsReadOnly&&role==='supervisor'&&editor.status==='enviado'&&<p className="hint">En revisión. Podrás corregir el reporte si el jefe de sección lo devuelve con observaciones.</p>}
 <fieldset className="form-grid record-fields" disabled={editorDetailsReadOnly||busy}>{!(editor.kind==='tareo'&&executionReady)&&<><Field title="Fecha"><input type="date" value={editor.work_date||date} onChange={e=>setEditor({...editor,work_date:e.target.value,...(editor.kind==='tareo'&&executionReady?{jornada_date:e.target.value,end_date:e.target.value}:{} )})}/></Field>{editor.kind==='tareo'&&executionReady?<Field title="Estado de la jornada"><input readOnly value={editor.journey_status_mixed?'Estados mixtos':statusText[editor.status||'borrador']}/></Field>:<Field title="Estado"><select value={editor.status||'borrador'} onChange={e=>setEditor({...editor,status:e.target.value as Status})}><option value="borrador">Borrador</option><option value="enviado">Enviar a revisión</option>{(isAdmin||isJefe)&&<><option value="aprobado">Aprobado</option><option value="observado">Observado</option></>}</select></Field>}<Field title="Supervisor"><input value={profiles.find(p=>p.id===(editor.owner_id||profile.id))?.full_name||profile.full_name} readOnly/></Field><Field title="Unidad"><input list="units" value={editor.unit_name||''} onChange={e=>setEditor({...editor,unit_name:e.target.value})}/><datalist id="units">{catalog.filter(c=>c.kind==='unidad'&&c.active).map(c=><option key={c.id} value={c.name}/>)}</datalist></Field>{!(editor.kind==='tareo'&&executionReady)&&<Field title="Turno"><select value={editor.shift||''} onChange={e=>setEditor({...editor,shift:e.target.value})}><option value="">Seleccionar</option><option>Día 07:30 - 17:30</option><option>Noche 21:30 - 07:30</option><option>Mixto</option></select></Field>}<Field title="Servicio / actividad"><input list="services" value={editor.service_name||''} onChange={e=>setEditor({...editor,service_name:e.target.value})}/><datalist id="services">{catalog.filter(c=>['servicio','actividad'].includes(c.kind)&&c.active).map(c=><option key={c.id} value={c.name}/>)}</datalist></Field>
 </>}<OperationalRecordHeader readOnly={editorDetailsReadOnly} value={editor} owner={profiles.find(item=>item.id===(editor.owner_id||profile.id))||profile} department={deps.find(item=>item.id===(editor.id?editor.department_id:profile.department_id))} onDateChange={work_date=>{if(editor.kind==='tareo'&&executionReady){void changeEditorDate(work_date);return}setEditor({...editor,work_date})}}/>
 {editor.kind==='tareo'&&executionReady
  ?<TareoJourneyFields readOnly={editorDetailsReadOnly} header={editor} activities={journeyActivities} records={reservationReady?reservationRecords:records} catalog={catalog} onChange={setJourneyActivities} reservationReady={reservationReady} departmentName={deps.find(item=>item.id===(editor.id?editor.department_id:profile.department_id))?.name||''}/>
  :<OperationalModuleFields readOnly={editorDetailsReadOnly} departmentName={deps.find(item=>item.id===(editor.id?editor.department_id:profile.department_id))?.name||''} value={editor} records={records} catalog={catalog} onChange={setEditor} executionReady={executionReady} reservationRecords={reservationReady?reservationRecords:[]} planningTasks={planningTasks} onPlanningChange={setPlanningTasks} validation={activityCheck} reservationState={reservationReady?'ready':reservationState} reservationError={reservationError}/>}
 </fieldset>{authWarning&&<div className="validation" role="status">{authWarning}<button className="btn light" onClick={()=>void load()}>Reintentar</button><button aria-label="Cerrar aviso" onClick={()=>setAuthWarning('')}><X size={16}/></button></div>}{error&&<div className="validation">{!busy&&!submitConfirmation&&!deleteConfirmation?<RecordAlert key={attempt.id+error} action={executionConflict?'Registro actualizado en otra sesión':attempt.title} message={error} clear={resetRecordError}/>:error}{executionConflict&&<button className="btn light" disabled={!executionConflict.latest.length} onClick={discardConflictedChanges}>Descartar mis cambios y cargar versión actualizada</button>}</div>}{editor.id&&canReview&&(isAssistant?supports(editor.department_id)&&editor.status==='enviado'&&editor.owner_id!==profile.id&&(editor.kind!=='tareo'||(executionReady&&!editor.journey_status_mixed)):scopedOperationalEditor?operationalReviewAllowed(editor,profile):((editor.kind==='tareo'&&executionReady)?editor.status==='enviado'&&!editor.journey_status_mixed:['enviado','observado'].includes(editor.status||'')))&&<div className="review-comment-field"><label>Motivo de observación <span>(obligatorio al observar)</span><textarea rows={3} value={reviewComment} onChange={e=>setReviewComment(e.target.value)} placeholder="Indica qué debe corregir el supervisor..."/></label></div>}{editor.id&&canReview&&(isAssistant?supports(editor.department_id)&&editor.status==='enviado'&&editor.owner_id!==profile.id&&(editor.kind!=='tareo'||(executionReady&&!editor.journey_status_mixed)):scopedOperationalEditor?operationalReviewAllowed(editor,profile):((editor.kind==='tareo'&&executionReady)?editor.status==='enviado'&&!editor.journey_status_mixed:['enviado','observado'].includes(editor.status||'')))&&<div className="review-actions">{canApprove&&<button className="btn good" disabled={busy||Boolean(executionConflict)} onClick={()=>void approve(editor as Report,'aprobado')}>{editor.kind==='tareo'&&executionReady?'Aprobar jornada':'Aprobar'}</button>}<button className="btn light" disabled={busy||Boolean(executionConflict)||reviewComment.trim().length<10} onClick={()=>void approve(editor as Report,'observado')}>{editor.kind==='tareo'&&executionReady?'Observar jornada':'Observar'}</button></div>}</div><div className="drawer-footer"><button className="btn subtle" onClick={requestCloseEditor}>{editorDetailsReadOnly?'Cerrar':'Cancelar'}</button>{editor.id&&(isAdmin||ownDraft)&&<button type="button" className="btn danger delete-record-button" disabled={busy} onClick={()=>{setDraftCheck('');setDeleteConfirmation(true)}}><Trash2 size={16}/>{ownDraft?'Eliminar borrador':deleteInfo?.buttonLabel||'Eliminar registro'}</button>}{!editorDetailsReadOnly&&<div className="editor-save-actions">{editor.kind==='tareo'&&executionReady&&!reservationReady&&<strong role="status" style={{gridColumn:'1/-1',color:'#824300'}}>{reservationState==='error'?'Envío bloqueado. No se pudieron verificar los horarios. '+reservationError:'Verificando horarios antes de habilitar el envío…'}</strong>}<button className="btn light" disabled={busy||Boolean(executionConflict)} onClick={()=>void saveReport('borrador')}>Guardar borrador</button><button type="button" className="btn primary" disabled={busy||Boolean(executionConflict)||(editor.kind==='tareo'&&executionReady&&!reservationReady)} onClick={requestSubmitReview}><Check size={17}/> Enviar a revisión</button></div>}</div></section></div>}
 {deleteConfirmation&&editor&&(isAdmin||ownDraft)&&deleteInfo&&<div className="delete-confirm-overlay" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget&&!busy)setDeleteConfirmation(false)}} onKeyDown={event=>{if(event.key==='Escape'&&!busy)setDeleteConfirmation(false)}}><section className="delete-confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-confirm-title" aria-describedby="delete-confirm-message"><span className="delete-confirm-icon"><Trash2 size={23}/></span><h2 id="delete-confirm-title">{ownDraft?'¿Eliminar este borrador?':'Confirmar eliminación'}</h2><p id="delete-confirm-message">{ownDraft?<>Vas a eliminar el borrador completo de {deleteInfo.label} del {deleteInfo.dateLabel.split('-').reverse().join('/')}. Incluye {deleteInfo.count} {deleteInfo.countLabel}. {deleteInfo.extra} Perderás los cambios sin guardar. Esta acción no se puede deshacer.</>:<>¿Estás seguro de eliminar esta {deleteInfo.label}? Se eliminarán {deleteInfo.count} {deleteInfo.countLabel} de la jornada seleccionada. {deleteInfo.extra} Los cambios que no hayas guardado se descartarán.</>}</p><div className="delete-confirm-summary"><strong>{deleteInfo.label.charAt(0).toUpperCase()+deleteInfo.label.slice(1)}</strong><span>Fecha: {deleteInfo.dateLabel}</span><span>Responsable: {deleteInfo.ownerLabel}</span><span>Departamento: {deleteInfo.departmentLabel}</span><span>Estado: {deleteInfo.statusLabel}</span><small>{deleteInfo.recordTitle}</small><small>La auditoría conservará los datos anteriores y quién realizó la eliminación.</small></div>{ownDraft&&<label style={{display:'flex',alignItems:'center',gap:10,paddingBlock:12,fontWeight:600}}><input type="checkbox" style={{width:20,height:20,flexShrink:0}} checked={draftConfirmed} disabled={busy} onChange={e=>setDraftCheck(e.target.checked?draftSignature:'')}/>Revisé la fecha y quiero eliminar todo este borrador.</label>}<div className="delete-confirm-actions"><button type="button" className="delete-confirm-cancel" autoFocus disabled={busy} onClick={()=>setDeleteConfirmation(false)}>Conservar registro</button><button type="button" className="delete-confirm-accept" disabled={busy||deleteConfirmationLock.current||(!isAdmin&&!draftConfirmed)} onClick={()=>void confirmDeleteEditorRecord()}>{busy?'Eliminando...':ownDraft?'Sí, eliminar borrador':'Sí, eliminar definitivamente'}</button></div></section></div>}
 {submitConfirmation&&editor&&<div className="submit-confirm-overlay" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)cancelSubmitReview()}} onKeyDown={event=>{if(event.key==='Escape')cancelSubmitReview()}}><section className="submit-confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="submit-confirm-title" aria-describedby="submit-confirm-message"><span className="submit-confirm-icon"><ShieldCheck size={23}/></span><h2 id="submit-confirm-title">Confirmar envío a revisión</h2><p id="submit-confirm-message">¿Estás seguro de enviar {editor.kind==='tareo'?(executionReady?'esta jornada de Tareo':'este registro de Tareo'):editor.kind==='salida'?'este reporte de Salidas':'este registro de Acompañamiento'} a revisión? Después de enviarlo, quedará bloqueado y ya no podrás editarlo. Solo podrás corregirlo si el revisor te lo devuelve con observaciones.</p><div className="submit-confirm-actions"><button type="button" className="submit-confirm-cancel" autoFocus disabled={busy} onClick={cancelSubmitReview}>Cancelar</button><button type="button" className="submit-confirm-accept" disabled={busy||submitConfirmationLock.current} onClick={()=>void confirmSubmitReview()}>{busy?'Enviando...':'Sí, enviar a revisión'}</button></div></section></div>}
 {pendingLeave&&<div className="unsaved-changes-overlay" onMouseDown={event=>{if(event.target===event.currentTarget)setPendingLeave(null)}}><section className="unsaved-changes-dialog" role="alertdialog" aria-modal="true" aria-labelledby="unsaved-changes-title" aria-describedby="unsaved-changes-message"><button className="unsaved-changes-close" aria-label="Seguir editando" onClick={()=>setPendingLeave(null)}><X size={20}/></button><h2 id="unsaved-changes-title">Tienes cambios sin guardar</h2><p id="unsaved-changes-message">Si sales de este formulario, perderás la información que todavía no has guardado. Puedes seguir editando o descartar los cambios para continuar.</p><div className="unsaved-changes-actions"><button className="unsaved-changes-keep" autoFocus onClick={()=>setPendingLeave(null)}>Seguir editando</button><button className="unsaved-changes-discard" onClick={continueWithoutSaving}>Descartar y continuar</button></div></section></div>}
 <ReportExportCenter open={exportOpen} busy={exportBusy} error={exportError} departments={departmentOptions} profiles={profiles} supervisors={role==='supervisor'?[profile]:profiles.filter(person=>person.role==='supervisor'&&person.active&&approvalStatus(person)==='approved'&&(isAdmin||supports(person.department_id)||person.department_id===profile.department_id)&&(!isJefe||!profile.section_id||person.section_id===profile.section_id))} initial={{period:scope as ReportExportSelection['period'],date,month:selectedMonth,departmentId:departmentFilter,sectionId:sectionFilter,supervisorId:supervisorFilter,status:'todos'}} onClose={()=>{if(!exportBusy)setExportOpen(false)}} onExport={selection=>void exportSelected(selection)}/>
 {catalogEditor&&<div className="overlay"><section className="mini-modal"><div className="modal-title"><h2>Catálogo</h2><IconButton title="Cerrar" onClick={()=>setCatalogEditor(null)}><X/></IconButton></div><Field title="Tipo"><select value={catalogEditor.kind||'actividad'} onChange={e=>setCatalogEditor({...catalogEditor,kind:e.target.value})}>{['actividad','unidad','servicio','contratista','capataz','turno'].map(s=><option key={s}>{s}</option>)}</select></Field><Field title="Nombre"><input value={catalogEditor.name||''} onChange={e=>setCatalogEditor({...catalogEditor,name:e.target.value})}/></Field><Field title="Departamento"><select value={catalogEditor.department_id||''} onChange={e=>setCatalogEditor({...catalogEditor,department_id:e.target.value||null})}><option value="">Todos</option>{deps.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></Field><Field title="Estado"><select value={catalogEditor.active?'activo':'inactivo'} onChange={e=>setCatalogEditor({...catalogEditor,active:e.target.value==='activo'})}><option value="activo">Activo</option><option value="inactivo">Inactivo</option></select></Field><button className="btn primary full" onClick={()=>void saveCatalog()}>Guardar catálogo</button></section></div>}

 {updateRequired&&<div className="version-update-overlay" role="alertdialog" aria-modal="true" aria-labelledby="version-update-title"><section className="version-update-card"><div className="version-update-icon"><RefreshCw size={24}/></div><span className="version-update-kicker">ACTUALIZACIÓN OBLIGATORIA</span><h2 id="version-update-title">Hay una versión nueva de TAREO360</h2><p>Esta pestaña está usando la versión {buildVersion}. La versión disponible es {latestBuild}. Actualiza para continuar trabajando.</p><p className="version-update-safe">Los registros que ya guardaste se mantienen en el sistema. Si tienes un formulario abierto, conservaremos una copia temporal en esta pestaña para recuperarla después de actualizar.</p><button className="btn primary full" disabled={busy} onClick={refreshForLatestVersion}>{busy?'Terminando una operación en curso...':'Actualizar aplicación'}</button></section></div>}

 </div></Directory.Provider>
}
