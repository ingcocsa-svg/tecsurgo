import JSZip from 'jszip';

// Normalize only the standard SpreadsheetML element prefix in memory. ExcelJS
// expects unprefixed tags; the supplied OpenXML workbook uses valid <x:...> tags.
// Never overwrite/re-export the source file or change cell values.
export async function diagnosticWorkbookBytes(bytes:ArrayBuffer):Promise<ArrayBuffer>{
 const zip=await JSZip.loadAsync(bytes);let changed=false,total=0;
 if(Object.keys(zip.files).length>1000)throw new Error('Demasiadas entradas en el Excel.');
 for(const [name,entry] of Object.entries(zip.files)){
  if(entry.dir||!name.endsWith('.xml'))continue;
  let xml=await entry.async('string');total+=xml.length;if(total>20_000_000)throw new Error('El contenido XML excede el límite del diagnóstico.');
  const matches=[...xml.matchAll(/xmlns:([A-Za-z_][\w.-]*)=["']http:\/\/schemas\.openxmlformats\.org\/spreadsheetml\/2006\/main["']/g)];
  if(!matches.length)continue;
  for(const match of matches){const prefix=match[1].replace(/[.*+?^${}()|[\]\\]/g,'\\$&');xml=xml.replace(new RegExp(`(<\\/?)${prefix}:`,'g'),'$1').replaceAll(match[0],'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"')}
  zip.file(name,xml);changed=true;
 }
 return changed?await zip.generateAsync({type:'arraybuffer',compression:'STORE'}):bytes;
}
