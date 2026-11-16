// Read-only workbook analysis. Private output only; console contains counts.
import fs from 'node:fs/promises';
import path from 'node:path';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
const [input,output]=process.argv.slice(2);
if(!input||!output)throw new Error('Uso: node scripts/diagnose-import.mjs <excel> <private-data/reporte.json>');
const privateRoot=path.resolve('private-data'),target=path.resolve(output);
if(!target.startsWith(privateRoot+path.sep))throw new Error('La salida debe permanecer dentro de private-data/.');
const built=await build({entryPoints:['src/importDiagnostics.ts'],bundle:true,platform:'node',format:'cjs',packages:'external',write:false});
const module={exports:{}};new Function('require','module','exports',built.outputFiles[0].text)(createRequire(import.meta.url),module,module.exports);
const api=module.exports;
const file=new File([await fs.readFile(input)],path.basename(input));
const parsed=await api.readDiagnosticFile(file),result=await api.diagnoseTables(parsed.tables,parsed.sourceHash);
const repeat=await api.diagnoseTables(parsed.tables,parsed.sourceHash,api.diagnosticManifest(result));
const report={...api.diagnosticManifest(result),counts:result.counts,issues:result.issues,relationships:result.relationships,reimport:repeat.comparison};
await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,JSON.stringify(report,null,2)+'\n','utf8');
console.log(JSON.stringify({counts:report.counts,issueCounts:Object.fromEntries([...new Set(report.issues.map(i=>i.code))].map(code=>[code,report.issues.filter(i=>i.code===code).length])),reimport:report.reimport}));
