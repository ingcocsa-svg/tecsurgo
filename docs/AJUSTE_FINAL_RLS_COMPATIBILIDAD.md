# Ajuste final local de RLS y departamentos

Proyecto TAREO360, referencia `lzinqccixnlxjyghozyf`. Fecha: 12 de noviembre de 2026 (Lima).

**Estado:** corrección y validación local terminadas. No se ejecutó SQL remoto, no se modificaron credenciales ni datos reales y no se realizaron commits, push o despliegues. El administrador principal existente no se alteró. La migración continúa pendiente de revisión final y autorización de aplicación.

SQL completo: `supabase/migrations/20261112214849_user_administration.sql`.

SHA-256 vigente: `2a8469512c77945d8036a49cb39a242bb8aae35ec65cd3332557296ac4770bd9`.

## Hallazgos y solución

La política histórica local `records_read` admite al propietario por `owner_id=auth.uid()`, aunque el departamento de su perfil haya cambiado. `records_update` contiene la misma alternativa. Además, `audit_read` admite al actor por `changed_by=auth.uid()`. Esas ramas necesitan un límite adicional para cumplir la decisión funcional definitiva. La política histórica de lectura tampoco permite a un supervisor consultar registros de sus compañeros del mismo departamento.

Se mantienen las políticas anteriores y sus OID/dependencias, incluida la familia `tareo_private`. No se utiliza CREATE OR REPLACE, ALTER o DROP sobre las cinco funciones canónicas. La retirada de `profiles_admin_update`, que ya formaba parte del módulo, sigue vigente para obligar a usar la RPC de usuarios.

Se añaden las siguientes políticas:

| Política nueva | Alcance y finalidad |
| --- | --- |
| `records_department_guard` | Restrictiva ALL con USING y WITH CHECK. Admin global; jefe/supervisor activo y aprobado únicamente en el departamento actual no nulo de su perfil real. Limita las ramas antiguas de propietario y cualquier SELECT/UPDATE permisivo más amplio. |
| `records_department_read` | Permisiva SELECT para consultar el equipo del departamento. No concede UPDATE, INSERT ni DELETE. |
| `records_update_role_guard` | Restrictiva UPDATE: admin, propietario o jefe del departamento, siempre dentro del límite anterior. No concede al supervisor edición de sus compañeros. |
| `record_audit_department_guard` | Restrictiva ALL: admin o auditoría asociada a un registro realmente visible bajo RLS. `changed_by` deja de ser un acceso alternativo fuera del área. |
| `record_audit_department_read` | Permisiva SELECT para consultar el historial del equipo visible. Auditoría huérfana o de registros eliminados: solo admin. |
| `catalog_admin_*_guard` | Restrictivas INSERT/UPDATE/DELETE. Solo administradores; se conservan las políticas administrativas existentes y no se concede DELETE adicional. |
| `departments_admin_*_guard` | Restrictivas INSERT/UPDATE/DELETE. Solo administradores; reutilizan las políticas existentes. |
| `profiles_read_scope_guard` | Restrictiva SELECT: perfil propio, admin global o jefe activo que consulte perfiles activos de su área. Un pendiente puede leer su propio estado. |

