# Administración y aprobación de usuarios

> **Corrección local de compatibilidad:** los helpers existentes pertenecen a `tareo_private` y se conservan sin sustituir sus cuerpos ni permisos. Consultar `COMPATIBILIDAD_TAREO_PRIVATE.md`. La batería actual tiene 46 pruebas y la migración sigue sin ejecutar; las 30 pruebas descritas más abajo corresponden a la entrega inicial del módulo.

Implementación local preparada el 12 de noviembre de 2026. **No se ejecutó la migración en el proyecto remoto, no se activaron cuentas y no se hizo commit, push ni despliegue.**

## Funcionamiento

La autenticación sigue utilizando Google OAuth de Supabase. Después de obtener la sesión, la aplicación valida la identidad con `auth.getUser()` y consulta el perfil propio. Una cuenta inactiva solo ve el estado de solicitud; no se solicitan registros, catálogos ni departamentos operativos. La identidad y el perfil se revalidan al recuperar el foco y cada 30 segundos mientras la pestaña está visible. Los cambios de permisos se aplican en PostgreSQL en cada petición; el sondeo solo actualiza la pantalla y no revoca datos que ya hayan sido descargados.

El administrador activo tiene la sección **Administración de usuarios**, un contador de solicitudes pendientes y filtros de pendientes, activos, desactivados y rechazados. Puede buscar por nombre, correo, DNI, departamento y rol, revisar fechas, asignar Supervisor, Jefe de Área o Asistente Operativo, y aprobar, rechazar, reactivar o desactivar. Desde **Revisar usuario**, un administrador activo también puede promover una cuenta operativa a **Administrador**: la cuenta debe estar activa, aprobada y con ficha laboral activa; se conserva la ficha oficial y el historial, se retira su departamento operativo del perfil y se bloquea la promoción si mantiene asignaciones de equipo vigentes o programadas. La promoción se registra en el historial de aprobaciones. Los administradores ya existentes no se reasignan desde esta ficha. Se conserva la edición administrativa de nombre y DNI de terceros; el correo no se modifica desde este módulo. Las decisiones requieren confirmación y rechazar/desactivar exige motivo. Hay tabla desplazable en escritorio/tablet y tarjetas a partir de 760 px de ancho o menos.

El acceso propio es de solo lectura. El módulo no elimina cuentas ni crea administradores. Los administradores existentes conservan su rol; no pueden reasignarse desde la interfaz. Cada decisión incluye un historial paginado con actor, destinatario, instante, motivo y valores anteriores/nuevos. No se conecta Gmail ni se envían mensajes.

La demo queda limitada a `import.meta.env.DEV`. Las compilaciones de producción no ofrecen selección de perfiles ni ejecutan operaciones demo. La demo de desarrollo sigue siendo ficticia y no usa el backend para decisiones administrativas.

## SQL preparado, sin aplicar

Archivo: `supabase/migrations/20261112214849_user_administration.sql`, generado mediante Supabase CLI 3.1.0 con `migration new` (comando local).

Se basa en `202611120001_initial.sql`. Las consultas de metadatos remotos del proyecto `lzinqccixnlxjyghozyf` no pudieron ejecutarse: el conector respondió `Unknown tool (supabase.execute_sql)`. Antes de autorizar su aplicación, un operador debe comparar columnas, funciones, políticas y grants del proyecto real con la migración. **No volver a ejecutar el esquema inicial sobre la base existente.**

La migración incorpora:

- `profiles.approval_status`: `pending`, `approved`, `rejected`, `disabled`, con una restricción que obliga a que `active` coincida con `approved`.
- `approved_at`, `approved_by` y `revision` para trazabilidad y detección de revisiones obsoletas.
- Migración conservadora de perfiles existentes: activos como aprobados; inactivos como pendientes porque el esquema anterior no distingue rechazo y desactivación. Las fechas históricas de aprobación desconocidas permanecen nulas; deben revisarse manualmente los inactivos existentes.
- `public.admin_list_users()`, de ejecución invocadora y limitada a administradores activos.
- `public.admin_manage_user(...)`, envoltorio invocador que llama a una implementación `SECURITY DEFINER` en el esquema **no expuesto** `tareo360_user_admin`. La función comprueba `auth.uid()`, el perfil activo administrativo y la identidad Google verificada del destinatario antes de aprobar. No consulta correos fijos para conceder permisos.
- Un bloqueo transaccional mediante actualización de una fila dedicada, revisión de permisos después del bloqueo y bloqueo de filas para serializar decisiones. `revision` permite rechazar decisiones basadas en un perfil antiguo, sin escritura parcial.
- Revocación de `INSERT`, `UPDATE` y `DELETE` de `profiles` al navegador, incluso para administradores. Se retira la política anterior de actualización directa. El servidor valida acciones, roles, departamento activo, nombre y formato de DNI.
- Protección por trigger frente a desactivación/eliminación del último administrador, también para cambios SQL accidentales, y prohibición de modificar el acceso propio por RPC.
- `user_approval_audit`, inmutable para clientes y con RLS de lectura solo para administradores activos. Un trigger registra los cambios del perfil dentro de la misma transacción, incluidas operaciones SQL administrativas.
- Políticas restrictivas adicionales en `departments`, `catalog_items`, `work_records` y `record_audit`, que bloquean accesos operativos a cuentas inactivas sin ampliar el ámbito de departamento/propietario de las políticas existentes. Esto cierra también la lectura de auditoría por `changed_by` que antes no comprobaba actividad.

