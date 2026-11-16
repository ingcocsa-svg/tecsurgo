# Secuencia de activación administrativa de TAREO360

Estado actualizado el 15/11/2026: **las cinco migraciones incrementales ya se aplicaron** al proyecto `lzinqccixnlxjyghozyf`. El postcheck de solo lectura confirmó 3 perfiles, 7 registros y 10 auditorías históricas, 5 reservas derivadas y tablas nuevas de personal, equipos y actividades vacías. La secuencia siguiente conserva el plan y las verificaciones previas como registro; **no volver a ejecutar las migraciones**. Destino exclusivo del frontend: Worker `tareo360-operativo`; `tecsurgo` y `tareo360-daily-backup` quedan fuera. Las redirecciones OAuth existentes no se modifican. No se requiere Docker ni PostgreSQL local.

## Evidencia actual y riesgo de recuperación

- [Respaldo cifrado y ensayo de recuperación](RESPALDO_RECUPERABLE_SIN_DOCKER_2026-11-14.md): se restauraron roles, PostgreSQL 17, esquema, datos, funciones, triggers, RLS y la migración inicial en un Codespace privado. Auth y PostgREST arrancaron; sus API confirmaron acceso global del administrador y cero registros para un supervisor inactivo. Se eliminó el Codespace y la copia temporal. Conservar la clave privada y la frase de paso por separado.
- El CMS original omite las filas de los historiales internos de Auth y Storage. El [complemento privado en Drive](https://drive.google.com/file/d/1rjgAh2Eu_H2_g-M6Hv3GgarBOoQ-1ljv/view) conserva las 82 versiones de Auth y 81 filas de Storage, sin datos personales; las de Auth se probaron en el ensayo y coincidieron con el origen. El ensayo requirió ajustes del esquema inicial del destino, documentados en el informe de respaldo. Google OAuth, Storage y una recuperación completa de todos los servicios no se probaron. Ningún proyecto Supabase nuevo ni servicio pago fue creado; el consumo registrado de Codespaces permanecía cubierto por la cuota gratuita.
- Preflight remoto de solo lectura repetido: migración inicial `20261112210904` registrada, cinco tablas base con RLS, 12 políticas anteriores, cinco triggers y nueve funciones privadas esperadas; 3 perfiles, 4 departamentos existentes, 0 ítems de catálogo, 7 registros operativos y 10 eventos de auditoría. Hay dos tareos nocturnos y ningún cruce de medianoche registrado.
- Existe **un administrador activo**, con identidad Google, usuario Auth y `department_id NULL`. Las pruebas locales instalaron las cinco migraciones sobre un sistema sin departamentos ni datos maestros y confirmaron que el administrador puede crear el primero. La autenticación real después de migrar sigue pendiente.
- La cuarta migración derivaría cinco reservas de los siete registros; consulta remota de solo lectura encontró **cero solapamientos**. `btree_gist` 1.7 está disponible, aún sin instalar. Repetir el cálculo inmediatamente antes de la etapa 4.
- `migration list --linked` y `db push --dry-run --linked --skip-vault` enumeraron solo las cinco versiones siguientes. `npm.cmd run check`, `npm.cmd run test` (**154/154**) y `npm.cmd run build` pasaron. La compilación advierte un chunk JS de 1,498 MB, que debe medirse en Android.
- `origin` apunta al repositorio privado `edwinvqm38-commits/tareo360-operativo`. Wrangler leyó los despliegues de `tareo360-operativo`; su dry run procesó nueve archivos, sin bindings y sin publicar. El escaneo de 70 archivos candidatos no detectó patrones de secretos; `.env.local`, `private-data`, `dist` y `supabase/.temp` están ignorados. Repetir el escaneo sobre el índice exacto antes del commit.

## Orden técnico

1. Revisar el diff local, los resultados de `npm.cmd run check`, `npm.cmd run test` y `npm.cmd run build`, y el índice exacto que se propondrá para Git. Confirmar que no contenga `.env`, Excel, respaldos ni secretos. Preparar un commit revisable en la rama de integración **solo tras autorización**.
2. Conservar el respaldo cifrado y su complemento de historial en la carpeta privada de Drive; **no duplicarlos**. Acordar la ventana, custodiar la clave privada y su frase de paso y aceptar expresamente los límites que quedan sin ensayo: Google OAuth, Storage y servicios externos.
3. Repetir `supabase/review/integration_preflight.sql` de solo lectura y el cálculo de solapamientos inmediatamente antes de la ventana. Comparar con el inventario y los conteos de esa misma ventana. Si hay deriva, detenerse; nunca reaplicar las tablas iniciales.
4. Aplicar, solo tras autorización, las cinco migraciones **una por una**: `20261112214849_user_administration.sql`, `20261113162103_personnel_directory.sql`, `20261114163903_team_assignments_production.sql`, `20261114163908_tareo_execution_production.sql`, `20261114203528_activity_pairs_import.sql`. El archivo local `20261112210904_initial_tareo360_secure.sql` es un marcador ya registrado y no crea tablas. Usar la copia de trabajo aislada y las comprobaciones por etapa descritas abajo.
5. Tras cada etapa, comprobar historia de migraciones, objetos creados, RLS y conteos sin hacer escrituras de prueba. Si falla una, no continuar. Tras la quinta, ejecutar `supabase/review/integration_postcheck.sql` de solo lectura. Confirmar acceso Google real del administrador existente con `department_id=null`, Administración visible y tablas nuevas vacías. Las pruebas reales de supervisor, jefe y pendiente requieren cuentas piloto autorizadas; no declarar esas rutas validadas solo por pruebas locales.
6. Después del postcheck satisfactorio, preparar el commit y push revisados, y solo después el despliegue del frontend con autorización. Ninguna etapa importa departamentos, actividades, personal ni asignaciones.
7. Verificar en Cloudflare que el Worker de destino es `tareo360-operativo`, comparar sus rutas y bindings con `wrangler.jsonc`, y compilar con las mismas variables **públicas** `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY`. El dry run de Wrangler ya pasó sin publicar. Con autorización, ejecutar `npx.cmd wrangler deploy --config wrangler.jsonc`. Verificar `build-info.json`, acceso del administrador, F5, menú móvil, consola, catálogos vacíos y panel de importación. No desplegar `tecsurgo` ni el Worker de respaldo parcial. Registrar hora, versión y resultado.
8. Después de verificar la estructura y con los datos reales autorizados, el administrador crea/concilia departamentos desde su panel, mapea visualmente los departamentos del Excel, confirma el lote de 141 pares, carga el padrón y registra asignaciones supervisor–jefe por UUID verificados. Esas cargas **no son prerrequisitos de los pasos 4–7**. No hay acceso implícito por departamento para jefes sin asignación.

## Revisión SQL y comprobaciones por etapa

| Etapa | DDL y datos previstos | Verificación de solo lectura antes de seguir |
| --- | --- | --- |
| 1 Administración | Añade estado de aprobación, auditoría y RPC. Clasifica perfiles existentes según `active`, conserva sus demás campos, sustituye `profiles_admin_update` por acceso RPC. | Una versión nueva; administrador aprobado con departamento nulo; perfiles, registros y auditoría operativa conservados. |
| 2 Padrón | Crea tablas y RPC; **no importa personas** ni reescribe perfiles al instalar. | Tres tablas nuevas vacías; administrador activo. |
| 3 Equipos | Crea asignaciones y auditoría vacías; añade RLS restrictiva. Supervisor solo propios; jefe solo supervisores explícitamente asignados y vigentes; admin global. | Cero asignaciones; políticas restrictivas y triggers instalados; sin acceso implícito por departamento. |
| 4 Tareo | Instala `btree_gist`, agrega columnas, crea reservas derivadas y reemplaza la restricción de duración y el trigger de solapamiento. Bloquea `work_records` con `lock_timeout=5s`; si aparecen cruces o deriva, aborta. | Registros y auditoría intactos; reservas esperadas según conteo previo, trigger y exclusión activos. |
| 5 Pares de actividad | Crea catálogo pareado y lotes vacíos; **no carga actividades**. | Cero pares y lotes; RLS y RPC administrativa activas. |

No hay `TRUNCATE`, `DELETE` masivo ni eliminación de tablas en las cinco migraciones. Los `DROP` de las etapas 1 y 4 son reemplazos previstos de **una política, una restricción y un trigger**. La etapa 1 hace un backfill previsto de `approval_status`; la etapa 4 inserta reservas derivadas sin reescribir las siete filas históricas. Cada archivo usa transacción y precondiciones. Las funciones que permiten posteriores escrituras de administración no se invocan al instalar.

## Comandos de la ventana autorizada

El CLI 2.119.0 ya está vinculado al proyecto correcto con perfil aislado. `C:\APLICACIONES\TAREO360_STAGE_PREFLIGHT`, fuera de Git, contiene una copia del marcador inicial ya registrado y **solo la primera** migración incremental; el dry run de esa copia enumeró únicamente la primera. Antes de usarla, comprobar hashes de sus SQL contra el repositorio. Para cada etapa, copiar **solo el siguiente** SQL a esa carpeta, comprobar su hash, ejecutar dry run y exigir exactamente una migración nueva. Detenerse para verificar cada resultado antes de la etapa siguiente.

```powershell
$env:SUPABASE_HOME = 'C:\Users\edwin\.supabase-tecsur'
$perfil = Join-Path $env:SUPABASE_HOME 'tecsur.yaml'
$stage = 'C:\APLICACIONES\TAREO360_STAGE_PREFLIGHT'
supabase.cmd migration list --linked --profile $perfil
supabase.cmd db push --dry-run --linked --skip-vault --profile $perfil
supabase.cmd db push --dry-run --linked --skip-vault --workdir $stage --profile $perfil
# SOLO con autorización de escritura y dry run de una única migración:
supabase.cmd db push --linked --skip-vault --workdir $stage --profile $perfil
supabase.cmd migration list --linked --workdir $stage --profile $perfil
```

No usar `--include-all`, `migration repair`, seeds, roles ni Vault. Ejecutar preflight/postcheck desde el SQL Editor o conector en modo solo lectura, sin instalar `psql` local. Si la historia, el esquema o los conteos difieren, detenerse y diagnosticar; no forzar filas históricas.

El commit propuesto incluye las modificaciones conservadas de `.gitignore`, README, guía rápida, `package.json`/lock, `src/`, `tests/`, `supabase/migrations/`, `supabase/review/`, `docs/`, `scripts/`, `wrangler.jsonc` y el código **inactivo** de `backup-worker/`. Incluye eliminar el archivo de migración inicial local obsoleto y agregar el marcador con la versión inicial que ya consta en Supabase. Antes de confirmar, revisar la lista exacta con `git diff --cached --name-only`, escanear el índice y ejecutar `git diff --cached --check`. El destino del push será exclusivamente `origin feature/tareo360-integracion-nov2026`; no tocar `main`. Estos pasos siguen sin ejecutarse.

Antes del despliegue: recompilar desde el commit aprobado para que `build-info.json` identifique ese commit y `working_tree_dirty` sea `false`, repetir el dry run de Wrangler y confirmar el nombre `tareo360-operativo` en la configuración. El artefacto actual de ensayo indica `working_tree_dirty: true` y **no** es el artefacto definitivo para publicar.

## Pruebas posteriores y criterios de detención

- **Google y administrador:** login con la cuenta existente, Administración disponible con departamento nulo, F5, refresco de sesión, sin retorno fugaz al login ni errores de consola.
- **RLS por PostgREST y UI:** supervisor solo registros propios; jefe sin asignación no ve ajenos; jefe asignado solo supervisores y vigencias explícitas; admin global; pendiente e inactivo sin acceso. Usar cuentas piloto autorizadas, sin crear identidades ficticias en producción.
- **Históricos:** comparar conteos y campos de los registros y auditorías previos, dos jornadas nocturnas, retroactividad y cliente anterior. Probar exclusión concurrente cuando exista un piloto autorizado.
- **Catálogo:** tablas inicialmente vacías; mapeo y vista previa administrativa accesibles sin importar todavía los 141 pares.
- **Android y navegador:** 360, 375, 390 y 412 px; recorrer Inicio, Tareo diario, Salidas, Acompañamiento, Reportes, Catálogos y Administración; cerrar menú con X, fondo y Atrás; nombre, avatar, rol, scroll, áreas seguras, desborde, consola y red.
- Registrar versión, commit, `build-info.json`, Worker, hora y resultado. Ante un fallo SQL, pérdida de acceso o resultado distinto, **no** seguir al próximo paso ni publicar.

La falta de departamentos conciliados, actividades importadas, fichas de personal o asignaciones **no bloquea** la estructura ni el acceso del administrador existente. Sí limita la operación de jefes y supervisores hasta que Administración complete los datos más adelante.
