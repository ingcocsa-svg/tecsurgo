import type {ImportDiagnostic,Reference} from './importDiagnostics';

export type DepartmentMapping={referenceId:string;targetDepartmentId:string;reviewedBy:string;reason:string};
export type CatalogMappingReview={sourceHash:string;departments:DepartmentMapping[]};
export type CatalogImportPlan={sourceHash:string;status:'blocked'|'ready_for_review';departments:{sourceId:string;subdivision:string;name:string;targetDepartmentId:string|null}[];activities:{sourceId:string;departmentSourceId:string|null;departmentId:string|null;control:string;operation:string}[];issues:string[]};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const norm=(s:string)=>s.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleUpperCase('es');
const sameDepartment=(a:Reference,b:Reference)=>norm(a.fields.DEPARTAMENTO)===norm(b.fields.DEPARTAMENTO)&&norm(a.fields.SUBGERENCIA)===norm(b.fields.SUBGERENCIA);

// Pure preparation: no Supabase client, SQL, accounts, identities or permissions.
// Activity pairs retain their control, operation, department and subdivision.
export function prepareCatalogImport(diagnostic:ImportDiagnostic,review?:CatalogMappingReview):CatalogImportPlan{
 const issues:string[]=[];
 const departments=diagnostic.references.filter(r=>r.kind==='department');
 const activities=diagnostic.references.filter(r=>r.kind==='activity_pair');
 if(!departments.length||!activities.length)issues.push('El archivo debe contener hojas DEPARTAMENTOS y ACTIVIDADES con datos.');
 if(review&&review.sourceHash!==diagnostic.sourceHash)issues.push('El SHA-256 del libro no coincide con la revisión.');
 const mappings=new Map((review?.departments||[]).map(m=>[m.referenceId,m]));
 if(mappings.size!==(review?.departments.length||0))issues.push('Hay referencias de departamento repetidas.');
 for(const mapping of mappings.values()){
  if(!departments.some(d=>d.id===mapping.referenceId))issues.push('La revisión incluye un departamento ajeno al libro.');
  if(!uuid.test(mapping.targetDepartmentId)||!mapping.reviewedBy.trim()||mapping.reason.trim().length<10)
   issues.push('Una correspondencia carece de UUID, revisor o motivo verificable.');
 }
 const targets=new Set([...mappings.values()].map(m=>m.targetDepartmentId.toLowerCase()));
 if(targets.size!==mappings.size)issues.push('Dos departamentos fuente apuntan al mismo UUID; conciliar explícitamente.');
 const departmentPlan=departments.map(d=>({sourceId:d.id,subdivision:d.fields.SUBGERENCIA,name:d.fields.DEPARTAMENTO,targetDepartmentId:mappings.get(d.id)?.targetDepartmentId||null}));
 const activityPlan=activities.map(a=>{
  const matches=departments.filter(d=>sameDepartment(a,d));
  if(matches.length!==1)issues.push(`Actividad ${a.id}: departamento sin correspondencia exacta única.`);
  return {sourceId:a.id,departmentSourceId:matches.length===1?matches[0].id:null,
   departmentId:matches.length===1?mappings.get(matches[0].id)?.targetDepartmentId||null:null,
   control:a.fields.ACTIVIDAD_CONTROL,operation:a.fields.ACTIVIDAD_OPERATIVA};
 });
 if(activityPlan.some(a=>!a.departmentId))issues.push('Hay actividades sin departamento verificado.');
 if(diagnostic.issues.some(i=>['ACTIVIDADES','DEPARTAMENTOS'].includes(i.sheet)&&(i.severity==='error'||i.code==='duplicate_normalized')))
  issues.push('El diagnóstico contiene errores o duplicados en las hojas de catálogo.');
 if(activityPlan.some(a=>a.control.length>250||a.operation.length>250))issues.push('Una actividad supera 250 caracteres; corrige el archivo antes de importar.');
 const paired=new Set<string>();
 for(const a of activityPlan){
  if(!a.departmentId)continue;
  const key=JSON.stringify([a.departmentId.toLowerCase(),norm(a.control),norm(a.operation)]);
  if(paired.has(key))issues.push('Hay pares repetidos para el mismo departamento de destino.');
  paired.add(key);
 }
 return {sourceHash:diagnostic.sourceHash,status:issues.length?'blocked':'ready_for_review',departments:departmentPlan,activities:activityPlan,issues:[...new Set(issues)]};
}
