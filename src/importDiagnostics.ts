import ExcelJS from 'exceljs';
import {parsePersonnelCsv} from './personnelImport';
import {diagnosticWorkbookBytes} from './xlsxDiagnosticCompatibility';

export type SourceTable={name:string;rows:{row:number;cells:string[]}[]};
export type ReferenceKind='department'|'activity_pair'|'contractor'|'foreman'|'supervisor'|'jefe';
export type Reference={id:string;kind:ReferenceKind;label:string;fields:Record<string,string>;source:{sheet:string;row:number};fingerprint:string;authorization:'not_authorized'};
export type ImportIssue={severity:'error'|'review';code:string;sheet:string;row?:number;relatedRow?:number;message:string};
export type ImportManifest={version:1;sourceHash:string;analyzedAt:string;references:{id:string;kind:ReferenceKind;fingerprint:string}[]};
export type ImportDiagnostic={references:Reference[];issues:ImportIssue[];counts:Record<ReferenceKind,number>;sourceHash:string;analyzedAt:string;relationships:{supervisorRef:string;chiefCandidateRef:string|null;authorized:false}[];comparison:{new:number;unchanged:number;changed:number;missing:number}};
export const normalizeReference=(s:string)=>s.normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleUpperCase('es');
const header=(s:string)=>normalizeReference(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Z0-9]+/g,'_').replace(/^_|_$/g,'');
const digest=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,'0')).join('');
const definitions:Record<string,{kind:ReferenceKind;keys:string[];label:string}>={
 DEPARTAMENTOS:{kind:'department',keys:['SUBGERENCIA','DEPARTAMENTO','AREA'],label:'DEPARTAMENTO'},
 ACTIVIDADES:{kind:'activity_pair',keys:['SUBGERENCIA','DEPARTAMENTO','ACTIVIDAD_CONTROL','ACTIVIDAD_OPERATIVA'],label:'ACTIVIDAD_OPERATIVA'},
 CONTRATISTAS:{kind:'contractor',keys:['CONTRATISTA'],label:'CONTRATISTA'},
 CAPATACES:{kind:'foreman',keys:['CONTRATISTA','CAPATAZ'],label:'CAPATAZ'},
 SUPERVISORES:{kind:'supervisor',keys:['SUPERVISOR','SUBGERENCIA','DEPARTAMENTO','JEFE_DE_SECCION'],label:'SUPERVISOR'},
 JEFES:{kind:'jefe',keys:['JEFE_DE_SECCION'],label:'JEFE_DE_SECCION'}
};
const issue=(severity:ImportIssue['severity'],code:string,sheet:string,message:string,row?:number,relatedRow?:number):ImportIssue=>({severity,code,sheet,message,row,relatedRow});

