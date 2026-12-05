import {test,before} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import ExcelJS from 'exceljs';

let parsePersonnelCsv,validatePersonnelRows,readPersonnelFile;
const department={id:'00000000-0000-4000-8000-000000000101',name:'Emergencia BT/MT',active:true};
const header='Código de personal,Nombres oficiales,Apellido paterno,Apellido materno,Cargo,Rol autorizado,Departamento,Correo autorizado,Estado laboral';
const row=(code,email='persona@example.invalid',name='María')=>`${code},${name},Quispe,Rojas,Supervisora,Supervisor,Emergencia BT/MT,${email},Activo`;
before(async()=>{const result=await build({entryPoints:['src/personnelImport.ts'],bundle:true,platform:'node',format:'cjs',packages:'external',write:false});const module={exports:{}};new Function('require','module','exports',result.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);({parsePersonnelCsv,validatePersonnelRows,readPersonnelFile}=module.exports)});

test('CSV UTF-8 admite BOM, comillas y nombres repetidos sin confundir identidades',()=>{
 const csv='\uFEFF'+header+'\r\n'+row('SUP-001')+'\r\n'+row('SUP-002','otra@example.invalid')+'\r\n';
 const parsed=parsePersonnelCsv(csv);const result=validatePersonnelRows(parsed,[department]);
 assert.deepEqual(result.errors,[]);assert.equal(result.rows.length,2);
 assert.equal(result.rows[0].authorized_role,'supervisor');assert.equal(result.rows[0].department_id,department.id);
 assert.equal(parsePersonnelCsv('A,B\n"Nombre, con coma","texto ""citado"""')[1][0],'Nombre, con coma');
 assert.equal(validatePersonnelRows(parsePersonnelCsv(header.replaceAll(',', ';')+'\n'+row('SUP-003','tercera@example.invalid').replaceAll(',', ';')),[department]).rows.length,1);
});

test('el padrón admite Asistente operativo como rol asignado por administración',()=>{
 const assistantRow=row('AST-001').replace(',Supervisor,',',Asistente operativo,');
 const result=validatePersonnelRows(parsePersonnelCsv(header+'\n'+assistantRow),[department]);
 assert.deepEqual(result.errors,[]);assert.equal(result.rows[0].authorized_role,'asistente_operativo');
});

test('la vista previa bloquea códigos y correos duplicados, roles ajenos y departamentos desconocidos',()=>{
 const duplicate=validatePersonnelRows(parsePersonnelCsv(header+'\n'+row('SUP-001')+'\n'+row('SUP-001')),[department]);
 assert.ok(duplicate.errors.some(x=>x.includes('código duplicado')));assert.ok(duplicate.errors.some(x=>x.includes('correo duplicado')));
 const worker=validatePersonnelRows(parsePersonnelCsv(header+'\n'+row('SUP-003').replace(',Supervisor,',',Trabajador,')),[department]);
 assert.ok(worker.errors.some(x=>x.includes('rol no permitido')));
 const missing=validatePersonnelRows(parsePersonnelCsv(header+'\n'+row('SUP-004')),[{...department,active:false}]);
 assert.ok(missing.errors.some(x=>x.includes('departamento desconocido o inactivo')));
});

test('campos obligatorios, correos y límites se validan antes de importar',()=>{
 const missing=validatePersonnelRows(parsePersonnelCsv('Código de personal,Nombres oficiales\nSUP-001,Ana'),[department]);
 assert.ok(missing.errors.some(x=>x.includes('Falta la columna')));
 const invalid=validatePersonnelRows(parsePersonnelCsv(header+'\n'+row('!','correo-invalido','')),[department]);
 assert.ok(invalid.errors.some(x=>x.includes('código')));assert.ok(invalid.errors.some(x=>x.includes('correo')));
 assert.throws(()=>parsePersonnelCsv('A,B\n"sin cerrar,B'),/sin cerrar/);
});

test('lee un Excel real de primera hoja y rechaza fórmulas',async()=>{
 const workbook=new ExcelJS.Workbook(),sheet=workbook.addWorksheet('Padrón');
 sheet.addRow(header.split(','));sheet.addRow(['SUP-100','Ana','Quispe','Rojas','Supervisora','Supervisor','Emergencia BT/MT','ana@example.invalid','Activo']);
 const file=new File([await workbook.xlsx.writeBuffer()],'padron.xlsx');
 const result=await readPersonnelFile(file,[department]);
 assert.deepEqual(result.errors,[]);assert.equal(result.rows[0].personnel_code,'SUP-100');
 sheet.getCell('A2').value={formula:'1+1',result:2};
 const formulaFile=new File([await workbook.xlsx.writeBuffer()],'formula.xlsx');
 await assert.rejects(readPersonnelFile(formulaFile,[department]),/no admite fórmulas/);
});
