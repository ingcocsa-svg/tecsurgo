# Revisión previa de la migración de administración

> **Actualización de esquema:** la revisión independiente posterior confirmó que los cinco helpers existentes están en `tareo_private`. La corrección actual los conserva sin reemplazarlos y utiliza ese esquema. Consultar `COMPATIBILIDAD_TAREO_PRIVATE.md` para el SQL vigente, las 46 pruebas y las definiciones reales todavía pendientes. Las referencias de este informe a reemplazar helpers y su SHA anterior corresponden a la revisión histórica.

Proyecto solicitado: `lzinqccixnlxjyghozyf`. Fecha de revisión: 12 de noviembre de 2026 (Lima).

**Dictamen provisional: no aplicar todavía.** La versión revisada pasa las pruebas locales; falta comparar con el inventario real del servidor antes de certificar compatibilidad. El usuario confirmó que `ing.cocsa@gmail.com` ya tiene `role='admin'` y `active=true`. Esta confirmación no se presenta como una lectura independiente del servidor.

Las consultas remotas de solo lectura devolvieron `Unknown tool` para `supabase.execute_sql`, `supabase.list_tables` y `supabase.get_project`. El usuario indicó que restablecerá el conector. No se ejecutó SQL en el proyecto, ni se creó un respaldo de su base real, ni se hizo push o despliegue.

## Archivos entregados

- SQL completo revisado: `supabase/migrations/20261112214849_user_administration.sql`.
- Inventario SQL de solo lectura: `supabase/review/20261112214849_preflight.sql`.
- Validación SQL posterior, también de solo lectura: `supabase/review/20261112214849_postcheck.sql`.
- Pruebas adicionales: `tests/migration-review.test.mjs` y `tests/fixtures/migration-review-db.mjs`.
- Copia exacta del SQL anterior, excluida de Git: `backups/revision_user_administration_20261112/20261112214849_user_administration_original.sql`. Es una copia de código, **no un respaldo de la base**.

SHA-256 del SQL original antes de esta revisión: `45a3b0cfa0f936407b68554241afde5613db9814089b7d27aa1ff29fdf94b667`.

SHA-256 de la migración revisada: `865239f65ab4c7c493cc9681b83084778721a50fe34728f2791e2d6395f416dc`. El manifiesto de los tres archivos SQL y el diff contra el original se conservaron en `backups/revision_user_administration_20261112/`, excluidos de Git.

Validación local final: `npm.cmd run check` correcto y `npm.cmd run test` con **39 pruebas aprobadas**: 5 de lógica operativa, 9 de esta revisión, 14 de administración/RLS y 11 de interfaz. `git diff --check` correcto. No se modificó el commit `b1d1431` ni se añadieron archivos al índice.

## Evaluación de los requisitos

| Revisión | Resultado y límite |
| --- | --- |
| Compatibilidad con esquema real | Pendiente de inventario remoto. Compatible en pruebas con el esquema inicial local, también ante permisos heredados y políticas antiguas adicionales. La migración ahora aborta ante diferencias críticas en vez de sobrescribirlas. |
| Administrador existente | La migración no modifica `role`, `active`, UUID, correo, DNI, departamento, fechas ni otros campos históricos de ningún perfil. Los activos reciben únicamente el nuevo estado `approved`. Se verifica su conservación antes de confirmar. No ejecutar el procedimiento de creación/activación inicial: ya existe administrador. |
| Datos operativos | No hay `INSERT`, `UPDATE`, `DELETE` ni `TRUNCATE` dirigidos a departamentos, catálogos, tareos o `record_audit`. Cambian sus políticas y permisos, no sus filas. Las pruebas comparan todos los valores antes/después y los encuentran idénticos. |
| Administradores activos exclusivamente | La RPC comprueba `auth.uid()` y el perfil `admin/active/approved`; serializa escrituras y vuelve a comprobar al actor tras el bloqueo. Jefe, supervisor, pendiente, suspendido y anónimo no pueden procesar decisiones. |
| Autoasignación admin | La RPC solo asigna Supervisor/Jefe a usuarios no administrativos. Rechaza operaciones sobre el propio acceso. La edición directa queda bloqueada por ACL y políticas restrictivas, incluso con un permiso de escritura heredado y una política permisiva antigua. |
| Último administrador | Un trigger impide desactivarlo, cambiar su rol o eliminar su perfil mediante los caminos revisados. La aplicación no elimina cuentas. El propietario de la base conserva autoridad para alterar o desactivar protecciones; ninguna política RLS limita a un superusuario. |
| Auditoría | Actor y destinatario se identifican en servidor; cambios y auditoría se confirman o revierten juntos. Historial solo legible por administradores activos. Sin permisos de escritura ni de manipulación de su secuencia para clientes. |
| RPC / SECURITY DEFINER | Envoltorios públicos `SECURITY INVOKER`; implementación privilegiada en `tareo360_user_admin`, con `search_path=''`, nombres cualificados y comprobaciones explícitas. Esquema sin `CREATE` para clientes. Falta verificar propietarios, grants, funciones y vistas existentes del servidor. |

