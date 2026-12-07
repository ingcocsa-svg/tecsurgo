# Padrón maestro y vinculación Google — preparación local

**Estado:** código y migración preparados localmente. No se aplicó SQL remoto, no se importó personal real y no se cambió producción. La activación requiere aprobación separada.

## Funciones que ya existían

Supabase Auth crea un perfil pendiente después del primer ingreso Google. La migración `20261112214849_user_administration.sql` prepara la RPC de administración, estados de aprobación, auditoría, protección del administrador y límites RLS. `operational_rls_patch.sql` es una corrección independiente para las políticas operativas antiguas. Su estado remoto debe confirmarse en el preflight; este trabajo no la ejecuta ni la sustituye. Los tres roles existentes son `admin`, `jefe` y `supervisor`.

## Estructura nueva

`public.personnel_directory` contiene UUID interno, código de personal único, nombres, apellidos paterno y materno, cargo, rol autorizado (`jefe` o `supervisor`), departamento, correo autorizado opcional, estado laboral (`active`/`inactive`), estado de vinculación (`unlinked`/`pending`/`linked`), UUID de Auth vinculado, revisión y fechas. Los administradores existentes no se crean ni se modifican desde el padrón.

`public.personnel_link_requests` conserva solicitudes pendientes o resueltas, cuenta Auth, correo Google verificado, código declarado, ficha candidata cuando hay coincidencia exacta por correo, método de coincidencia, decisión, revisor y motivo. `public.personnel_link_audit` registra importaciones, solicitudes, decisiones, correcciones y conciliaciones. Las tablas tienen RLS; solo un administrador activo puede leerlas. Los clientes no tienen escritura directa.

La importación por `admin_import_personnel` acepta un archivo de **1 a 500 filas** en una única transacción. Actualiza fichas por código y rechaza cambios masivos a fichas vinculadas o con solicitud. No crea cuentas Auth, no vincula ni activa perfiles. Correcciones individuales se hacen por `admin_correct_personnel`; si la ficha está vinculada, la RPC actualiza o desactiva el perfil operativo en la misma transacción. `admin_attach_existing_personnel` concilia cuentas operativas activas o recupera una cuenta rechazada al vincularla con una ficha oficial activa y sin vincular. Para una cuenta rechazada, la vinculación y aprobación ocurren en una sola transacción, conservan su UUID y no mueven registros históricos. Siempre exige identidad Google verificada y evidencia administrativa independiente.

## Plantilla de Excel o CSV

La primera hoja `.xlsx` o el `.csv` UTF-8 debe tener encabezados:

| Columna | Obligatorio | Regla |
| --- | --- | --- |
| Código de personal | Sí | Único, 2–32 caracteres `A-Z`, `0-9`, `_` o `-`; conservar ceros iniciales como texto. |
| Nombres oficiales | Sí | 1–120 caracteres. |
| Apellido paterno | Sí | 1–80 caracteres. |
| Apellido materno | No | Máximo 80 caracteres. |
| Cargo | Sí | 1–150 caracteres. |
| Rol autorizado | Sí | `Jefe`, `Jefe de Área` o `Supervisor`. No se importa `Administrador` ni `Trabajador`. |
| Departamento | Sí | Nombre exacto o UUID de un departamento existente; activo si la ficha está activa. |
| Correo autorizado | No | Único, normalizado a minúsculas. Sin correo no hay coincidencia automática. |
| Estado laboral | Sí | `Activo` o `Inactivo`. |

La vista previa comprueba columnas, duplicados, formatos y departamentos; la RPC repite las validaciones y las restricciones de PostgreSQL garantizan unicidad. El archivo no debe superar 2 MB. No se aceptan fórmulas en Excel. El archivo real aún no se ha recibido: **faltan sus encabezados exactos, formato de códigos, reglas de apellidos, nombres de departamentos, estados laborales y tratamiento de personas sin correo**. Revisar una muestra autorizada antes de importar; no adivinar ni alterar el padrón real para que encaje en la plantilla.

## Registro y control de identidad

