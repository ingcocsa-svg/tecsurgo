# Compatibilidad de la migración con tareo_private

> **Validación adicional posterior:** el usuario confirmó propietario `postgres`, search_path vacío, modos SECURITY y comportamiento de los cinco helpers. Consultar `VALIDACION_REMOTA_ADICIONAL.md` para el ajuste explícito INVOKER, las 48 pruebas, el SHA vigente y los bloqueos restantes. Este informe conserva el detalle y los resultados de la corrección anterior.

Proyecto: `lzinqccixnlxjyghozyf`. Corrección local del 12 de noviembre de 2026 (Lima).

**Resultado:** corregidas las referencias de esquema y completadas las pruebas locales con `tareo_private`. La migración permanece sin ejecutar. La compatibilidad de los cuerpos y permisos remotos sigue pendiente porque se proporcionaron nombres y ubicación, no las definiciones completas. No se hicieron consultas al proyecto ni nuevos intentos de restablecer el conector durante esta corrección.

SHA-256 del SQL corregido: `f4d03cd77ddd4c27c5b45d18c3ddf2bb61aee8fe9e253211a3099a6ae082319a`. Se verificó también que `.env.local` y el `.cmd` preexistente conservaron sus hashes, que el commit sigue siendo `b1d1431` y que no hay archivos añadidos al índice.

## Información confirmada y límites

La revisión independiente comunicada por el usuario confirma:

- `tareo_private.is_admin()`.
- `tareo_private.is_active()`.
- `tareo_private.is_manager_of(uuid)`.
- `tareo_private.touch_updated_at()`.
- `tareo_private.create_pending_profile()`.
- `profiles_timestamp` utiliza `tareo_private.touch_updated_at()`.
- El administrador principal existente conserva `role='admin'` y `active=true`.

No se han recibido los resultados de `pg_get_functiondef`, propietarios, `proconfig`, ACL, todas las definiciones de triggers ni el inventario completo de políticas del servidor. Las pruebas usan definiciones sintéticas derivadas del esquema histórico local. No se presentan como una copia de los cuerpos reales ni como pruebas ejecutadas en Supabase.

## Correcciones realizadas

| Elemento | Corrección y efecto |
| --- | --- |
| Precondiciones | Buscan los helpers y el trigger en `tareo_private`. Comprueban existencia, tipos, propietario, modo `SECURITY DEFINER`, `EXECUTE`, `USAGE` y `search_path` fijo. Si faltan permisos, se detienen sin concederlos a ciegas sobre el esquema existente. |
| Funciones existentes | Se retiraron del archivo los `CREATE OR REPLACE` que recreaban autorización en `public`. La migración no crea, reemplaza, mueve, elimina ni cambia permisos de las cinco funciones existentes. |
| Funciones homónimas | Si encuentra helpers homónimos en `public`, se detiene para revisar qué políticas dependen de cada uno. No borra duplicados automáticamente. |
| Dependencias RLS | Consulta `pg_depend`/`pg_policy` antes de crear las nuevas funciones y políticas. Rechaza dependencias de los helpers conocidos hacia otra familia de esquemas. Guarda los OID y las definiciones de las políticas anteriores y comprueba su conservación antes del `COMMIT`. |
| Nombre del argumento de is_manager_of | Se conserva el nombre real. Se valida la firma `(uuid)` y se preserva la función por OID; ya no se presupone que el argumento deba llamarse `p_department`. Al no reemplazar esa función no existe una razón para renombrar sus parámetros. |
| Políticas nuevas y RPC | Llaman explícitamente a `tareo_private.is_admin()` / `is_active()`. La implementación de escritura administrativa mantiene la comprobación del perfil real y su bloqueo tras verificar el helper. El listado y la auditoría nueva también exigen `role='admin'`, `active=true` y `approval_status='approved'` en el perfil del actor. |
| Trigger de fecha | Se comprueba el enlace por OID a `tareo_private.touch_updated_at()`. Se conserva la validación estricta de tipo de trigger, activación y cuerpo conocido para el relleno de estado. No se inventa ni reemplaza la definición alojada. |
| Altas de usuario | Se comprueba la firma de `tareo_private.create_pending_profile()`, ejecución privilegiada, propietario/configuración y vínculo de un trigger de alta habilitado. No se crea un segundo trigger de altas ni se reemplaza el existente. |
| Protección administrativa | Continúan la prohibición de modificar el propio acceso, la protección del último administrador, las revisiones optimistas, la auditoría atómica y el bloqueo de edición directa incluso con permisos heredados. |
| Conservación | Siguen las instantáneas y comparaciones de perfiles. Se añaden comparaciones finales de cuerpo, OID, propietario, ACL y configuración de los cinco helpers y de las dependencias de las políticas existentes. Cualquier diferencia aborta la transacción. |

