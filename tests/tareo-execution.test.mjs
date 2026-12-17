import {test,before} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
let api,closing,remote;
before(async()=>{
 const load=async(path)=>{const b=await build({entryPoints:[path],bundle:true,format:'cjs',platform:'node',write:false});const m={exports:{}};new Function('module','exports',b.outputFiles[0].text)(m,m.exports);return m.exports};
 api=await load('src/tareoExecution.ts');closing=await load('src/monthlyClosing.ts');remote=await load('src/tareoExecutionApi.ts');
});
const blank={id:'',kind:'tareo',owner_id:'s',department_id:'d',work_date:'2025-03-01',jornada_date:'2025-03-01',end_date:'2025-03-01',task_detail:'Sintético',status:'borrador',start_time:'',end_time:''};
const prepare=(patch={})=>api.prepareActivity({...blank,...patch});
test('referencia de Tareo cambia a INC en Emergencia y conserva SST en otros departamentos',()=>{
 assert.equal(api.tareoReferenceInfo('Emergencia Redes BT-MT').type,'INC');
 assert.equal(api.tareoReferenceInfo('Obras BT').type,'SST');
 assert.match(api.tareoReferenceInfo('Emergencia Redes BT-MT').hint,/opcional hasta que Operaciones apruebe/i);
 assert.match(api.tareoReferenceInfo('Obras BT').hint,/opcional hasta que Operaciones apruebe/i);
 assert.equal(api.normalizeTareoReference('INC 1901684968','INC'),'1901684968');
 assert.equal(api.normalizeTareoReference(' 5040887 ','SST'),'5040887');
});
test('reglas de parámetros permiten borradores y exigen actividad A y detalle al enviar',()=>{
 assert.equal(api.tareoActivityProblem({...blank,parameter:'A',status:'borrador'},false),null);
 assert.match(api.tareoActivityProblem({...blank,parameter:'A',task_detail:'Supervisión',status:'enviado'},true),/actividad operativa/i);
 assert.equal(api.tareoActivityProblem({...blank,parameter:'A',service_name:'Supervisión',task_detail:'Frente BT',status:'enviado'},true),null);
 assert.match(api.tareoActivityProblem({...blank,parameter:'B',task_detail:'',status:'enviado'},true),/punto de salida y el destino/i);
 assert.equal(api.tareoActivityProblem({...blank,parameter:'F',task_detail:'Almuerzo',status:'enviado'},true),null);
 assert.match(api.tareoActivityProblem({...blank,parameter:'F',task_detail:'Almuerzo',sst:'5040887'},false),/no admite actividad operativa ni SST\/INC/i);
 assert.match(api.tareoActivityProblem({...blank,parameter:'F',task_detail:'',status:'borrador'},false),/automáticamente como Almuerzo/i);
});
test('la fecha de Tareo admite hoy y fechas pasadas, pero rechaza vacíos, inválidos y futuros',()=>{
 assert.equal(api.tareoJourneyDateProblem('2025-03-01','2025-03-01'),null);
 assert.equal(api.tareoJourneyDateProblem('2025-02-28','2025-03-01'),null);
 assert.match(api.tareoJourneyDateProblem('2025-03-02','2025-03-01'),/no puede ser futura/i);
 assert.match(api.tareoJourneyDateProblem('','2025-03-01'),/Selecciona la fecha/i);
 assert.match(api.tareoJourneyDateProblem('2025-02-30','2025-03-01'),/no es válida/i);
});
test('cambiar la fecha de jornada conserva el desplazamiento de fecha de fin',()=>{
 assert.equal(api.rebaseJourneyEndDate('2025-03-01','2025-03-01','2025-03-10'),'2025-03-10');
 assert.equal(api.rebaseJourneyEndDate('2025-03-03','2025-03-01','2025-03-10'),'2025-03-12');
});
test('planificada, abierta y finalizada derivan estados independientes de revisión',()=>{
 const planned=prepare();assert.equal(planned.execution_start,null);assert.equal(api.executionState(planned),'planned');
 const running=prepare({start_time:'04:00'});assert.equal(running.execution_start,'2025-03-01T09:00:00.000Z');assert.equal(running.duration_minutes,null);assert.equal(api.executionState(running),'running');
 const done=prepare({start_time:'04:00',end_time:'06:00',status:'enviado'});assert.equal(done.duration_minutes,120);assert.equal(api.executionState(done),'finished');
 assert.throws(()=>prepare({start_time:'04:00',status:'enviado'}),/Completa/);
});
test('medianoche requiere fecha explícita de fin y admite más de 24 horas sin modulo',()=>{
 assert.throws(()=>prepare({start_time:'23:00',end_time:'02:00'}),/posterior/);
 assert.equal(prepare({start_time:'23:00',end_time:'02:00',end_date:'2025-03-02'}).duration_minutes,180);
 assert.equal(prepare({start_time:'04:00',end_time:'06:00',end_date:'2025-03-02'}).duration_minutes,1560);
 for(const patch of [{start_time:'24:00'},{work_date:'2025-02-30'},{end_time:'06:00'},{jornada_date:'2025-03-02'}])assert.throws(()=>prepare(patch));
});
test('horas futuras no se presentan como ejecución',()=>{
 assert.throws(()=>prepare({work_date:'2035-01-01',jornada_date:'2035-01-01',end_date:'2035-01-01',start_time:'08:00'}),/futuro/);
});
test('siguiente intervalo salta varias reservas y conserva la duración',()=>{
 const first=prepare({id:'1',start_time:'08:00',end_time:'10:00'});
 const second=prepare({id:'2',start_time:'10:00',end_time:'12:00'});
 const proposed=prepare({start_time:'09:00',end_time:'11:00'});
 assert.deepEqual(api.nextAvailableInterval([second,first],proposed),{startDate:'2025-03-01',startTime:'12:00',endDate:'2025-03-01',endTime:'14:00'});
 assert.equal(api.activityConflict([first,second],prepare({start_time:'12:00',end_time:'14:00'})),null);
});
test('cruces abarcan fechas y jornadas distintas; límites consecutivos y otros supervisores permitidos',()=>{
 const night=prepare({id:'night',start_time:'23:00',end_time:'02:00',end_date:'2025-03-02'});
 const next=prepare({work_date:'2025-03-02',start_time:'01:00',end_time:'03:00',end_date:'2025-03-02'});
 assert.match(api.activityConflict([night],next),/2025-03-01 23:00/);
 assert.ok(api.activityConflict([night],prepare({start_time:'23:00',end_time:'02:00',end_date:'2025-03-02'})));
 assert.ok(api.activityConflict([night],prepare({start_time:'22:00',end_time:'03:00',end_date:'2025-03-02'})));
 assert.equal(api.activityConflict([night],prepare({...next,start_time:'02:00'})),null);
 assert.equal(api.activityConflict([night],{...next,owner_id:'otro'}),null);
 assert.equal(api.activityConflict([night],{...next,id:'night'}),null);
});
test('sugerencia no usa reloj actual en retroactivos ni depende de orden de creación',()=>{
 const now=new Date('2026-11-13T15:00:00Z');assert.equal(api.suggestedStart([],blank,now),null);
 const one=prepare({id:'1',start_time:'04:00',end_time:'06:00'}),two=prepare({id:'2',start_time:'08:00',end_time:'09:00'});
 assert.deepEqual(api.suggestedStart([two,one],blank,now),{date:'2025-03-01',time:'09:00'});
 assert.equal(api.suggestedStart([prepare({id:'3',start_time:'04:00'})],blank,now),null);
 assert.deepEqual(api.suggestedStart([],{...blank,work_date:'2026-11-13',jornada_date:'2026-11-13'},now),{date:'2026-11-13',time:'10:00'});
});
test('legado nocturno conserva interpretación del turno al abrirlo sin reescribirlo',()=>{
 const legacy={...blank,id:'legacy',shift:'Noche 21:30 - 07:30',start_time:'01:00',end_time:'02:00'};
 const before=structuredClone(legacy),editor=api.editActivity(legacy);
 assert.equal(editor.work_date,'2025-03-02');assert.equal(editor.jornada_date,'2025-03-01');assert.equal(editor.end_date,'2025-03-02');assert.deepEqual(legacy,before);
 assert.equal(prepare(editor).duration_minutes,60);
});
test('la jornada agrupa solo actividades del mismo supervisor y fecha, ordenadas por inicio',()=>{
 const one=prepare({id:'1',start_time:'09:00'}),two=prepare({id:'2',start_time:'07:00'});
 const otherOwner={...one,id:'3',owner_id:'otro'},otherDay={...one,id:'4',jornada_date:'2025-03-02'};
 assert.deepEqual(api.journeyActivities([one,otherDay,two,otherOwner],one).map(x=>x.id),['2','1']);
});
test('cierre configurable solo simula calendario validado y excepción independiente',()=>{
 assert.deepEqual(closing.previewClosing(closing.defaultClosingConfiguration,'2030-02',[],'s'),{enforced:false,deadline:null,wouldBeClosed:false});
 const days=[1,2,3,4,5,6].map(n=>({date:'2030-03-0'+n,working:![2,3,4].includes(n),validated:true,source:'Calendario sintético'}));
 const cfg={mode:'preview',timeZone:'America/Lima',workingDays:3,calendarVersion:'sintetico-v1'};
 const result=closing.previewClosing(cfg,'2030-02',days,'s',[],new Date('2030-04-01'));assert.equal(result.deadline,'2030-03-06T23:59:59.999-05:00');assert.equal(result.enforced,false);assert.equal(result.wouldBeClosed,true);
 assert.throws(()=>closing.previewClosing(cfg,'2030-02',[],'s'),/Calendario/);
 const exception={ownerId:'s',month:'2030-02',until:'2030-03-08T23:59:59-05:00',approvedBy:'jefe',reason:'Excepción de prueba documentada',approvalId:'synthetic'};
 assert.equal(closing.previewClosing(cfg,'2030-02',days,'s',[exception]).deadline,exception.until);
 assert.throws(()=>closing.previewClosing(cfg,'2030-02',days,'s',[{...exception,approvedBy:'s'}]),/independiente/);
});
test('capacidad ausente falla cerrada y guardado no recurre al esquema antiguo',async()=>{
 const client={rpc:async()=>({data:null,error:{message:'Función no instalada'}})};
 assert.equal(await remote.executionAvailable(client),false);
 await assert.rejects(remote.saveActivities(client,[prepare({client_request_id:'test'})],{id:'s',department_id:'d',active:true,role:'supervisor'}),/no instalada/);
});
test('las escrituras RPC envían la compilación aprobada para guardar y revisar',async()=>{
 const calls=[];
 const client={rpc:async(name,args)=>{calls.push({name,args});return {data:name==='save_tareo_journey'?[{id:'saved',execution_version:1,owner_id:'s',jornada_date:'2025-03-01'}]:[{id:'reviewed',execution_version:1,owner_id:'s',jornada_date:'2025-03-01',status:'observado'}],error:null}}};
 const draft=prepare({client_request_id:'build-test'});
 await remote.saveActivities(client,[draft],{id:'s',department_id:'d',active:true,role:'supervisor'});
 await remote.reviewJourney(client,'s','2025-03-01',[{...draft,id:'r',owner_id:'s',jornada_date:'2025-03-01',record_revision:4}],'observado','Motivo de prueba');
 assert.equal(calls.length,2);
 assert.equal(calls[0].args.p_client_build,remote.TAREO_CLIENT_BUILD);
 assert.equal(calls[1].args.p_client_build,remote.TAREO_CLIENT_BUILD);
 assert.equal(calls[1].name,'review_tareo_journey');
 assert.equal(calls[0].args.p_records.length,1);
});
test('el RPC rechaza almuerzo con referencia SST/INC antes de llamar Supabase',async()=>{
 let calls=0;const client={rpc:async()=>{calls++;return {data:[],error:null}}};
 const draft=prepare({client_request_id:'lunch-with-reference',status:'enviado',parameter:'F',task_detail:'Almuerzo',sst:'5040887',start_time:'04:00',end_time:'05:00'});
 await assert.rejects(remote.saveJourney(client,'s','2025-03-01',[draft],[],'',{id:'s',department_id:'d',active:true,role:'supervisor'}),/no admite actividad operativa ni SST\/INC/i);
 assert.equal(calls,0);
});
test('el RPC no recibe una jornada enviada con parámetro A sin actividad operativa',async()=>{
 let calls=0;const client={rpc:async()=>{calls++;return {data:[],error:null}}};
 const draft=prepare({client_request_id:'missing-service',status:'enviado',start_time:'04:00',end_time:'05:00',task_detail:'Supervisión sin actividad'});
 await assert.rejects(remote.saveJourney(client,'s','2025-03-01',[draft],[],'',{id:'s',department_id:'d',active:true,role:'supervisor'}),/actividad operativa/i);
 assert.equal(calls,0);
});
test('el guardado colapsa duplicados idénticos y rechaza copias contradictorias',async()=>{
 const calls=[];const client={rpc:async(name,args)=>{calls.push({name,args});return {data:args.p_records.map((row,index)=>({...row,id:row.id||'saved-'+index,owner_id:'s',jornada_date:'2025-03-01',execution_version:1})),error:null}}};
 const draft=prepare({id:'same-row',record_revision:3,start_time:'04:00',end_time:'05:00'});
 await remote.saveActivities(client,[draft,{...draft}],{id:'s',department_id:'d',active:true,role:'supervisor'});
 assert.equal(calls.length,1);assert.equal(calls[0].args.p_records.length,1);
 await assert.rejects(remote.saveActivities(client,[draft,{...draft,comments:'contradictory'}],{id:'s',department_id:'d',active:true,role:'supervisor'}),/misma actividad aparece más de una vez/);
 assert.equal(calls.length,1);
});
test('el guardado exige identificador estable para cada actividad nueva',async()=>{
 let calls=0;const client={rpc:async()=>{calls++;return {data:[],error:null}}};
 await assert.rejects(remote.saveActivities(client,[prepare()],{id:'s',department_id:'d',active:true,role:'supervisor'}),/identificador/);
 assert.equal(calls,0);
});
test('conflicto 40001 conserva código, formulario pendiente y adopta revisiones remotas sin reintentar',async()=>{
 let calls=0;const client={rpc:async()=>{calls++;return {data:null,error:{code:'40001',message:'Otra sesión modificó la actividad.'}}}};
 const draft=prepare({id:'1',record_revision:2,start_time:'04:00',task_detail:'Cambio local pendiente'});
 await assert.rejects(remote.saveActivities(client,[draft],{id:'s',department_id:'d',active:true,role:'supervisor'}),error=>remote.isTareoRevisionConflict(error)&&error.code==='40001');
 await assert.rejects(remote.reviewJourney(client,'s','2025-03-01',[{...draft,id:'1',record_revision:2}],'observado','Motivo'),error=>remote.isTareoRevisionConflict(error)&&error.code==='40001');
 assert.equal(calls,2);
 const latest={...draft,record_revision:3,task_detail:'Cambio remoto'},other={...draft,id:'2',owner_id:'otro',record_revision:7};
 const reconciled=api.reconcileTareoRevisionConflict([draft,other],[latest],[draft],'s');
 assert.equal(reconciled.records.find(x=>x.id==='1').record_revision,3);assert.equal(reconciled.reservations[0].record_revision,3);
 assert.equal(reconciled.pending[0].record_revision,2);assert.equal(reconciled.pending[0].task_detail,'Cambio local pendiente');assert.equal(reconciled.records.find(x=>x.id==='2').record_revision,7);
});

