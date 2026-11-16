# Preparación de publicación e integración — 13/11/2026

Revisión local realizada en `C:\APLICACIONES\tareo360-operativo`, hora de Lima. Esta preparación no ejecutó SQL remoto, importaciones, commits, push ni despliegues en Cloudflare. Supabase y los Workers publicados permanecen sin cambios.

## 1. Git y rama de integración

- Rama preparada: `feature/tareo360-integracion-nov2026`.
- Base exacta: `a56ce50121bea6da4f797b48082f89ea4ae6d2b2` (`main` y `origin/main`).
- `main` no se movió ni recibió commits.
- Todos los cambios siguen locales, sin commit y sin staging, para revisión.
- `git diff --check` terminó sin errores. Git mantiene un aviso de conversión LF/CRLF para `package-lock.json`; no altera el contenido validado.
- La compilación identifica correctamente el árbol como modificado: `working_tree_dirty: true`.

### Archivos modificados respecto de `a56ce50`

`.gitignore`, `README.md`, `package-lock.json`, `package.json`, `src/App.tsx`, `src/UserAdministration.tsx`, `src/styles.css`, `src/types.ts`, `tests/fixtures/migration-review-db.mjs`, `tests/migration-review.test.mjs` y `tests/user-administration-ui.test.mjs`.

### Archivos nuevos destinados a revisión

- Documentación: `docs/DIAGNOSTICO_EXCEL_Y_PLAN_2026-11-13.md`, `docs/FLUJO_TAREO_LOCAL_2026-11-13.md`, `docs/PADRON_PERSONAL.md`, `docs/RESPALDO_Y_ACTIVACION_2026-11-13.md` y este informe.
- Herramientas locales sin datos: `scripts/diagnose-import.mjs` y `scripts/Test-BackupReadiness.ps1`.
- Padrón e importación: `src/ImportDiagnosticPanel.tsx`, `src/PersonnelAdministration.tsx`, `src/PersonnelLinkRequest.tsx`, `src/importDiagnostics.ts`, `src/personnel-administration.css`, `src/personnelApi.ts`, `src/personnelImport.ts` y `src/xlsxDiagnosticCompatibility.ts`.
- Tareo: `src/TareoExecutionFields.tsx`, `src/Time24Input.tsx`, `src/monthlyClosing.ts`, `src/operationalPolicyDraft.ts`, `src/tareoExecution.ts` y `src/tareoExecutionApi.ts`.
- SQL: `supabase/migrations/20261113162103_personnel_directory.sql`, `supabase/migrations/20261113231946_tareo_execution_local.sql` y `supabase/review/team_scope_prototype.sql`.
- Pruebas: `tests/import-diagnostics.test.mjs`, `tests/operational-policy-draft.test.mjs`, `tests/personnel-directory-db.test.mjs`, `tests/personnel-import.test.mjs`, `tests/tareo-execution-db.test.mjs`, `tests/tareo-execution-ui.test.mjs`, `tests/tareo-execution.test.mjs` y `tests/team-scope-prototype.test.mjs`.

## 2. Conservación de los cambios anteriores

La revisión de `docs/FLUJO_TAREO_LOCAL_2026-11-13.md`, el estado de Git, las integraciones en `src/App.tsx` y las pruebas confirma:

| Área | Evidencia conservada | Estado de activación |
| --- | --- | --- |
| Padrón y vinculación Google | Componentes, API, importador y migración incremental presentes; pruebas de identidad, aprobación y auditoría aprobadas | Local; migración no aplicada |
| Excel/CSV | Lectura Excel/CSV, validación de fórmulas, límites, duplicados y compatibilidad SpreadsheetML presentes | Diagnóstico local; no se importaron datos reales |
| Permisos por equipos | Prototipo RLS, historial de asignaciones y pruebas de jefe/supervisor presentes | Solo prototipo aislado; falta migración y gestión productiva |
| Flujo de tareo | Planificación múltiple, actividad abierta, retroactivo, horas reales, revisión, idempotencia y exclusión de cruces presentes | Frontend y SQL candidato locales; no activar aún |
| Login y navegación móvil | Restauración de sesión y cierre del menú móvil siguen cubiertos por pruebas | Conservados desde `a56ce50` |

Las 120 pruebas anteriores continuaron pasando junto con las 19 pruebas nuevas. No se eliminó ni relajó ninguna prueba para obtener el resultado.

## 3. Migraciones y orden seguro

El directorio contiene cuatro archivos con nombre de migración, pero no forman todavía una cadena aplicable de extremo a extremo en producción.

### Archivo de línea base que no debe reaplicarse

1. `202611120001_initial.sql`: representa la creación inicial para una base nueva. No debe ejecutarse sobre el proyecto alojado actual. El estado documentado de producción usa helpers canónicos en `tareo_private`, mientras esta línea base crea la familia original; reaplicarla puede duplicar objetos o producir deriva.

### Orden propuesto después de inventario y ensayo aislado

