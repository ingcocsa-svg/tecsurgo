/** Tareo360: receptor de respaldos, independiente de la autenticación de usuarios.
 * Configurar Script Properties: T360_BACKUP_SECRET (aleatorio >=32 caracteres)
 * T360_BACKUP_FOLDER_ID (carpeta privada de Google Drive).
 * Implementar como Aplicación web: Ejecutar como YO, acceso Cualquiera.
 * Esta URL DEBE estar protegida con secreto y no debe compartirse.
 */
const SHEETS=['work_records','profiles','departments','catalog_items','record_audit'];
function doPost(e){
 try {
  const payload=JSON.parse(e.postData.contents||'{}');
  const props=PropertiesService.getScriptProperties();
  const token=props.getProperty('T360_BACKUP_SECRET');const folderId=props.getProperty('T360_BACKUP_FOLDER_ID');
  if(!token||!folderId||!payload.secret||payload.secret!==token)throw new Error('No autorizado');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(payload.date)||!payload.data)throw new Error('Payload inválido');
  const lock=LockService.getScriptLock();lock.waitLock(30000);
  try {
   const folder=DriveApp.getFolderById(folderId),name='Tareo360_BACKUP_'+payload.date;
   const it=folder.getFilesByName(name);
   while(it.hasNext()){const f=it.next();const ss=SpreadsheetApp.openById(f.getId());if(ss.getSheetByName('CONTROL')?.getRange('B2').getValue()==='COMPLETO')return response_({ok:true,existing:true,name});}
   // Cambiar o reconstruir una copia incompleta; los backups completos previos no se alteran.
   const pending=folder.getFilesByName(name+'_PENDIENTE');while(pending.hasNext())pending.next().setTrashed(true);
   const ss=SpreadsheetApp.create(name+'_PENDIENTE');const f=DriveApp.getFileById(ss.getId());f.moveTo(folder);
   const first=ss.getSheets()[0];first.setName('CONTROL');first.getRange('A1:B2').setValues([['fecha',payload.date],['estado','PENDIENTE']]);
   for(const key of SHEETS){
    const rows=Array.isArray(payload.data[key])?payload.data[key]:[];
    const sh=ss.insertSheet(key.toUpperCase());
    const columns=rows.length?Array.from(new Set(rows.flatMap(x=>Object.keys(x)))):['sin_registros'];
    const matrix=[columns,...rows.map(row=>columns.map(c=>{const v=row[c];const s=v===null||v===undefined?'':typeof v==='object'?JSON.stringify(v):String(v);return /^[\s]*[=+@\-]/.test(s)?"'"+s:s}))];
    for(let i=0;i<matrix.length;i+=500)sh.getRange(i+1,1,Math.min(500,matrix.length-i),columns.length).setValues(matrix.slice(i,i+500));
    sh.setFrozenRows(1);sh.getRange(1,1,1,columns.length).setFontWeight('bold').setBackground('#163d48').setFontColor('#ffffff');
   }
   first.getRange('B2').setValue('COMPLETO');first.getRange('A4:B5').setValues([['Ventana desde',payload.window_since],['Versión',payload.schema_version]]);
   f.setName(name);return response_({ok:true,name,sheetId:ss.getId()});
  } finally{lock.releaseLock();}
 } catch(err){console.error(err);return response_({ok:false,error:String(err).slice(0,180)});}
}
function response_(obj){return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON)}