const editable=(patch={})=>api.editActivity(prepare({id:'1',record_revision:1,start_time:'04:00',end_time:'05:00',...patch}));
test('una actividad nueva no hereda el ID de la primera actividad de la jornada',()=>{
 const existing=editable({id:'persisted-first',client_request_id:'request-first'});
 const added={client_request_id:'request-new',parameter:'B',task_detail:'Nuevo traslado'};
 const merged=api.mergeJourneyActivity(existing,added);
 assert.equal(merged.id,undefined);
 assert.equal(merged.client_request_id,'request-new');
 assert.equal(merged.parameter,'B');
 assert.equal(api.mergeJourneyActivity(existing,{...added,id:'persisted-second'}).id,'persisted-second');
});
test('dos sesiones conservan cambios en actividades diferentes y solo guardan la local',()=>{
 const first=editable(),second=editable({id:'2',task_detail:'Segunda'}),original=[first,second];
 const local=[{...first,comments:'Cambio local'},second];
 const latest=[first,{...second,task_detail:'Cambio remoto',record_revision:2}];
 const result=api.mergeTareoActivities(original,local,latest);
 assert.deepEqual(result.conflicts,[]);assert.deepEqual(result.changed.map(x=>x.id),['1']);
 assert.equal(result.merged.find(x=>x.id==='2').task_detail,'Cambio remoto');assert.equal(result.merged.find(x=>x.id==='2').record_revision,2);
});
test('dos sesiones que cambian el mismo campo producen conflicto sin sobrescritura',()=>{
 const original=editable(),local={...original,task_detail:'Cambio local'},latest={...original,task_detail:'Cambio remoto',record_revision:2};
 const result=api.mergeTareoActivities([original],[local],[latest]);
 assert.equal(result.changed.length,0);assert.deepEqual(result.conflicts,[{id:'1',fields:['task_detail'],deleted:false}]);
});
test('una actividad eliminada durante la edición no se recrea',()=>{
 const original=editable(),local={...original,comments:'Pendiente'};
 const result=api.mergeTareoActivities([original],[local],[]);
 assert.equal(result.changed.length,0);assert.equal(result.merged.length,0);assert.deepEqual(result.conflicts,[{id:'1',fields:[],deleted:true}]);
});
test('guardar sin cambios no genera actividades para persistir',()=>{
 const original=editable(),latest={...original,record_revision:2};
 const result=api.mergeTareoActivities([original],[original],[latest]);
 assert.equal(result.changed.length,0);assert.equal(result.merged[0].record_revision,2);
});
test('guardados simultáneos de supervisores permanecen aislados',()=>{
 const first=editable({owner_id:'supervisor-a'}),second=editable({id:'2',owner_id:'supervisor-b'});
 const a=api.mergeTareoActivities([first],[{...first,comments:'A'}],[{...first,record_revision:2}]);
 const b=api.mergeTareoActivities([second],[{...second,comments:'B'}],[{...second,record_revision:4}]);
 assert.deepEqual(a.changed.map(x=>x.owner_id),['supervisor-a']);assert.deepEqual(b.changed.map(x=>x.owner_id),['supervisor-b']);
 assert.equal(a.changed[0].record_revision,2);assert.equal(b.changed[0].record_revision,4);
});