El esquema `tareo360_user_admin` **no debe añadirse** a los esquemas expuestos por la Data API. Las funciones de trigger no tienen permiso de ejecución para clientes. Solo la función administrativa estrecha tiene `EXECUTE` para `authenticated`, y verifica al llamante por sí misma. El módulo muestra un error explicativo si faltan la migración, la RPC o la tabla de auditoría; no vuelve a la edición directa anterior.

## Activación del primer administrador

**Actualización de revisión:** el usuario confirmó que el administrador principal ya existe con `role='admin'` y `active=true`. No ejecutar el bootstrap de esta sección. La migración revisada exige conservar un administrador existente; seguir `REVISION_PREVIA_ACTIVACION.md` y completar el inventario remoto antes de aplicarla.

La cuenta prevista es `ing.cocsa@gmail.com`. Ese correo no aparece en las decisiones de autorización del código React, ni en la migración. No se ha concedido ningún privilegio.

Después de revisar y autorizar la migración:

1. Confirmar Google OAuth y las URLs de retorno del entorno de prueba. Mantener las claves actuales.
2. Iniciar sesión efectivamente con la cuenta prevista; debe aparecer su solicitud pendiente.
3. El propietario del proyecto verifica en Supabase Auth que existe ese usuario, su UUID, correo confirmado, inicio de sesión y una identidad Google con ese mismo correo. La inspección debe ser del registro Auth real, no de `user_metadata` ni de datos enviados por React.
4. Revisar y autorizar por separado la activación inicial. Si ya existe un administrador activo, este flujo se detiene; el módulo no permite crear otros administradores.
5. Solo un operador privilegiado ejecutaría el bloque siguiente en SQL Editor, reemplazando **UUID verificado** y **operador**. Este documento no lo ejecuta y el bloque no selecciona automáticamente a un administrador por correo.

```sql
begin;
do $$
declare
  v_user_id uuid := 'REEMPLAZAR_UUID_VERIFICADO'::uuid;
  v_operator text := 'REEMPLAZAR_OPERADOR';
begin
  if current_user not in ('postgres', 'supabase_admin') then
    raise exception 'Se requiere un operador privilegiado';
  end if;
  if v_operator = 'REEMPLAZAR_OPERADOR' then
    raise exception 'Registrar la identidad del operador';
  end if;
  update tareo360_user_admin.user_administration_lock
    set revision = revision + 1 where singleton;
  if exists(select 1 from public.profiles where role='admin' and active) then
    raise exception 'Ya existe un administrador activo; revisar el acceso existente';
  end if;
  if not exists(
    select 1 from auth.users u
    where u.id=v_user_id and lower(u.email)='ing.cocsa@gmail.com'
      and u.email_confirmed_at is not null and u.last_sign_in_at is not null
      and exists(
        select 1 from auth.identities i
        where i.user_id=u.id and i.provider='google'
          and lower(i.identity_data->>'email')='ing.cocsa@gmail.com'
      )
  ) then
    raise exception 'Falta una identidad Google autenticada y verificada para el UUID confirmado';
  end if;
  perform set_config('tareo360.approval_reason',
    'Activación inicial manual; operador: ' || v_operator, true);
  update public.profiles
    set role='admin', active=true, approval_status='approved',
        approved_at=clock_timestamp(), approved_by=null
    where id=v_user_id;
  if not found then raise exception 'No existe el perfil del UUID verificado';end if;
end $$;
commit;
```

El trigger deja el evento de activación inicial en el historial con actor de operación PostgreSQL y motivo que identifica al operador. `approved_by` permanece nulo en este arranque manual porque todavía no había un administrador autenticado que lo aprobara. Después hay que renovar la pantalla/sesión y verificar el menú real. El UUID de ejemplo impide ejecutar el bloque sin una sustitución expresa.