1. Ejecutar primero, en modo de solo lectura, `supabase/review/operational_readiness.sql` y `supabase/review/20261112214849_preflight.sql` contra una copia restaurada. Comparar esquema, funciones, cuerpos, propietarios, ACL, triggers, políticas y datos con la base real.
2. `20261112214849_user_administration.sql`: primera migración incremental. Depende de `profiles`, `departments`, `catalog_items`, `work_records`, `record_audit`, RLS activa, helpers canónicos en `tareo_private` y al menos un administrador válido. Falla cerrado ante deriva.
3. `20261113162103_personnel_directory.sql`: depende de la administración anterior, perfiles/departamentos y un administrador activo aprobado. Agrega padrón, solicitudes, auditoría y RPC administrativas; no crea cuentas Auth ni autoriza automáticamente las filas del Excel.
4. **Nueva migración productiva de equipos, aún inexistente**: debe derivarse de `supabase/review/team_scope_prototype.sql`, eliminar la guarda exclusiva de revisión, conservar el historial y agregar RPC/UI administrativas para altas, cierres y consulta de asignaciones verificadas. Debe ejecutarse después del padrón.
5. **Versión productiva revisada de `20261113231946_tareo_execution_local.sql`**: debe ir después de equipos. La candidata actual exige `tareo360.review_mode=isolated` y `tareo360_team_review.can_access_record(...)`, crea `btree_gist` y aborta si las reservas históricas detectan intervalos superpuestos. En su estado actual no puede formar parte de un `db push` de producción.
6. Ejecutar las comprobaciones posteriores equivalentes a `supabase/review/20261112214849_postcheck.sql` y volver a comparar inventarios sin escrituras operativas concurrentes.

### SQL sin posición de despliegue

- `supabase/review/team_scope_prototype.sql` es un prototipo deliberadamente bloqueado fuera de `review_mode=isolated`; no es una migración productiva.
- `supabase/review/operational_rls_patch.sql` conserva el modelo anterior de acceso por departamento y puede entrar en conflicto conceptual con la autorización por equipo. No debe aplicarse junto con el modelo final sin integrar expresamente las protecciones que aún se necesiten.
- Los archivos `preflight`, `postcheck` y `operational_readiness` son herramientas de inventario/revisión; no son migraciones.

### Incompatibilidades y dependencias que requieren resolución

- El prototipo de equipos no tiene una ruta administrativa productiva para crear/cerrar asignaciones.
- La migración de tareo depende de ese prototipo, de la extensión `btree_gist`, del constraint histórico de duración y de cuerpos/owners/ACL reales aún no comparados.
- La creación de reservas abortará ante cruces históricos; esos casos deben conciliarse en una copia, sin corrección automática.
- Clientes antiguos pueden actualizar sin `record_revision`; el cambio de frontend y backend debe coordinarse.
- El padrón organizacional, los catálogos y asignaciones reales no están convertidos en una migración de datos aprobada. Los datos del Excel no deben incorporarse al repositorio.
- El cierre mensual sigue en modo `disabled/preview`; no existe enforcement SQL aprobado.

## 4. Privacidad, secretos y archivos para GitHub

- Se revisaron 95 archivos rastreados o nuevos no ignorados.
- `.env.local`, `private-data/`, `dist/`, `node_modules/`, `supabase/.temp/` y `tsconfig.tsbuildinfo` están ignorados.
- `git ls-files` confirma que `.env.local` y `private-data/` no están rastreados.
- No hay `.xlsx`, `.xls`, `.csv`, ZIP, dump, base local, certificado, clave privada ni respaldo dentro del conjunto candidato.
- El escaneo no encontró claves privadas, service-role, JWT, tokens GitHub/AWS/Google, secretos Supabase ni contraseñas asignadas.
- `.env.example` ya forma parte del repositorio y contiene únicamente la URL pública del proyecto y una clave `sb_publishable_`; no contiene service-role ni secreto. Es configuración pública del cliente, no una credencial privilegiada.
- Los correos de las pruebas usan dominios sintéticos `.invalid`. La documentación contiene referencias operativas conocidas, incluida la cuenta indicada para Drive; no contiene filas del padrón ni datos personales del libro Excel.
- Los libros, diagnósticos con datos y copias locales continúan en `private-data/` o fuera del repositorio.

Antes de cada commit debe repetirse el escaneo sobre el conjunto exacto que se vaya a preparar con `git add`.

## 5. Validación ejecutada nuevamente

| Comando | Resultado |
| --- | --- |
| `npm.cmd ls --depth=0` | Correcto; dependencias declaradas instaladas, sin paquetes faltantes reportados |
| `npm.cmd run check` | Salida 0 |
| `npm.cmd run test` | **139/139 aprobadas**, 0 fallidas, 0 omitidas, 40,41 s |
| `npm.cmd run build` | Salida 0; Vite 6.4.6, 1.665 módulos, 7,17 s |
| `git diff --check` | Sin errores de whitespace |

La compilación generó `dist/assets/index-Npw2V4Oo.js` de 1.472,07 kB (428,50 kB gzip) y mostró la advertencia de chunk mayor de 500 kB. Es un riesgo de tiempo de carga que debe medirse en Android/red móvil; no es un error de compilación.