test('la jornada indica estados mixtos sin ocultar comentarios compartidos',()=>{
 const first={...editable({id:'journey-1'}),status:'enviado',created_at:'2025-03-01T10:00:00Z',journey_comment:'Observación general',review_comment:'Completar detalle'};
 const second={...editable({id:'journey-2'}),status:'aprobado',created_at:'2025-03-01T11:00:00Z'};
 const [journey]=api.groupTareoJourneys([first,second]);
 assert.equal(journey.journey_status_mixed,true);
 assert.equal(journey.journey_comment,'Observación general');
 assert.equal(journey.review_comment,'Completar detalle');
 assert.equal(journey.journey_activity_count,2);
});
test('quitar una actividad guardada genera borrado solo si no cambió en remoto',()=>{
 const first=editable({id:'delete-1'}),second=editable({id:'keep-2'});
 const result=api.mergeTareoActivities([first,second],[second],[first,second]);
 assert.deepEqual(result.conflicts,[]);
 assert.deepEqual(result.deleted.map(row=>row.id),['delete-1']);
 assert.deepEqual(result.merged.map(row=>row.id),['keep-2']);
});
test('quitar una actividad modificada en otra sesión requiere resolver conflicto',()=>{
 const first=editable({id:'delete-1'}),second=editable({id:'keep-2'});
 const remote={...first,record_revision:2,comments:'Cambio remoto'};
 const result=api.mergeTareoActivities([first,second],[second],[remote,second]);
 assert.deepEqual(result.deleted,[]);
 assert.deepEqual(result.conflicts,[{id:'delete-1',fields:['record_revision'],deleted:false}]);
});
test('guardar y revisar una jornada usan RPC atómicas con todas las revisiones',async()=>{
 const calls=[];
 const client={rpc:async(name,args)=>{
  calls.push({name,args});
  if(name==='save_tareo_journey')return {data:[{id:'saved',execution_version:1,owner_id:'s',jornada_date:'2025-03-01'}],error:null};
  return {data:[{id:'saved',execution_version:1,owner_id:'s',jornada_date:'2025-03-01',status:'observado'}],error:null};
 }};
 const actor={id:'s',department_id:'d',active:true,role:'supervisor'};
 const draft=prepare({client_request_id:'journey-request'});
 await remote.saveJourney(client,'s','2025-03-01',[draft],[], 'Comentario general',actor);
 assert.equal(calls[0].name,'save_tareo_journey');
 assert.equal(calls[0].args.p_client_build,remote.TAREO_CLIENT_BUILD);
 assert.equal(calls[0].args.p_journey_comment,'Comentario general');
 assert.equal(calls[0].args.p_records.length,1);
 const row={...draft,id:'saved',owner_id:'s',jornada_date:'2025-03-01',record_revision:4};
 await remote.reviewJourney(client,'s','2025-03-01',[row],'observado','Corregir detalle');
 assert.equal(calls[1].name,'review_tareo_journey');
 assert.deepEqual(calls[1].args.p_expected_revisions,[{id:'saved',record_revision:4}]);
 assert.equal(calls[1].args.p_comment,'Corregir detalle');
 await assert.rejects(remote.reviewJourney(client,'s','2025-03-01',[row],'observado',''),/motivo/);
});