## Hallazgos y cambios locales justificados

1. **Permisos heredados y política de edición propia.** Se reprodujo en PostgreSQL aislado una autoasignación de rol con el SQL anterior, bajo dos condiciones adicionales: `authenticated` hereda `UPDATE` de otro rol y existe una política antigua que permite actualizar su propio perfil. No hay evidencia de que esas condiciones existan en el proyecto real. Se añadieron políticas restrictivas de `INSERT/UPDATE/DELETE` sobre `profiles` para obligar a utilizar la RPC. Se conserva el flujo de aprobación por servidor, que fue probado.
2. **Aclaración sobre permisos por columna.** PostgreSQL revoca también los permisos por columna del mismo destinatario al revocar los de tabla. La hipótesis inicial de que esos grants directos sobrevivían fue descartada por prueba y documentación. El riesgo anterior procede de otro rol heredado, no de un grant directo al mismo rol.
3. **Acceso anónimo heredado.** Una política `SELECT` permisiva preexistente para `anon` podía quedar fuera de las nuevas políticas dirigidas solo a `authenticated`. Se añadieron restricciones anónimas en las cinco tablas existentes. Se comprobó el bloqueo frente a una política antigua que autorizaba leer tareos.
4. **Fechas históricas.** El `UPDATE` original para rellenar `approval_status` disparaba `profiles_timestamp`, cambiando `updated_at`. La revisión bloquea escrituras concurrentes de perfiles, comprueba que solo exista el trigger de fecha conocido, lo suspende dentro de esa única transacción para el relleno y lo restaura antes de confirmar. No se deshabilitan triggers de autorización ni se usa `session_replication_role`. Una instantánea temporal y una comparación final obligan a conservar todos los campos anteriores y todos los administradores activos; si hay diferencia, falla la transacción.
5. **Privilegios predeterminados.** Se revocan explícitamente permisos de cliente sobre el esquema privado y la secuencia de auditoría. Así no se heredan inadvertidamente `CREATE` o manipulación de secuencia desde una configuración de privilegios predeterminados distinta.
6. **Cambios inesperados del esquema.** Se agregaron comprobaciones de tablas/RLS, roles cliente sin bypass/propiedad, firma/propiedad de helpers, objetos nuevos ya existentes, nombre de argumento de `is_manager_of` y triggers de `profiles`. Estas comprobaciones son deliberadamente estrictas: una diferencia legítima exige revisión, no saltarse la comprobación. La variante actual requiere al menos un administrador activo, como corresponde a este proyecto.
7. **Transacción acotada.** `lock_timeout=5s` y `statement_timeout=120s`. Si no se obtiene un bloqueo oportunamente o hay un error, se detiene el proceso. El script contiene `BEGIN` y `COMMIT`; no es idempotente ni debe reaplicarse.

## Información que debe comprobarse en el servidor

Ejecutar exclusivamente `20261112214849_preflight.sql` en el proyecto indicado, o consultar los mismos metadatos mediante el conector restablecido. El script usa una transacción de solo lectura y devuelve metadatos, el UUID/estado del administrador indicado, indicadores de identidad Google y huellas/recuentos, sin contraseñas, hashes de contraseña, JWT ni filas operativas.

Antes de dar conformidad se debe comprobar:

- Tipos, columnas, constraints, índices y RLS de las cinco tablas; ausencia de las columnas/objetos nuevos y de índices/políticas homónimos que entren en conflicto.
- Definición, argumentos, propietario y permisos de `is_admin`, `is_active`, `is_manager_of`, `touch_updated_at`, creación de perfiles y demás funciones de servidor relacionadas. `CREATE OR REPLACE` preserva el propietario de helpers existentes; el script comprueba que puedan consultar perfiles sin recursión de RLS. No debe aplicarse desde un rol cliente.
- Todas las políticas permisivas y restrictivas existentes. Las restricciones adicionales hacen `AND` con las demás políticas; no corrigen automáticamente una política amplia que filtre mal departamento/propietario para usuarios activos. Una política restrictiva adicional puede, por el contrario, bloquear accesos legítimos y debe revisarse.
- Vistas y otras RPC `SECURITY DEFINER` que lean o escriban perfiles/registros: pueden eludir el RLS de las tablas dependiendo de su propietario/configuración. La migración no las elimina ni revoca indiscriminadamente porque podrían tener funciones operativas necesarias.
- `anon/authenticated` sin `BYPASSRLS`, sin superusuario y sin heredar propiedad o permisos privilegiados; revisar los grants por otras membresías.
- Triggers de perfiles y de Auth. La revisión se detiene si un trigger distinto del de fecha conocido pudiera ejecutarse durante el relleno. El trigger de registro debe seguir creando perfiles pendientes con rol Supervisor y nunca tomar el rol de `user_metadata`.
- Administrador confirmado con mismo UUID, `admin/active`; para verificar el acceso Google real, comprobar los indicadores Auth y después iniciar sesión. La migración no otorga privilegios por coincidencia de correo ni vuelve a activar esa cuenta.
- Esquemas expuestos de la Data API: verificar también en el Dashboard; que el inventario SQL no muestre un ajuste no demuestra que el esquema privado esté oculto. `tareo360_user_admin` no debe exponerse.
- Historial de migraciones: no utilizar un `db push` general antes de reconciliarlo. El esquema inicial local puede no figurar en el historial de una base creada por SQL Editor y no debe ejecutarse de nuevo.

No se modifican Auth, claves de Supabase, configuración Google, Drive, catálogos ni registros para resolver estas dudas.

## Procedimiento de respaldo propuesto — todavía sin ejecutar

1. Acordar una ventana breve sin altas, aprobaciones ni escrituras operativas; conservar acceso de propietario al Dashboard. Confirmar el proyecto por su referencia, no solo porque la base se llame `postgres`.
2. Obtener un respaldo restaurable reciente. Verificar en Database → Backups qué respaldo/PITR está disponible para el plan real. Si no existe un punto suficiente, preparar un respaldo lógico autorizado. La copia incremental de Drive no sustituye un respaldo PostgreSQL completo.
3. El respaldo debe cubrir filas de las tablas públicas, perfiles, Auth/identidades, esquema, constraints, índices, secuencias, funciones, triggers, políticas, propietarios/grants y el historial de migraciones. Documentar por separado ajustes de OAuth y Data API sin copiar secretos al repositorio. Los objetos de Storage, si existen, no quedan respaldados por un dump de su mera metadata.
4. Si se elige CLI, revisar primero `supabase db dump --help` con CLI 3.1.0 y disponer de sus prerrequisitos. Se comprobó localmente que esta versión utiliza `--remote=...`; no usar instrucciones antiguas de `--db-url`. Ejemplo futuro con autenticación previa autorizada y una carpeta privada ya preparada:

   ```powershell
   # EJEMPLO FUTURO: no se ha ejecutado. No poner contraseñas en la línea de comandos.
   # $tareoBackupDir debe ser una carpeta privada y no compartida; no el repositorio.
   npm.cmd exec --yes --package=supabase@3.1.0 -- supabase db dump --remote=lzinqccixnlxjyghozyf --role-only --file "$tareoBackupDir/roles.sql"
   npm.cmd exec --yes --package=supabase@3.1.0 -- supabase db dump --remote=lzinqccixnlxjyghozyf --schema=public,auth,tareo_private --file "$tareoBackupDir/schema.sql"
   npm.cmd exec --yes --package=supabase@3.1.0 -- supabase db dump --remote=lzinqccixnlxjyghozyf --schema=public,auth,tareo_private --data-only --use-copy --file "$tareoBackupDir/data.sql"
   ```

   Estos comandos no se consideran un respaldo completo hasta comprobar el contenido y la restauración. Añadir al alcance cualquier otro esquema propio y el historial que revele el inventario. Revisar expresamente cómo se respaldan/restauran las personalizaciones de `auth`, incluido el trigger que crea perfiles; los esquemas gestionados requieren un procedimiento de restauración compatible con Supabase. Una sesión CLI que no tenga autenticación o acceso suficiente requiere intervención del propietario; no rotar claves ni conceder permisos automáticamente.
5. Verificar código de salida, tamaño, fecha, cobertura y SHA-256 de los archivos. Guardar el respaldo cifrado, fuera de Git y de ubicaciones compartidas/sincronizadas no autorizadas. No pegar su contenido ni secretos en el chat. Los archivos de datos/Auth son sensibles.
6. Probar la restauración en un destino aislado previamente autorizado y comparar recuentos, relaciones, perfiles y administrador por UUID. No declarar que el respaldo es válido basándose solo en que se creó un archivo. Conservar aparte el resultado de preflight y las definiciones/grants anteriores para una eventual reversión selectiva.