No se repitieron contra servicios reales los escenarios de Google OAuth, F5 con sesión productiva, PostgREST, usuarios reales, Android físico, consola del navegador ni concurrencia PostgreSQL de dos conexiones. Siguen pendientes y no se consideran validados por JSDOM/PGlite.

## 6. Worker que corresponde a producción

El Worker canónico de este repositorio es **`tareo360-operativo`**.

Evidencia pública y de solo lectura:

- `https://tareo360-operativo.ing-cocsa.workers.dev/build-info.json` informa commit `a56ce50`, proyecto Supabase `lzinqccixnlxjyghozyf`, modo producción y `source_sha256` `ec4257f81f39f2e997afb12da5ef0301f4a1be49d4504404c3c611f27060a919`.
- El hash recalculado desde un archivo limpio de `a56ce50`, usando el mismo algoritmo del build, coincide exactamente con ese valor.
- `https://tecsurgo.ing-cocsa.workers.dev/build-info.json` también responde y declara el mismo commit/proyecto, pero su `source_sha256` es distinto: `584376080b619948734ca183a3dc6a30443dda8606404fac98d6671e96c53cc8`.
- La URL de producción documentada por el proyecto también apunta a `tareo360-operativo`.
- `backup-worker/wrangler.toml` corresponde a otro Worker, `tareo360-daily-backup`; no es el frontend.

Por tanto, `tecsurgo` es una publicación paralela o divergente y no debe usarse como destino de esta integración. Antes de cualquier despliegue conviene revisar en el panel de Cloudflare sus rutas, origen de build y fecha para decidir posteriormente si se conserva o retira. No se publicó ni modificó ninguno.

## 7. Lista exacta pendiente para el primer despliegue seguro

1. Revisar y aprobar este diff completo, incluidos los archivos nuevos y la advertencia de tamaño.
2. Decidir el alcance del primer lanzamiento: solo frontend compatible o frontend más padrón/equipos/tareo. No mezclar activaciones parciales sin una matriz de capacidades.
3. Crear un commit local revisable en esta rama y ejecutar el escaneo de secretos sobre el índice exacto; después, y solo con autorización, hacer push y abrir la revisión correspondiente.
4. Obtener un respaldo PostgreSQL real y comprobar su restauración en un proyecto/instancia aislada. La copia de archivos local no reemplaza este paso.
5. Ejecutar inventarios de solo lectura en la copia y comparar exactamente esquema, migraciones ya aplicadas, funciones, owners, ACL, políticas, triggers, extensiones y datos con los preflight.
6. Determinar si `20261112214849_user_administration.sql` ya está aplicada total o parcialmente en Supabase; nunca reaplicarla por nombre solamente.
7. Ensayar y aprobar `20261113162103_personnel_directory.sql` después de administración.
8. Convertir el prototipo de equipos en una migración productiva, implementar su gestión administrativa y preparar asignaciones verificadas sin datos personales en Git.
9. Convertir la candidata de tareo en migración productiva posterior a equipos; verificar `btree_gist`, cruces históricos, constraints, triggers, owners y ACL.
10. Definir y ejecutar fuera de Git el procedimiento autorizado de importación del padrón, catálogos y asignaciones, con vista previa, conciliación y rollback.
11. Probar en el entorno aislado con cuentas reales de prueba: administrador activo, pendiente, inactivo, supervisor, jefe asignado y jefe ajeno; comprobar RLS mediante API/PostgREST.
12. Probar Google OAuth y restauración tras F5 sin cambiar las redirecciones que ya funcionan; revisar expiración/refresco y recuperación de errores.
13. Probar el flujo completo en Android físico y anchos 360/375/390/412, consola limpia, botón Atrás, menú, teclado de hora, Excel exportado y red móvil lenta.
14. Probar dos conexiones/dispositivos concurrentes: idempotencia, exclusión de horarios, edición obsoleta, bloqueos y reintentos.
15. Confirmar en Cloudflare que el destino es `tareo360-operativo`, revisar variables públicas/build command/rutas y excluir `tecsurgo` y `tareo360-daily-backup` del despliegue del frontend.
16. Preparar ventana, responsables, observabilidad y plan de corrección/restauración. Coordinar migraciones backend antes del frontend que las use.
17. Repetir `check`, `test`, `build`, escaneo del índice y smoke test del artefacto final sobre el commit exacto que se desplegará.
18. Obtener autorización explícita separada para commit/push, SQL de staging/producción y despliegue de Cloudflare.

## 8. Estado final de esta preparación

La rama local está preparada para revisión técnica y conserva todas las funcionalidades anteriores. El código compila y las 139 pruebas pasan. La publicación del código en Git aún requiere aprobación y el primer despliegue funcional con Supabase permanece bloqueado por el respaldo/restauración, el inventario real, la migración productiva de equipos y la conversión final de la migración de tareo.

No se modificaron Supabase, Google Drive, GitHub ni Cloudflare durante esta preparación.