test('turno nocturno: fecha real, cruces, guardado y reapertura en una jornada',async()=>{
 const d='2025-03-01',next='2025-03-02';
 const prior=prepare({id:'prior',work_date:'2025-02-28',jornada_date:'2025-02-28',start_time:'22:45',end_time:'09:30'});
 const first=prepare({start_time:'21:30',end_date:next,end_time:'01:00',parameter:'C',client_request_id:'one'});
 const second=prepare({...api.nextJourneyBlock(first,d),end_time:'01:30',parameter:'B',client_request_id:'two'});
 const third=prepare({...api.nextJourneyBlock(second,d),end_time:'02:00',parameter:'C',client_request_id:'three'});
 const rows=[first,second,third];
 assert.deepEqual(rows.map(r=>r.duration_minutes),[210,30,30]);
 assert.equal(api.activityConflict([prior,{...first,id:'old'}],second),null);
 assert.ok(api.activityConflict([{...second,id:'other'}],prepare({...third,start_time:'01:29'})));
 const client={rpc:async(name,args)=>{
  assert.equal(name,'save_tareo_journey');
  assert.equal(args.p_jornada_date,d);
  assert.deepEqual(args.p_records.map(r=>r.work_date),[d,next,next]);
  assert.ok(args.p_records.every(r=>r.jornada_date===d));
  return {data:args.p_records.map((r,i)=>({...r,id:String(i),owner_id:'s',execution_version:1})),error:null};
 }};
 const saved=await remote.saveJourney(client,'s',d,rows,[],'',{id:'s',department_id:'d',active:true,role:'supervisor'});
 assert.deepEqual(saved.map(r=>api.editActivity(r).work_date),[d,next,next]);
});
test('continuidad diurna, medianoche, cambio de año y corrección de borrador',()=>{
 const d='2025-12-31',next='2026-01-01';
 const row={work_date:d,end_date:d,start_time:'08:00',end_time:'09:30'};
 assert.equal(api.nextJourneyBlock(row,d).work_date,d);
 assert.equal(api.nextJourneyBlock({...row,end_time:''},d).start_time,'');
 const midnight=api.nextJourneyBlock({...row,end_date:next,end_time:'00:00'},d);
 assert.deepEqual([midnight.work_date,midnight.end_date,midnight.start_time],[next,next,'00:00']);
 assert.deepEqual(api.changeBlockStart({...row,end_date:next},next),{work_date:next,end_date:next});
 assert.deepEqual(api.changeBlockStart(midnight,d),{work_date:d,end_date:d});
 assert.equal(api.rebaseJourneyEndDate(next,d,'2025-02-28'),'2025-03-01');
});

test('medianoche automática sin selector, corrección y horarios ambiguos',()=>{
 const d='2025-03-01',next='2025-03-02';
 const rows=[{...blank,start_time:'21:30'},{...blank,start_time:'01:00',end_time:'01:30'},blank];
 const night=api.updateJourneyTime(rows,0,{end_time:'01:00'},d);
 assert.deepEqual(night.map(r=>r.end_date),[next,next,next]);
 assert.equal(night[1].work_date,next);
 assert.equal(api.updateJourneyTime(night,0,{end_time:'22:00'},d)[2].work_date,d);
 assert.equal(api.updateJourneyTime(rows,0,{end_time:'00:00'},d)[0].end_date,next);
 for(const end_time of ['21:29','21:30','01:0']){
  assert.equal(api.updateJourneyTime(rows,0,{end_time},d)[0].end_date,d);
 }
 assert.equal(api.updateJourneyTime([rows[0],{...blank,id:'saved'}],0,{end_time:'01:00'},d)[1].work_date,d);
});