Las políticas restrictivas se combinan mediante AND con las permisivas; una nueva permisiva de lectura no neutraliza el límite restrictivo. Véase [CREATE POLICY de PostgreSQL](https://www.postgresql.org/docs/current/sql-createpolicy.html) y [RLS en Supabase](https://supabase.com/docs/guides/database/postgres/row-level-security).

Se conservan las restricciones activas y anónimas anteriores. La constraint `profile_active_matches_approval` obliga a que `active` equivalga a estado `approved`; por ello los helpers canónicos basados en `active` son coherentes con el nuevo estado. Las cuentas pendientes, rechazadas y desactivadas no acceden a información operativa.

El preflight ahora comprueba también que los clientes no hereden la propiedad de ninguna de las cinco tablas: un propietario heredado podría omitir RLS. No se eliminó ninguna validación anterior, incluida la comparación estricta del cuerpo de `touch_updated_at()`.

## Catálogos compartidos

La lectura general sigue sin filtros por departamento tanto en SQL como en la consulta React. Se mantienen `catalog_read`, el guard de actividad y los metadatos `department_id` existentes; ese metadato no restringe lectura ni opciones de los formularios. No se modifica ni migra su contenido ni el índice de nombres existente. Los supervisores y jefes consultan los catálogos y no adquieren autorización administrativa de escritura.

## Cambios de departamento e históricos

- Cambiar el departamento mediante `admin_manage_user` modifica el perfil y registra antes/después en `user_approval_audit`; no traslada los registros ni cambia sus responsables.
- Desde la siguiente consulta, el mismo JWT deja de ver o actualizar registros del área anterior, aun cuando el usuario sea propietario o conozca el UUID. También pierde acceso a su auditoría antigua fuera del área.
- Los registros históricos siguen perteneciendo al departamento original y son consultables por sus usuarios autorizados y por el administrador. Volver a ese departamento restablece lectura según las reglas actuales.
- Un perfil sin departamento no pertenece a un departamento compartido NULL. Los registros históricos sin departamento quedan visibles al administrador.
- Se mantienen los triggers operativos originales: propiedad, departamento y tipo no reasignables; supervisor no edita aprobados; jefe revisa el estado de registros ajenos de su área, sin cambiar su contenido; creación propia y reglas de solapamiento existentes.
- Los datos ya descargados o exportados no pueden retirarse retroactivamente. React revalida el perfil al recuperar foco y cada 30 segundos; la autorización de cada consulta sigue en PostgreSQL.

## Administración de departamentos con base vacía

No existía pantalla de gestión. Se agregó `DepartmentAdministration` dentro de Administración de usuarios, disponible solo al administrador activo. Reutiliza la tabla `public.departments`, sus políticas `departments_admin_insert/update` y las operaciones estándar de Supabase; no añade funciones SECURITY DEFINER ni claves privilegiadas.

Permite crear, renombrar, activar y desactivar, con confirmación antes de guardar, errores visibles y diseño adaptable a celular. No ofrece borrado. Las actualizaciones verifican también nombre y estado originales para evitar sobrescribir silenciosamente otra edición. La migración concede explícitamente INSERT/UPDATE a authenticated en esa tabla, sujetos a RLS administrativa; no concede DELETE.

Los departamentos inactivos permanecen visibles para gestión y referencias históricas, pero no son opciones habilitadas de asignación. Si no hay departamentos, se indica crear el primero antes de aprobar. La RPC rechaza departamentos inexistentes/inactivos, incluso si el cliente modifica manualmente el UUID. El chequeo toma un bloqueo FOR SHARE para serializar la comprobación con una desactivación concurrente. Las restricciones administrativas de usuarios se conservan: no se permite autoeditar el acceso, crear administradores por correo/metadata ni desactivar al último administrador.

**Semántica de desactivación:** no desactiva en cascada cuentas ni bloquea su operación existente; conserva los históricos. Impide aprobaciones y cambios de permisos que requieran ese departamento activo. Para retirar el acceso a una cuenta se utiliza Desactivar acceso. Esta decisión evita suspender involuntariamente todo un equipo desde la pantalla de departamentos. No se inventó ningún departamento ni se prepararon INSERT de producción.

## Matriz efectiva prevista

Se aplica a usuarios activos/aprobados, excepto la última fila.

| Operación | Administrador | Jefe de área | Supervisor | Pendiente / rechazado / desactivado |
| --- | --- | --- | --- | --- |
| Leer registros | Todos los departamentos, incluso NULL | Departamento actual | Departamento actual, incluido equipo | No |
| Crear registros | Propios, conforme a reglas existentes | Propios de su área | Propios de su área | No |
| Modificar registros | Conforme a triggers existentes, global | Propios y revisión de estado del equipo de su área | Propios de su área, respetando bloqueo de aprobados | No |
| Leer auditoría operativa | Global, incluida huérfana | Registros visibles de su área | Registros visibles de su área | No |
| Consultar catálogos | Global | Global | Global | No |
| Gestionar catálogos | INSERT/UPDATE existentes; sin nuevo DELETE | No | No | No |
| Leer departamentos | Metadatos globales, incluidos inactivos | Metadatos globales | Metadatos globales | No |
| Crear/renombrar/activar departamentos | Sí, con RLS | No | No | No |
| Leer perfiles | Todos | Propio y activos de su área | Propio | Propio |
| Aprobar/rechazar/asignar/desactivar usuarios | RPC, con protecciones existentes | No | No | No |
| Leer auditoría de aprobaciones | Sí | No | No | No |

No se añaden permisos DELETE operativos. El nombre de otros supervisores puede no estar disponible al supervisor porque la lectura de perfiles continúa limitada; no se amplían permisos de datos personales para mostrar nombres.

## Archivos modificados en este ajuste

| Archivo | Cambio |
| --- | --- |
| `supabase/migrations/20261112214849_user_administration.sql` | Guardas RLS, lectura departamental, comprobación de propiedad heredada, permisos administrativos de departamentos y bloqueo al validar asignaciones. |
| `src/DepartmentAdministration.tsx` | Nueva pantalla administrativa de departamentos. |
| `src/App.tsx` | Integra departamentos, carga también inactivos, lectura de equipo para supervisor y consulta sin edición de registros ajenos/aprobados. |
| `src/UserAdministration.tsx` | Solo ofrece departamentos activos para asignar; avisa cuando no hay ninguno. |
| `src/types.ts` | Metadatos opcionales de actividad/creación del departamento. |
| `src/user-administration.css` | Estilos adaptables y campos operativos de solo lectura. |
| `tests/department-isolation-db.test.mjs` | Doce casos PostgreSQL en memoria con identidades independientes y dos departamentos. |
| `tests/user-administration-ui.test.mjs` | Cuatro casos nuevos: base vacía y aprobación, edición/desactivación, fallo RLS y lectura del equipo/catálogos globales. |
| `docs/AJUSTE_FINAL_RLS_COMPATIBILIDAD.md` | Este informe. |
| `docs/VALIDACION_REMOTA_ADICIONAL.md` | Referencia a esta revisión más reciente, conservando el informe histórico. |

Los demás cambios pendientes del módulo anterior se conservaron. No se editó la migración histórica inicial ni se cambiaron dependencias/npm lock en este ajuste.

## Resultados de validación

| Comprobación | Resultado |
| --- | --- |
| `npm.cmd run check` | Correcto, código 0. |
| `npm.cmd run test` | **64 aprobadas, 0 fallos**, código 0 (48 anteriores + 12 PostgreSQL + 4 interfaz). |
| `npm.cmd run build` | Correcto, código 0. |
| `dist/index.html` | Generado, 0,63 kB. |
| `git diff --check` | Correcto; solo avisos de finales de línea Windows en archivos ya pendientes. |
| Commit e índice | HEAD `b1d1431`; no se añadieron archivos al índice ni se crearon commits. |

La primera ejecución de npm test dentro del aislamiento fue bloqueada por spawn EPERM; pruebas y compilación se ejecutaron después con permiso de procesos locales. En el desarrollo de los casos nuevos se corrigieron dos errores del propio escenario de prueba: sentencias múltiples en una consulta preparada y una corrección de registro observado que debía volver a borrador, conforme al trigger original. La ejecución final completa pasó sin cambiar esas reglas operativas.

Las pruebas usan PostgreSQL en memoria (PGlite), las definiciones históricas locales trasladadas a `tareo_private` solo en la fixture y sesiones con distintos auth.uid/SET ROLE. No utilizan credenciales ni llamadas remotas. Comprueban también políticas permisivas sintéticas más amplias, conservación del administrador y campos históricos, OID/cuerpos/ACL de los helpers, último administrador, RPC, rechazo y suspensión con el mismo JWT, anonimato, catálogos de otras áreas y conservación de formularios/demo de desarrollo.

## Compatibilidad y riesgos pendientes

1. La revisión independiente comunicada confirma compatibilidad principal de funciones, permisos y triggers. Se acepta esa evidencia sin atribuirla a una consulta remota realizada aquí. Los ensayos locales prueban la migración con el esquema sintético conocido, no todas las diferencias posibles del servidor.
2. Antes de aplicar esta versión, revisar el inventario completo real de columnas, constraints, índices, políticas y dependencias, vistas/RPC con privilegios y exposición de esquemas. Los límites nuevos protegen las rutas directas de tablas; otras funciones SECURITY DEFINER o vistas que omitan RLS requieren revisión propia. Confirmar los nombres de políticas administrativas de departamentos y su efecto permisivo: los guards restrictivos no otorgan acceso por sí solos.
3. Confirmar el diagnóstico literal `timestamp_guard_diagnostic.body_matches_guard` y la configuración completa de triggers si esa evidencia no fue incluida en la revisión independiente. No se flexibilizó el patrón ni se sustituyó el helper.
4. La migración sigue siendo de una sola aplicación, con precondiciones y reversión transaccional. No aplicar el archivo histórico inicial al servidor ni ejecutar bootstrap del administrador existente. Reconciliar antes el historial de migraciones real. Si una versión anterior fue aplicada, detenerse y preparar una migración incremental: no reaplicar esta.
5. Antes de autorizar la ejecución: disponer de respaldo restaurable probado del esquema/datos/auth/ACL, capturar preflight y huellas de tablas bajo una ventana sin escrituras y conservar el hash exacto del SQL aprobado. Usar el procedimiento de `REVISION_PREVIA_ACTIVACION.md` y los archivos review existentes, adaptado a esta versión.
6. Después de una aplicación autorizada: ejecutar el postcheck de solo lectura, comparar campos originales del administrador y huellas operativas, crear departamentos reales desde el panel y validar con cuentas Google independientes de dos áreas, un pendiente y un desactivado. Repetir lectura/escritura por UUID, transferencia y catálogos desde la API con las sesiones de cada usuario; no usar service_role para esas pruebas. No se hicieron esas pruebas remotas en esta tarea.
7. Vite conserva un aviso de bundle mayor de 500 kB (JavaScript 1.333,34 kB, gzip 386,89 kB). No impide compilar; sigue pendiente optimizar carga si se requiere mejor rendimiento móvil.
8. La gestión de departamentos reutiliza RLS y no añade un historial específico de cambios de nombres/estado. La auditoría de aprobaciones y de registros existente sí se conserva.

**No se declara compatibilidad remota definitiva ni se prepara una activación automática. Se detiene el trabajo antes de cualquier cambio remoto.**
