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

test('el panorama muestra jefes y supervisores por su sección independiente',async()=>{
 const source=await fs.readFile(new URL('../src/TeamAdministration.tsx',import.meta.url),'utf8');
 assert.match(source,/<h2>Equipos por sección<\/h2>/);
 assert.match(source,/Cada jefe y supervisor pertenece directamente a una sección/);
 assert.match(source,/Personal sin sección asignada/);
 assert.match(source,/Administración de usuarios → Revisar usuario/);
 assert.match(source,/Responsable\(s\) de la sección/);
 assert.match(source,/Ver supervisores \(\{section\.supervisors\.length\}\)/);
 assert.match(source,/Vínculos de revisión entre supervisores y jefes/);
 assert.match(source,/Este vínculo determina qué jefe puede revisar los registros del supervisor/);
 assert.doesNotMatch(source,/hereda la sección del jefe/);
 assert.doesNotMatch(source,/Sección del supervisor se heredó automáticamente/);
});

test('la pantalla solo ofrece jefes de la misma sección para el vínculo de revisión',async()=>{
 const source=await fs.readFile(new URL('../src/TeamAdministration.tsx',import.meta.url),'utf8');
 assert.match(source,/p\.department_id===selectedSupervisor\.department_id&&p\.section_id===selectedSupervisor\.section_id/);
 assert.match(source,/Asigna primero una sección activa al supervisor desde Administración de usuarios/);
 assert.match(source,/La sección del supervisor se mantuvo sin cambios/);
});
