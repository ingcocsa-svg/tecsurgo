import type {Department} from './types';
import ExcelJS from 'exceljs';

export type PersonnelInput={personnel_code:string;given_names:string;paternal_surname:string;maternal_surname:string|null;job_title:string;authorized_role:'jefe'|'supervisor'|'asistente_operativo';department_id:string;section_id?:string|null;authorized_email:string|null;employment_status:'active'|'inactive'};
export type PersonnelPreview={rows:PersonnelInput[];errors:string[]};
const keys=['personnel_code','given_names','paternal_surname','maternal_surname','job_title','authorized_role','department_id','authorized_email','employment_status'] as const;
const required=new Set<string>(['personnel_code','given_names','paternal_surname','job_title','authorized_role','department_id','employment_status']);
const aliases:Record<string,typeof keys[number]>={
 codigo:'personnel_code',codigo_personal:'personnel_code',codigo_de_personal:'personnel_code',personnel_code:'personnel_code',
 nombres:'given_names',nombres_oficiales:'given_names',given_names:'given_names',
 apellido_paterno:'paternal_surname',paternal_surname:'paternal_surname',
 apellido_materno:'maternal_surname',maternal_surname:'maternal_surname',
 cargo:'job_title',job_title:'job_title',
 rol:'authorized_role',rol_autorizado:'authorized_role',authorized_role:'authorized_role',
 departamento:'department_id',department_id:'department_id',
 correo:'authorized_email',correo_autorizado:'authorized_email',correo_electronico:'authorized_email',correo_electronico_autorizado:'authorized_email',authorized_email:'authorized_email',
 estado_laboral:'employment_status',employment_status:'employment_status'
};
const header=(value:string)=>value.trim().toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'');
const comparable=(value:string)=>value.trim().toLocaleLowerCase('es').normalize('NFD').replace(/[\u0300-\u036f]/g,'');

export function parsePersonnelCsv(text:string):string[][]{
 const rows:string[][]=[];let row:string[]=[],field='',quoted=false;
 const source=text.replace(/^\uFEFF/,'');
 const firstLine=source.split(/\r?\n/,1)[0];const delimiter=(firstLine.match(/;/g)||[]).length>(firstLine.match(/,/g)||[]).length?';':',';
 for(let i=0;i<source.length;i++){
  const char=source[i];
  if(char==='"'){
   if(quoted&&source[i+1]==='"'){field+='"';i++}
   else if(quoted||!field)quoted=!quoted;
   else throw new Error('CSV con comillas fuera de un campo.');
  }else if(char===delimiter&&!quoted){row.push(field);field=''}
  else if((char==='\n'||char==='\r')&&!quoted){if(char==='\r'&&source[i+1]==='\n')i++;row.push(field);if(row.some(v=>v.trim()))rows.push(row);row=[];field=''}
  else field+=char;
 }
 if(quoted)throw new Error('CSV con comillas sin cerrar.');
 row.push(field);if(row.some(v=>v.trim()))rows.push(row);
 return rows;
}

export function validatePersonnelRows(table:string[][],departments:Department[]):PersonnelPreview{
 const errors:string[]=[],rows:PersonnelInput[]=[];
 if(table.length<2)return {rows,errors:['El archivo debe incluir encabezados y al menos una ficha.']};
 if(table.length>501)return {rows,errors:['Importa como máximo 500 fichas por archivo.']};
 const mapped=table[0].map(cell=>aliases[header(cell)]);
 for(const key of required)if(!mapped.includes(key as typeof keys[number]))errors.push(`Falta la columna ${key}.`);
 if(new Set(mapped.filter(Boolean)).size!==mapped.filter(Boolean).length)errors.push('Hay encabezados duplicados.');
 if(errors.length)return {rows,errors};
 const seenCodes=new Set<string>(),seenEmails=new Set<string>();
 for(let index=1;index<table.length;index++){
  const values=Object.fromEntries(keys.map(key=>[key,(table[index][mapped.indexOf(key)]||'').trim()])) as Record<typeof keys[number],string>;
  const number=index+1,code=values.personnel_code.toUpperCase(),email=values.authorized_email.toLowerCase();
  const role=comparable(values.authorized_role),state=comparable(values.employment_status);
  const department=departments.find(d=>d.id===values.department_id||comparable(d.name)===comparable(values.department_id));
  if(!/^[A-Z0-9][A-Z0-9_-]{1,31}$/.test(code))errors.push(`Fila ${number}: código de personal inválido (2–32 caracteres).`);
  if(seenCodes.has(code))errors.push(`Fila ${number}: código duplicado ${code}.`);seenCodes.add(code);
  if(!values.given_names||values.given_names.length>120||!values.paternal_surname||values.paternal_surname.length>80||values.maternal_surname.length>80||!values.job_title||values.job_title.length>150)errors.push(`Fila ${number}: nombres, apellidos o cargo incompletos o demasiado largos.`);
  if(role!=='jefe'&&role!=='jefe de area'&&role!=='supervisor'&&role!=='asistente operativo')errors.push(`Fila ${number}: rol no permitido.`);
  if(!department||(department.active===false&&state!=='inactive'))errors.push(`Fila ${number}: departamento desconocido o inactivo.`);
  if(email){if(email.length>254||!/^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$/i.test(email))errors.push(`Fila ${number}: correo inválido.`);if(seenEmails.has(email))errors.push(`Fila ${number}: correo duplicado.`);seenEmails.add(email)}
  if(!['active','activo','inactive','inactivo'].includes(state))errors.push(`Fila ${number}: estado laboral inválido.`);
  if(department)rows.push({personnel_code:code,given_names:values.given_names,paternal_surname:values.paternal_surname,maternal_surname:values.maternal_surname||null,job_title:values.job_title,authorized_role:role==='supervisor'?'supervisor':role==='asistente operativo'?'asistente_operativo':'jefe',department_id:department.id,authorized_email:email||null,employment_status:state==='active'||state==='activo'?'active':'inactive'});
 }
 return {rows:errors.length?[]:rows,errors};
}

export async function readPersonnelFile(file:File,departments:Department[]):Promise<PersonnelPreview>{
 if(file.size>2_000_000)throw new Error('El archivo excede 2 MB.');
 if(/\.csv$/i.test(file.name))return validatePersonnelRows(parsePersonnelCsv(await file.text()),departments);
 if(!/\.xlsx$/i.test(file.name))throw new Error('Selecciona un archivo .xlsx o .csv.');
 const workbook=new ExcelJS.Workbook();
 await workbook.xlsx.load(await file.arrayBuffer() as Parameters<typeof workbook.xlsx.load>[0]);
 const sheet=workbook.worksheets[0];if(!sheet)throw new Error('El libro no contiene hojas.');
 const table:string[][]=[];
 sheet.eachRow((row)=>{
  const values:string[]=[];
  row.eachCell({includeEmpty:true},(cell,col)=>{
   if(cell.value&&typeof cell.value==='object'&&('formula' in cell.value||'sharedFormula' in cell.value))throw new Error('El padrón no admite fórmulas; utiliza valores fijos.');
   values[col-1]=cell.text.trim();
  });
  if(values.some(value=>value))table.push(values);
 });
 return validatePersonnelRows(table,departments);
}