// A reference hash identifies source content, never a person's verified identity.
// No database client, network upload, authorization or persistent browser storage.
export async function diagnoseTables(tables:SourceTable[],sourceHash:string,baseline?:ImportManifest):Promise<ImportDiagnostic>{
 const references:Reference[]=[],issues:ImportIssue[]=[];
 const seenSheets=new Set<string>(),seen=new Map<string,Reference>();
 for(const table of tables){
  const name=header(table.name),definition=definitions[name];if(!definition)continue;
  if(seenSheets.has(name)){issues.push(issue('error','duplicate_sheet',name,'Hay dos hojas para la misma entidad.'));continue}seenSheets.add(name);
  if(!table.rows.length){issues.push(issue('error','empty_sheet',name,'La hoja está vacía.'));continue}
  const headers=table.rows[0].cells.map(header);
  if(new Set(headers.filter(Boolean)).size!==headers.filter(Boolean).length){issues.push(issue('error','duplicate_header',name,'Hay encabezados duplicados.'));continue}
  const missing=definition.keys.filter(k=>!headers.includes(k));
  if(missing.length){issues.push(issue('error','missing_columns',name,`Faltan columnas: ${missing.join(', ')}.`));continue}
  if(table.rows.length>5001){issues.push(issue('error','row_limit',name,'Máximo 5000 filas por hoja; utiliza la copia depurada.'));continue}
  for(const row of table.rows.slice(1)){
   const fields=Object.fromEntries(headers.filter(Boolean).map(k=>[k,(row.cells[headers.indexOf(k)]||'').trim()]));
   if(definition.keys.some(k=>!fields[k])){issues.push(issue('error','required_value',name,'Falta un dato obligatorio para la correspondencia.',row.row));continue}
   if(Object.values(fields).some(v=>v.length>4000)){issues.push(issue('error','cell_limit',name,'Una celda supera el límite de 4000 caracteres.',row.row));continue}
   const isPerson=definition.kind==='supervisor'||definition.kind==='jefe';
   const key=isPerson&&fields.CODIGO_PERSONAL?['code',normalizeReference(fields.CODIGO_PERSONAL)]:definition.keys.map(k=>normalizeReference(fields[k]));
   const id=await digest(JSON.stringify([definition.kind,...key]));
   const prior=seen.get(id);
   if(prior){issues.push(issue(isPerson?'error':'review',isPerson?'ambiguous_person':'duplicate_normalized',name,isPerson?'Referencia personal repetida: requiere comprobar identidades independientes.':'Fila repetida según la clave normalizada; conservar trazabilidad y revisar.',row.row,prior.source.row));continue}
   const fingerprint=await digest(JSON.stringify(Object.keys(fields).filter(k=>!['FILA_ORIGEN','OBSERVACION','IMPORTAR','CLAVE_NORMALIZADA','ESTADO_DUPLICADO'].includes(k)).sort().map(k=>[k,normalizeReference(fields[k])])));
   const ref:Reference={id,kind:definition.kind,label:fields[definition.label],fields,source:{sheet:name,row:row.row},fingerprint,authorization:'not_authorized'};references.push(ref);seen.set(id,ref);
   if(isPerson){
    for(const [field,code] of [['EMAIL_AUTORIZADO','missing_email'],['CODIGO_PERSONAL','missing_personnel_code']] as const)if(!fields[field])issues.push(issue('error',code,name,`${field} pendiente: referencia sin autorización.`,row.row));
    if(fields.EMAIL_AUTORIZADO&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fields.EMAIL_AUTORIZADO))issues.push(issue('error','invalid_email',name,'Correo autorizado inválido.',row.row));
    if(fields.CODIGO_PERSONAL&&!/^[A-Z0-9][A-Z0-9_-]{1,31}$/i.test(fields.CODIGO_PERSONAL))issues.push(issue('error','invalid_code',name,'Código de personal inválido.',row.row));
    if(fields.ROL_PROPUESTO&&normalizeReference(fields.ROL_PROPUESTO)!==normalizeReference(definition.kind))issues.push(issue('error','invalid_role',name,'El rol propuesto no corresponde a la hoja.',row.row));
    issues.push(issue('review','identity_and_employment',name,'Requiere verificar identidad, estado laboral, nombres separados y departamento autorizado; el archivo no concede permisos.',row.row));
   }
  }
 }
 if(!seenSheets.size)issues.push(issue('error','unknown_format','ARCHIVO','No se reconocen hojas del formato depurado. Para CSV selecciona la entidad.'));
 const select=(kind:ReferenceKind)=>references.filter(r=>r.kind===kind);
 const departments=select('department'),contractors=select('contractor'),chiefs=select('jefe');
 for(const ref of references){
  if(['supervisor','activity_pair'].includes(ref.kind)){
   const exact=departments.filter(d=>normalizeReference(d.fields.DEPARTAMENTO)===normalizeReference(ref.fields.DEPARTAMENTO)&&normalizeReference(d.fields.SUBGERENCIA)===normalizeReference(ref.fields.SUBGERENCIA));
   if(exact.length!==1)issues.push(issue('error','department_mapping',ref.source.sheet,'Departamento/subgerencia sin correspondencia exacta única. Revisar variantes de escritura sin fusionarlas automáticamente.',ref.source.row));
  }
  if(ref.kind==='foreman'&&!contractors.some(c=>normalizeReference(c.label)===normalizeReference(ref.fields.CONTRATISTA)))issues.push(issue('error','contractor_mapping',ref.source.sheet,'El contratista no tiene correspondencia en el catálogo.',ref.source.row));
 }
 for(const dep of departments)if(!select('activity_pair').some(a=>normalizeReference(a.fields.DEPARTAMENTO)===normalizeReference(dep.label)&&normalizeReference(a.fields.SUBGERENCIA)===normalizeReference(dep.fields.SUBGERENCIA)))issues.push(issue('review','no_activities',dep.source.sheet,'Departamento sin actividades en la fuente. No inventar catálogo.',dep.source.row));
 const persons=references.filter(r=>r.kind==='supervisor'||r.kind==='jefe');
 for(const field of ['CODIGO_PERSONAL','EMAIL_AUTORIZADO']){
  const used=new Map<string,Reference>();for(const p of persons){const value=normalizeReference(p.fields[field]||'');if(!value)continue;const prior=used.get(value);if(prior)issues.push(issue('error','duplicate_identity_field',p.source.sheet,`${field} repetido entre referencias personales.`,p.source.row,prior.source.row));else used.set(value,p)}
 }
 const relationships=select('supervisor').map(p=>{const candidates=chiefs.filter(c=>normalizeReference(c.label)===normalizeReference(p.fields.JEFE_DE_SECCION));if(candidates.length!==1)issues.push(issue('error','chief_mapping',p.source.sheet,'Jefe sin correspondencia única; requiere conciliación.',p.source.row));return {supervisorRef:p.id,chiefCandidateRef:candidates.length===1?candidates[0].id:null,authorized:false as const}});
 const counts=Object.fromEntries((['department','activity_pair','contractor','foreman','supervisor','jefe'] as const).map(k=>[k,select(k).length])) as Record<ReferenceKind,number>;
 const old=new Map((baseline?.references||[]).map(r=>[r.id,r]));const ids=new Set(references.map(r=>r.id));
 return {references,issues,counts,sourceHash,analyzedAt:new Date().toISOString(),relationships,comparison:{new:references.filter(r=>!old.has(r.id)).length,unchanged:references.filter(r=>old.get(r.id)?.fingerprint===r.fingerprint).length,changed:references.filter(r=>old.has(r.id)&&old.get(r.id)?.fingerprint!==r.fingerprint).length,missing:[...old.keys()].filter(id=>!ids.has(id)).length}};
}
export const diagnosticManifest=(d:ImportDiagnostic):ImportManifest=>({version:1,sourceHash:d.sourceHash,analyzedAt:d.analyzedAt,references:d.references.map(({id,kind,fingerprint})=>({id,kind,fingerprint}))});
export function readDiagnosticManifest(text:string):ImportManifest{
 const value=JSON.parse(text) as ImportManifest;
 if(value.version!==1||!Array.isArray(value.references)||value.references.length>30000||!value.references.every(r=>/^[a-f0-9]{64}$/.test(r.id)&&/^[a-f0-9]{64}$/.test(r.fingerprint)&&Object.values(definitions).some(d=>d.kind===r.kind))||new Set(value.references.map(r=>r.id)).size!==value.references.length)throw new Error('Manifiesto de diagnóstico inválido.');
 return value;
}
export async function readDiagnosticFile(file:File,csvEntity='SUPERVISORES'):Promise<{tables:SourceTable[];sourceHash:string}>{
 if(file.size>2_000_000)throw new Error('Utiliza la copia depurada: máximo 2 MB. El original tiene formato sobrante.');
 const bytes=await file.arrayBuffer();const sourceHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 if(/\.csv$/i.test(file.name)){if(!definitions[csvEntity])throw new Error('Selecciona una entidad CSV válida.');return {sourceHash,tables:[{name:csvEntity,rows:parsePersonnelCsv(new TextDecoder('utf-8',{fatal:true}).decode(bytes)).map((cells,i)=>({row:i+1,cells}))}]}}
 if(!/\.xlsx$/i.test(file.name))throw new Error('Selecciona Excel .xlsx o CSV UTF-8.');
 // Check ZIP central directory before ExcelJS expands styled million-row sheets.
 const view=new DataView(bytes);let expanded=0;for(let i=0;i+46<bytes.byteLength;i++){if(view.getUint32(i,true)!==0x02014b50)continue;expanded+=view.getUint32(i+24,true);if(expanded>20_000_000)throw new Error('El Excel expandido excede 20 MB; utiliza una copia depurada.');i+=45+view.getUint16(i+28,true)+view.getUint16(i+30,true)+view.getUint16(i+32,true)}
 const compatible=await diagnosticWorkbookBytes(bytes);
 const workbook=new ExcelJS.Workbook();await workbook.xlsx.load(compatible as Parameters<typeof workbook.xlsx.load>[0]);
 const tables:SourceTable[]=[];for(const sheet of workbook.worksheets){if(!definitions[header(sheet.name)])continue;if(sheet.rowCount>5001||sheet.columnCount>30)throw new Error('Dimensiones excesivas: utiliza el formato depurado.');const rows:SourceTable['rows']=[];sheet.eachRow(row=>{const cells:string[]=[];row.eachCell({includeEmpty:true},(cell,index)=>{if(cell.value&&typeof cell.value==='object'&&('formula' in cell.value||'sharedFormula' in cell.value))throw new Error('El diagnóstico requiere valores fijos, sin fórmulas.');cells[index-1]=cell.text});if(cells.some(c=>c.trim()))rows.push({row:row.number,cells})});tables.push({name:sheet.name,rows})}
 return {tables,sourceHash};
}