El esquema `tareo360_user_admin` sigue reservado al lock transaccional y a las funciones del nuevo módulo. La autorización existente mantiene una sola familia canónica en `tareo_private`. Los únicos puntos de entrada públicos nuevos son las RPC `admin_list_users` y `admin_manage_user`, con `SECURITY INVOKER`. La función privilegiada de gestión mantiene sus verificaciones explícitas de identidad, rol/estado, destinatario y revisión.

La restricción `active = (approval_status='approved')` mantiene el nuevo estado sincronizado con el booleano que utilizan los helpers históricos de las pruebas. No es necesario imponer otro cuerpo de función que incorpore `approval_status`. La semántica de los helpers reales aún debe comprobarse con su código fuente.

La política `profiles_admin_update` es la única política anterior cuya retirada es intencionada: la escritura administrativa pasa a la RPC. Las demás políticas originales de las cinco tablas se preservan por OID y contenido. Se agregan las restricciones nuevas de suspensión, anonimato y escritura directa descritas en la revisión anterior.

## Validaciones conservadas que pueden detener la aplicación

La validación de `touch_updated_at()` admite por ahora el cuerpo local normalizado `beginnew.updated_at=now();returnnew;end;` y `search_path=''`. Esa comprobación describe el contrato local revisado, **no una afirmación sobre el cuerpo remoto**. Una definición real equivalente que use, por ejemplo, `clock_timestamp()` o calificación distinta no se acepta automáticamente. La prueba correspondiente confirma que la transacción se detiene y conserva el cuerpo distinto sin sustituirlo.

Los helpers de autorización deben devolver un booleano escalar, ejecutar con propietario apto para consultar perfiles sin recursión de RLS, tener `SECURITY DEFINER`, permiso de ejecución para `authenticated` y `search_path=''` en la variante revisada. El esquema debe permitir `USAGE` al cliente requerido por las RPC invocadoras y no permitirle `CREATE`. Una configuración real distinta exige revisión explícita, sin eliminar estas comprobaciones para conseguir que el archivo se ejecute.

El trigger de altas esperado por el contrato de prueba es un trigger por fila, habilitado en origen, `AFTER INSERT` sobre `auth.users`. Solo se confirmó su función, no todos esos atributos en la base real. Si difieren, la precondición se detendrá. Hay que revisar esa definición antes de autorizar SQL.

## Información real pendiente, identificada expresamente

Se necesitan las definiciones completas y metadatos de **las cinco funciones** enumeradas al comienzo, además de:

1. Los cuerpos y permisos de `is_admin`, `is_active` e `is_manager_of`: deben utilizar identidad confiable y los perfiles reales, respetar `active` y el ámbito de departamento. No se puede deducir esa semántica solamente de sus nombres. La comprobación de fila de las nuevas RPC limita el módulo nuevo, pero no certifica las políticas operativas históricas si un helper existente fuese demasiado amplio.
2. El cuerpo real de `touch_updated_at`, sus atributos y la definición completa de `profiles_timestamp`, para comparar con el patrón de relleno seguro sin afectar `updated_at`.
3. El cuerpo de `create_pending_profile` y el trigger de Auth: comprobar que los nuevos perfiles sean pendientes, no administrativos y que no se copien privilegios desde `user_metadata` ni se concedan automáticamente por correo. Se conservó esa función porque su cuerpo no fue suministrado; no se afirma que la implementación remota ya cumpla esas propiedades.
4. Todas las políticas sobre `profiles`, `departments`, `catalog_items`, `work_records` y `record_audit`, con roles, `USING` y `WITH CHECK`; las referencias por OID a funciones, además de otras RPC/vistas que pudieran escribir o leer por fuera del RLS.
5. Propietarios, permisos de esquema, permisos de ejecución, roles heredados y esquemas expuestos en Data API. `tareo_private` y `tareo360_user_admin` deben permanecer fuera de la exposición API prevista para tablas/RPC públicas.

