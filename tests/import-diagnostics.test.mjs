import {test,before} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
let api;
const table=(name,headers,rows)=>({name,rows:[headers,...rows].map((cells,i)=>({row:i+1,cells}))});
const inputs=()=>[
 table('DEPARTAMENTOS',['SUBGERENCIA','DEPARTAMENTO','AREA'],[['Subgerencia de prueba','Área A','Área técnica']]),
 table('ACTIVIDADES',['SUBGERENCIA','DEPARTAMENTO','ACTIVIDAD_CONTROL','ACTIVIDAD_OPERATIVA'],[['Subgerencia de prueba','Área A','Control 1','Operación 1'],['Subgerencia de prueba','Área A','Control 2','Operación 1']]),
 table('CONTRATISTAS',['CONTRATISTA'],[['Empresa sintética']]),
 table('CAPATACES',['CONTRATISTA','CAPATAZ'],[['Empresa sintética','Capataz ficticio'],[' EMPRESA  SINTÉTICA ','CAPATAZ FICTICIO']]),
 table('JEFES',['JEFE_DE_SECCION','ROL_PROPUESTO'],[['Jefe sintético','jefe']]),
 table('SUPERVISORES',['SUPERVISOR','SUBGERENCIA','DEPARTAMENTO','JEFE_DE_SECCION','ROL_PROPUESTO'],[['Supervisor sintético','Subgerencia de prueba','Área A','Jefe sintético','supervisor']])
];
before(async()=>{const result=await build({entryPoints:['src/importDiagnostics.ts'],bundle:true,platform:'node',format:'cjs',packages:'external',write:false});const module={exports:{}};new Function('require','module','exports',result.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);api=module.exports});
test('preserva pares de actividades y reporta duplicados sin autorizar personas',async()=>{
 const d=await api.diagnoseTables(inputs(),'fixture');assert.equal(d.counts.activity_pair,2);assert.equal(d.counts.foreman,1);
 assert.equal(d.issues.filter(i=>i.code==='duplicate_normalized').length,1);assert.ok(d.issues.some(i=>i.code==='missing_email'));
 assert.ok(d.references.every(r=>r.authorization==='not_authorized'));assert.equal(d.relationships[0].authorized,false);assert.ok(d.relationships[0].chiefCandidateRef);
 const manifest=api.diagnosticManifest(d);assert.ok(!JSON.stringify(manifest).includes('sintético'));assert.equal(api.readDiagnosticManifest(JSON.stringify(manifest)).references.length,d.references.length);
});
test('reimportar o reordenar conserva IDs; cambios y ausencias requieren conciliación',async()=>{
 const first=await api.diagnoseTables(inputs(),'one');const reordered=inputs().reverse();reordered.find(t=>t.name==='ACTIVIDADES').rows.slice(1).reverse();
 const activity=reordered.find(t=>t.name==='ACTIVIDADES');activity.rows=[activity.rows[0],...activity.rows.slice(1).reverse()];
 const same=await api.diagnoseTables(reordered,'two',api.diagnosticManifest(first));assert.equal(same.comparison.new,0);assert.equal(same.comparison.unchanged,first.references.length);
 const changed=inputs();changed.find(t=>t.name==='SUPERVISORES').rows[1].cells[0]='Otra referencia sintética';
 const next=await api.diagnoseTables(changed,'three',api.diagnosticManifest(first));assert.equal(next.comparison.new,1);assert.equal(next.comparison.missing,1);
});
test('no fusiona nombres ambiguos ni variantes de departamento automáticamente',async()=>{
 const t=inputs(),people=t.find(t=>t.name==='SUPERVISORES');people.rows.push({...people.rows[1],row:3});
 t.find(t=>t.name==='DEPARTAMENTOS').rows[1].cells[1]='Area A';
 const d=await api.diagnoseTables(t,'fixture');assert.ok(d.issues.some(i=>i.code==='ambiguous_person'));assert.ok(d.issues.some(i=>i.code==='department_mapping'));
});
test('rechaza códigos/correos repetidos entre roles y roles no permitidos',async()=>{
 const t=inputs();for(const name of ['SUPERVISORES','JEFES']){const s=t.find(s=>s.name===name);s.rows[0].cells.push('CODIGO_PERSONAL','EMAIL_AUTORIZADO');s.rows[1].cells.push('TEST-01','ficticio@example.invalid')}
 const s=t.find(s=>s.name==='SUPERVISORES');s.rows[1].cells[4]='admin';
 const d=await api.diagnoseTables(t,'fixture');assert.ok(d.issues.some(i=>i.code==='invalid_role'));assert.equal(d.issues.filter(i=>i.code==='duplicate_identity_field').length,2);
});
test('lee Excel multihoja y CSV; bloquea fórmulas, tamaño y manifiestos inválidos',async()=>{
 const wb=new ExcelJS.Workbook();for(const t of inputs()){const s=wb.addWorksheet(t.name);for(const r of t.rows)s.addRow(r.cells)}
 const f=new File([await wb.xlsx.writeBuffer()],'ficticio.xlsx');const parsed=await api.readDiagnosticFile(f);assert.equal(parsed.tables.length,6);
 const csv=await api.readDiagnosticFile(new File(['CONTRATISTA\nEmpresa ficticia'],'ficticio.csv'),'CONTRATISTAS');assert.equal(csv.tables[0].rows.length,2);
 wb.worksheets[0].getCell('A2').value={formula:'1+1',result:2};await assert.rejects(api.readDiagnosticFile(new File([await wb.xlsx.writeBuffer()],'formula.xlsx')),/fórmulas/);
 await assert.rejects(api.readDiagnosticFile(new File([new Uint8Array(2_000_001)],'grande.xlsx')),/depurada/);
 assert.throws(()=>api.readDiagnosticManifest('{"version":1,"references":[{}]}'),/inválido/);
});
test('admite SpreadsheetML con prefijo x sin modificar el archivo fuente',async()=>{
 const wb=new ExcelJS.Workbook(),s=wb.addWorksheet('CONTRATISTAS');s.addRow(['CONTRATISTA']);s.addRow(['Empresa sintética']);
 const zip=await JSZip.loadAsync(await wb.xlsx.writeBuffer());
 for(const name of ['xl/workbook.xml','xl/worksheets/sheet1.xml']){
  const xml=await zip.file(name).async('string');zip.file(name,xml.replace('xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"','xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"').replace(/(<\/?)([A-Za-z_][\w.-]*)(?=[\s/>])/g,'$1x:$2'));
 }
 const bytes=await zip.generateAsync({type:'arraybuffer'}),file=new File([bytes],'prefixed.xlsx');
 const result=await api.readDiagnosticFile(file);assert.equal(result.tables[0].rows[1].cells[0],'Empresa sintética');
 assert.deepEqual(await file.arrayBuffer(),bytes);
});
