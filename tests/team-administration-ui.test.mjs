import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';

test('la pantalla de equipos oculta las asignaciones en un desplegable compacto sin perder controles',async()=>{
 const source=await fs.readFile(new URL('../src/TeamAdministration.tsx',import.meta.url),'utf8');
 assert.doesNotMatch(source,/<h3>Vigencias<\/h3>/);
 assert.match(source,/<details className="personnel-panel" aria-label="Consultar asignaciones">/);
 assert.match(source,/<summary>Consultar asignaciones \(\{assignments\.length\}\) · \{activeAssignments\.length\} vigentes<\/summary>/);
 assert.match(source,/Cerrar vigencia/);
 assert.match(source,/closeTeamAssignment\(closing,until,closeReason\.trim\(\)\)/);
 assert.match(source,/<summary>Auditoría de asignaciones<\/summary>/);
});