Los archivos de inventario se actualizaron para recoger `tareo_private`, sus cuerpos/ACL, dependencias de políticas y otros objetos dependientes. `pg_depend` recoge referencias catalogadas; las llamadas construidas dinámicamente o dentro de cuerpos de texto requieren también inspección del código. No se ha eliminado esa necesidad de revisión.

## Pruebas locales

`tests/fixtures/tareo-private-schema.mjs` carga el esquema histórico local en una base PostgreSQL en memoria y mueve las cinco funciones mediante `ALTER FUNCTION ... SET SCHEMA` exclusivamente dentro de la simulación. Así se conservan sus OID y las referencias de políticas/triggers al reproducir la ubicación comunicada. El archivo histórico inicial no se modifica ni se ejecuta sobre Supabase. No debe confundirse con una reconstrucción del código remoto.

La batería completa contiene **46 pruebas aprobadas**:

- 5 pruebas de lógica operativa.
- 16 pruebas de revisión de migración, incluidas conservación de helpers y dependencias, esquema privado, argumentos con otro nombre, ausencia/duplicación de funciones, configuración insegura, referencia a otra familia, cuerpo de fecha distinto y rechazo de perfiles no administrativos aunque un helper sintético sea demasiado amplio.
- 14 pruebas de autorización y aprobación en PostgreSQL: roles independientes, suspensión con la misma identidad, auditoría, revisión obsoleta y último administrador.
- 11 pruebas de interfaz: visibilidad, confirmaciones, RPC, errores, producción sin demo y regresión operativa en desarrollo.

Resultado de los comandos solicitados:

| Comando | Resultado |
| --- | --- |
| `npm.cmd run check` | Código 0 |
| `npm.cmd run test` | Código 0; 46/46 |
| `npm.cmd run build` | Código 0; `dist/index.html` generado |

La compilación conserva la advertencia de tamaño del JavaScript: aproximadamente 1,33 MB, 385,77 kB gzip. El frontend no se modificó como parte de esta corrección.

## Archivos y continuidad

- `supabase/migrations/20261112214849_user_administration.sql`: SQL corregido, todavía pendiente de aprobación/aplicación.
- `supabase/review/20261112214849_preflight.sql` y `20261112214849_postcheck.sql`: consultas de solo lectura actualizadas para el esquema canónico y sus dependencias.
- `tests/fixtures/tareo-private-schema.mjs`, `tests/fixtures/migration-review-db.mjs`, `tests/migration-review.test.mjs` y `tests/user-administration-db.test.mjs`: simulación y pruebas.
- Este informe y notas de actualización en los documentos anteriores, para evitar usar instrucciones de reemplazo ya obsoletas.

La versión previa a esta corrección y su diff están en `backups/revision_tareo_private_20261112/`, excluidos de Git. Son copias de código y no respaldos de la base de datos. El administrador y los registros reales no se consultaron ni modificaron; las claves locales y los archivos preexistentes ajenos a esta tarea se conservaron.

El procedimiento previo de respaldo, ventana de aplicación y validación sigue vigente con dos precisiones: el respaldo del esquema debe incluir **`tareo_private`**, y no se reemplazan sus funciones durante esta migración. La revisión de cuerpos/ACL/RLS pendiente debe cerrarse por la conexión independiente antes de autorizar la ejecución. No ejecutar el esquema inicial ni bootstrap de administrador; ya existe un administrador activo. No se hizo commit, push o despliegue.

Referencias: [dependencias en PostgreSQL](https://www.postgresql.org/docs/current/catalog-pg-depend.html), [identidad y sustitución de funciones](https://www.postgresql.org/docs/current/sql-createfunction.html) y [cambio de esquema de funciones](https://www.postgresql.org/docs/current/sql-alterfunction.html).
