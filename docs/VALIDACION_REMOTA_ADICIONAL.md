# Validación adicional comunicada por la conexión independiente

> Revisión posterior: `AJUSTE_FINAL_RLS_COMPATIBILIDAD.md` documenta los nuevos límites por departamento, catálogos compartidos, gestión de departamentos, 64 pruebas y SHA vigente. Este archivo conserva los resultados históricos anteriores.

Proyecto `lzinqccixnlxjyghozyf`, 12 de noviembre de 2026 (Lima).

**Conclusión provisional:** los resultados comunicados son coherentes con la migración corregida y no requieren sustituir las cinco funciones. La revisión completa para autorizar la aplicación sigue abierta: falta el inventario literal de esquema, ACL, triggers, políticas y dependencias. Esta actualización no ejecutó SQL ni consultó Supabase remoto.

## Resultados confirmados por el usuario

| Función | Atributos y comportamiento comunicados | Relación con la migración |
| --- | --- | --- |
| `tareo_private.is_admin()` | Propietario `postgres`, search_path vacío, SECURITY DEFINER; valida activo y rol admin | Coherente con el control existente. La RPC de escritura además comprueba la fila real tras bloquearla. |
| `tareo_private.is_active()` | Mismo propietario/path, SECURITY DEFINER; valida activo | Coherente con las restricciones operativas. La nueva restricción mantiene `active` equivalente a estado aprobado. |
| `tareo_private.is_manager_of(uuid)` | Mismo propietario/path, SECURITY DEFINER; valida activo, rol jefe y departamento | Coherente con el ámbito de área descrito. Se conserva la función y el nombre de su argumento real. |
| `tareo_private.touch_updated_at()` | Mismo propietario/path, SECURITY INVOKER; asigna `NEW.updated_at=now()` y devuelve `NEW` | INVOKER es adecuado para modificar la fila del trigger. El resumen coincide con las instrucciones esperadas; falta confirmar la comparación literal de `prosrc`. |
| `tareo_private.create_pending_profile()` | Mismo propietario/path, SECURITY DEFINER; crea Supervisor inactivo | Coherente con la solicitud pendiente y el valor por defecto `approval_status='pending'`. No se modifica esa función. |

También se comunicó que las cinco tablas tienen RLS habilitada y utilizan funciones de `tareo_private`. Esto confirma ubicación y habilitación, pero no equivale a revisar todos los roles destinatarios, expresiones `USING/WITH CHECK` ni la relación exacta con `auth.uid()`.

## Ajuste local realizado

Se añadió a la precondición del timestamp la exigencia explícita de `SECURITY INVOKER`, retorno `trigger` y ausencia de retorno conjunto. No se exige SECURITY DEFINER a ese helper. Esta comprobación concuerda con el atributo confirmado y detectaría un cambio posterior de privilegios.

Se conservan las cinco funciones, sus OID, propietarios, cuerpos y ACL. No se crean duplicados en `public`, no se modifica el administrador existente ni se cambia el contenido de tablas operativas. Los controles de revisión, último administrador y auditoría siguen vigentes.

SQL actual: `supabase/migrations/20261112214849_user_administration.sql`.

SHA-256: `33d0867d9d7c78f23fb50f3da88ec0c794196bbd01fdb0816e640520c5f273fc`.

## Comparación estricta del cuerpo

El criterio sigue siendo:

```sql
lower(regexp_replace(prosrc,'\s','','g'))
  = 'beginnew.updated_at=now();returnnew;end;'
```

Acepta mayúsculas/minúsculas y diferencias de espacios, tabulaciones o saltos de línea. No elimina comentarios ni normaliza operadores o nombres cualificados. Un cuerpo equivalente que use `:=`, `pg_catalog.now()` o un envoltorio/puntuación distintos puede ser rechazado. No se amplió el criterio basándose únicamente en un resumen semántico.

El archivo de solo lectura `supabase/review/20261112214849_preflight.sql` incorpora `timestamp_guard_diagnostic`, con:

- `normalized_body` y `body_matches_guard`, obtenidos del cuerpo realmente almacenado.
- `security_invoker`, `returns_trigger` y `empty_search_path`.
- `profiles_timestamp_binding_matches`, que comprueba función, tipo de trigger, habilitación y demás atributos esperados.

La función puede ser semánticamente correcta y aun así no superar el patrón literal. Si `body_matches_guard` resulta falso, se debe revisar el cuerpo exacto y acordar una adaptación concreta; no retirar la comprobación ni reemplazar automáticamente la función remota. No se ha recibido todavía el resultado de ese diagnóstico en el servidor.

## Bloqueos pendientes antes de aplicar

Son puertas de revisión pendientes, no incompatibilidades ya demostradas:

1. **Resultado literal del timestamp y definición de triggers.** Confirmar el diagnóstico anterior y los triggers completos: `profiles_timestamp` por fila, BEFORE UPDATE y habilitado; trigger de altas por fila, AFTER INSERT sobre `auth.users`, habilitado y enlazado al helper confirmado. Revisar si hay otros triggers en `profiles`, porque la migración se detiene ante uno no revisado.
2. **Inventario completo de tablas/constraints/índices y objetos nuevos.** Comprobar tipos, nulabilidad, propietario/FORCE RLS, datos compatibles y ausencia de columnas, funciones, políticas, índices y esquema homónimos de esta migración. La aplicación sobre objetos ya creados se rechaza para no sobrescribirlos.
3. **ACL y roles efectivos.** Confirmar `USAGE` de `authenticated` en `tareo_private`, EXECUTE en los helpers requeridos, ausencia de CREATE cliente en esquemas privados, ausencia de bypass/propiedad heredada de perfiles y las demás membresías. La semántica y el propietario de una función no demuestran por sí solos estos permisos.
4. **Políticas y dependencias completas.** Revisar `TO`, `USING`, `WITH CHECK` y combinación permisiva/restrictiva, con ámbito efectivo de usuario y departamento. El administrador debe poder listar solicitudes de todos los estados; un pendiente debe poder leer su propio perfil sin leer información operativa. Verificar `auth.uid()` en la selección de identidad de los helpers y políticas. Inventariar también otras RPC/vistas privilegiadas que pudieran eludir el RLS. Se conserva intencionalmente la retirada de `profiles_admin_update` para pasar la escritura por RPC.
5. **Exposición API y operación.** Mantener privados los esquemas de implementación, reconciliar el historial de migraciones y disponer de un respaldo restaurable probado y una ventana sin escrituras. Se requiere autorización separada para ejecutar el SQL; no ejecutar bootstrap del administrador, pues ya existe.

Las políticas restrictivas nuevas hacen AND con las anteriores y no amplían el alcance existente. Tampoco corrigen por sí solas una política previa que dé a un usuario activo acceso indebido a otro departamento. Por eso sigue siendo necesario examinar el inventario completo, aunque los helpers comunicados coincidan con el contrato previsto.

## Pruebas locales de esta actualización

`npm.cmd run test`: **48 pruebas aprobadas, código 0**. Se añadieron dos casos:

- Timestamp INVOKER con mayúsculas y varias líneas: supera el patrón y se conserva exactamente.
- Timestamp cambiado a SECURITY DEFINER: la migración se detiene sin modificar la función ni crear objetos parcialmente.

El inventario de solo lectura también fue probado con los nuevos campos de diagnóstico. `git diff --check` correcto. El commit sigue en `b1d1431`, sin archivos añadidos al índice. No se ejecutó la migración remota ni se hicieron commits, push o despliegues. No se ha emitido una declaración de compatibilidad definitiva.