## Pruebas y verificación

Comandos solicitados: `npm.cmd run check`, `npm.cmd run test` y `npm.cmd run build`. El comando `test:logic` anterior también se conserva. CI queda preparado para ejecutar toda la batería con Node 22 y 24.

Resultado final local: los tres comandos terminaron con código 0. Se aprobaron **30 pruebas** (5 de lógica operativa, 14 de PostgreSQL/RLS y 11 de interfaz). Se generó `dist/index.html`. El JavaScript de producción no contiene el selector de demo ni el identificador `demo-supervisor`; su tamaño es aproximadamente 1,33 MB (385,77 kB gzip). `git diff --check` no encontró errores de espacios. No se añadieron archivos al índice y el commit sigue siendo `b1d1431`.

- PostgreSQL aislado con PGlite: se ejecutan el esquema local y la migración preparada. Se omite únicamente la extensión opcional `pgcrypto` de la prueba porque `gen_random_uuid` está incorporada en ese PostgreSQL. Se simulan las funciones/tablas Auth necesarias y se prueban roles SQL reales `anon`/`authenticated` con UUID independientes, sin acceso a Supabase.
- Se prueban denegación de escalamiento, escritura directa y aprobación no autorizada; identidad Google verificada; asignación de rol/área; auditoría atómica; revisión obsoleta; rechazo; ámbito de departamento/propiedad; suspensión con la misma identidad; último administrador e historial inmutable.
- Interfaz en DOM aislado: se simula el cliente Supabase y se comprueban visibilidad por rol, producción sin demo, pendientes sin consultas operativas, filtros, tarjetas y tabla, confirmaciones, RPC, historial, errores del servidor, retirada del acceso y ausencia de fallback inseguro cuando falta la migración.
- Las pruebas usan datos sintéticos. No son inicios de sesión Google reales ni comprueban el esquema remoto. PGlite usa una conexión; la concurrencia con varias conexiones y las carreras de aprobaciones/desactivaciones requieren prueba posterior en un entorno Supabase autorizado.
- Las estructuras responsive se comprobaron en DOM/CSS; queda pendiente revisión visual real en celular, tablet y computadora.

La compilación conserva la advertencia de tamaño del bundle, y npm conserva dos avisos moderados de ExcelJS/UUID ya documentados, sin avisos altos ni críticos en la auditoría consultada. Las nuevas dependencias PGlite, jsdom y esbuild son de desarrollo y no se incorporan como bibliotecas de pruebas al frontend.

Las aprobaciones contra el Supabase real, las pruebas con cuentas independientes reales y la comprobación de la revocación remota quedan pendientes de autorización del SQL y de la activación manual inicial. No se deben declarar verificadas antes de ejecutar y comprobar esos pasos.

## Archivos de esta implementación

- `src/App.tsx`, `src/types.ts`: autenticación/perfil, menú, contador y tipos.
- `src/UserAdministration.tsx`, `src/user-administration.css`: interfaz responsive, confirmaciones e historial.
- `src/userAdminApi.ts`, `src/userAdminPolicy.ts`: acceso por RPC y validación de formularios; el servidor conserva la autoridad final.
- `supabase/migrations/20261112214849_user_administration.sql`: migración local pendiente de aprobación.
- `tests/user-administration-db.test.mjs`, `tests/user-administration-ui.test.mjs`: permisos de PostgreSQL y flujos de interfaz.
- `package.json`, `package-lock.json`: script `test` y dependencias de pruebas fijadas por versión.
- `.github/workflows/ci.yml`: ejecución de la batería completa en CI cuando se autorice publicar.
- `.gitignore`: exclusión de metadatos temporales de la CLI Supabase.
- `README.md`, `docs/01_INSTALACION.md`, `docs/ADMINISTRACION_USUARIOS.md`: instrucciones actuales y advertencia sobre la guía histórica.

Se conservaron la configuración y las claves de `.env.local`, el catálogo operativo local y el archivo `.cmd` preexistente del usuario. No se modificó el código del Worker ni Apps Script.

Referencias de diseño: [RLS de Supabase](https://supabase.com/docs/guides/database/postgres/row-level-security), [funciones PostgreSQL en Supabase](https://supabase.com/docs/guides/database/functions), [RPC del cliente JavaScript](https://supabase.com/docs/reference/javascript/rpc) y [variables DEV/PROD de Vite](https://vite.dev/guide/env-and-mode).