1. La persona entra con Google. Supabase crea un perfil **pendiente** sin acceso operativo.
2. El servidor exige `auth.users.email_confirmed_at` y una identidad Google cuyo correo y marca de verificación coincidan con `auth.users.email`. No usa `user_metadata` para autorizar.
3. Si el correo coincide exactamente con una ficha activa y no vinculada, solo se muestra el nombre oficial a esa cuenta autenticada. La persona confirma y solicita la vinculación.
4. Si no coincide, puede declarar un código. El código no devuelve nombres, no reserva fichas y no concede permisos. El administrador ve la solicitud y compara el padrón con la cuenta Google.
5. Para una vinculación sin correo coincidente, la RPC exige declaración de verificación externa y un motivo de al menos 10 caracteres. El administrador debe comprobar identidad con RR. HH. o un procedimiento presencial independiente. Nombre y código por sí solos nunca son prueba.
6. La decisión administrativa vincula la ficha y aprueba el perfil en una sola transacción. Un trigger bloquea la aprobación por la RPC antigua si no existe ficha vinculada con rol, departamento, nombre oficial y estado laboral válidos.

Los perfiles operativos activos anteriores a esta migración siguen funcionando para preservar la operación. Su rol, área y nombre no pueden cambiar hasta conciliarlos con el padrón. La desactivación sigue disponible. La reactivación exige una ficha vinculada y activa. Una solicitud rechazada solo puede reabrirla un administrador con motivo registrado; después la persona puede presentar otra solicitud.

## Respaldo y activación — pendiente de autorización

1. Confirmar el estado real de `20261112214849_user_administration.sql` y `operational_rls_patch.sql`, las políticas y funciones actuales, columnas de `auth.identities`, administradores activos y departamentos. **No reaplicar** una migración ya instalada. Comparar el esquema real con el preflight del nuevo archivo.
2. Crear un respaldo restaurable de PostgreSQL mediante el mecanismo aprobado del proyecto (por ejemplo, backup administrado/PITR o `pg_dump` en formato personalizado), protegido por contener datos personales. Guardar inventario de conteos y esquemas de `auth.users`, `auth.identities`, `profiles`, `departments`, `work_records` y auditorías. Probar la restauración en un entorno aislado antes de activar.
3. Probar la migración `20261113162103_personnel_directory.sql` en una copia aislada con estructura equivalente y datos anonimizados. Revisar grants, propietarios, RLS, triggers, funciones, dependencias y ausencia de cambios en administradores y tareos. Si el preflight falla, detener y preparar una migración incremental ajustada; no borrar objetos para forzarla.
4. Con aprobación explícita, aplicar primero la migración de administración **solo si aún no está instalada** y después la del padrón, en una ventana controlada. La transacción nueva revierte íntegramente si falla. El parche RLS operativo conserva su revisión y autorización separadas.
5. Validar con cuentas Google independientes: administrador activo; supervisor y jefe de áreas distintas; cuenta pendiente, rechazada e inactiva; coincidencia exacta y manual; correo Google no verificado; código ajeno; ficha vinculada; traslado y baja laboral. Comprobar RLS y ausencia de lecturas de área anterior. Revisar los logs de Auth y PostgREST.
6. Importar primero un lote piloto revisado, comparar conteos, códigos y correos con el Excel fuente, y conciliar manualmente las cuentas operativas existentes. Conservar el archivo fuente y un registro de quién aprobó la importación. Si aparece una discrepancia, detener nuevas vinculaciones y restaurar desde el respaldo o preparar una corrección transaccional; no borrar fichas ni registros históricos de forma improvisada.

Las pruebas de este repositorio usan PostgreSQL en memoria y datos sintéticos. No sustituyen el preflight y la prueba autenticada en Supabase real.


## Transferencia administrativa entre cuentas

La RPC `admin_transfer_personnel_account` permite transferir una ficha vinculada a una cuenta Google activa hacia otra cuenta Google verificada que mantiene una solicitud enviada. La operación exige verificación independiente de identidad, DNI coincidente, código laboral válido, departamento y sección iguales a la ficha, revisiones esperadas y motivo auditado. En una sola transacción libera el DNI de la cuenta anterior, la deshabilita, vincula la ficha a la cuenta nueva, actualiza el correo autorizado, aprueba el perfil y registra auditorías de usuario, registro y padrón. No crea ni elimina cuentas Auth.

La transferencia actualiza el nombre del padrón con los nombres completos de la solicitud verificada y registra el nombre anterior y el nuevo en auditoría. La transferencia automática **se bloquea** si la cuenta anterior tiene tareos, asignaciones de equipo, reservas o excepciones de cierre. Esos casos requieren una transferencia histórica especializada para no dejar registros operativos asociados a una cuenta deshabilitada. Los códigos de personal pueden corregirse después desde la edición individual de la ficha.