## Aplicación propuesta — requiere revisión final y autorización nueva

1. Completar el inventario real y resolver todas las diferencias; registrar el SHA-256 exacto del SQL que se autorice. Mantener la aplicación nueva disponible para pruebas locales, pero sin publicar.
2. Confirmar respaldo probado, ventana sin escrituras y administrador existente. Guardar recuentos y huellas de las cuatro tablas operativas del preflight.
3. Ejecutar **únicamente** el archivo revisado, en el SQL Editor del proyecto correcto o mediante un cliente PostgreSQL con parada en el primer error. No ejecutar el esquema inicial, seed, bootstrap de administrador, `db reset`, `db push` general ni reparaciones automáticas del historial.
4. El script se aplica completo y en una sola transacción. Si una comprobación falla, no quitarla ni continuar por fragmentos: cancelar/revertir la transacción y revisar la diferencia. En una sesión que quede en error, ejecutar `ROLLBACK`, sin confirmar cambios parciales.
5. No activar el primer administrador: ya existe. Su nuevo `approval_status` será `approved`; `approved_at/approved_by` históricos quedan nulos cuando no se conocen, sin impedir su acceso.
6. Si se usa SQL Editor, registrar la aplicación en el historial de migraciones solo después de verificar la ejecución real y mediante un procedimiento aprobado; no marcar como aplicadas migraciones que no se ejecutaron.

## Validación posterior propuesta

1. Ejecutar `20261112214849_postcheck.sql`, de solo lectura, antes de reanudar escrituras. Mismo UUID/admin/active, estado `approved`, al menos un administrador activo y cero estados incoherentes. Las cuatro huellas/recuentos deben coincidir exactamente con preflight bajo la ventana sin escrituras. Son comprobaciones de consistencia; no sustituyen el respaldo.
2. Confirmar RLS activa, trigger de fecha restaurado, políticas restrictivas, wrappers invocadores, implementaciones privilegiadas con `search_path` fijo, permisos de ejecución y esquema no expuesto. Clientes sin `CREATE` en esquema privado, sin modificar el lock, sin editar historial ni manipular su secuencia.
3. Iniciar sesión con Google como el administrador existente y comprobar el módulo/listado real sin volver a concederle privilegios. Comprobar pendientes sin consultas operativas; jefe/supervisor sin administración y con su alcance correcto.
4. Probar aprobación, rechazo, asignación y suspensión **solo con cuentas sintéticas independientes en un entorno autorizado**. Verificar auditoría atómica y que, con la misma sesión/token, una cuenta desactivada ya no lee/escribe ni consulta auditoría operativa. No probar sobre trabajadores reales.
5. Probar intentos de cambiar el propio rol a admin, llamadas RPC no autorizadas, escrituras directas y decisiones con revisión obsoleta; todos deben fallar. Probar último administrador y decisiones concurrentes en una copia aislada, no desactivar al principal en producción para experimentar.
6. Revisar advisors y errores de RLS/recursión en el servidor autorizado. Comprobar OAuth y la interfaz local con el nuevo backend. No publicar GitHub/Cloudflare como parte de esta revisión.

## Reversión

Antes del `COMMIT`, cualquier error de la migración invalida la transacción; al revertirla se restauran también los cambios de triggers, grants y políticas. El script no debe trocearse ni confirmarse parcialmente.

Después del `COMMIT`, un `ROLLBACK` ya no deshace la migración. Preferir una corrección hacia adelante revisada, o preparar una reversión selectiva a partir de las definiciones/ACL reales capturadas. No ejecutar `DROP SCHEMA ... CASCADE`, no borrar la auditoría ni quitar columnas que ya contengan decisiones. Una restauración completa en producción necesita autorización separada y un plan para los cambios posteriores al respaldo. No se preparó un supuesto rollback universal sin conocer el estado remoto previo.

## Referencias

- [PostgreSQL REVOKE](https://www.postgresql.org/docs/current/sql-revoke.html): permisos directos, heredados y revocación por columna.
- [PostgreSQL CREATE POLICY](https://www.postgresql.org/docs/current/sql-createpolicy.html): combinación de políticas permisivas y restrictivas.
- [Respaldos Supabase](https://supabase.com/docs/guides/platform/backups) y [respaldo/restauración con CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore): alcance y restauración verificada.
