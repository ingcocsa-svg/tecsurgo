import {test} from 'node:test';
import assert from 'node:assert/strict';
import {transform} from 'esbuild';
import {readFile} from 'node:fs/promises';

const source=await readFile('src/userMessages.ts','utf8');
const compiled=await transform(source,{loader:'ts',format:'esm'});
const {userError}=await import(`data:text/javascript,${encodeURIComponent(compiled.code)}`);

test('los errores técnicos se convierten en mensajes de operación sin exponer infraestructura',()=>{
 assert.equal(userError({message:'PostgreSQL RPC: detalle interno'},'No se pudo guardar el registro. Inténtalo nuevamente'),'No se pudo guardar el registro. Inténtalo nuevamente');
 assert.equal(userError({code:'PGRST202',message:'Function not found'}),'Esta función aún no está disponible. Comunícate con el administrador.');
 assert.equal(userError('La migración SQL local aún debe revisarse'),'Esta función aún no está disponible. Comunícate con el administrador.');
});

test('los errores de conexión, autorización y validación conservan su distinción',()=>{
 assert.equal(userError({message:'Failed to fetch'}),'No se pudo establecer conexión. Comprueba tu conexión e inténtalo nuevamente.');
 assert.equal(userError({message:'JWT expired'}),'Tu sesión ha caducado. Vuelve a iniciar sesión.');
 assert.equal(userError({code:'42501',message:'permission denied for table work_records'}),'Tu perfil no tiene autorización para realizar esta operación');
 assert.equal(userError('Acceso administrativo revocado'),'Tu perfil no tiene autorización para realizar esta operación');
 assert.equal(userError({code:'23505',message:'duplicate key value violates unique constraint'}),'Revisa los datos ingresados e inténtalo nuevamente.');
 assert.equal(userError('Completa correctamente el horario.'),'Completa correctamente el horario.');
 assert.equal(userError('No se pudo confirmar el guardado.','No se pudo guardar el registro. Inténtalo nuevamente'),'No se pudo guardar el registro. Inténtalo nuevamente');
});
