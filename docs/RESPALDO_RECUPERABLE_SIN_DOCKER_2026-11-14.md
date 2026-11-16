# Respaldo lógico cifrado de TAREO360 sin instalación local — 15/11/2026

## Estado comprobado

- Origen: proyecto `lzinqccixnlxjyghozyf`, organización TECSUR, PostgreSQL 17.11. La consulta de solo lectura contó 3 usuarios de Auth, 3 identidades, 3 perfiles, 7 registros operativos, 0 buckets y 0 objetos de Storage. La única migración remota registrada es `20261112210904`.
- Destino: carpeta privada [TAREO360_BACKUPS](https://drive.google.com/drive/folders/1ciskDJ6lC8cn5qjK2gSyi0-NyNuHUkhw) de `ing.cocsa@gmail.com`. Los permisos del archivo nuevo muestran solo a esa cuenta como propietaria. Se conservaron `SNAPSHOT_PARCIAL_PUBLIC_2026-11-14.json` y el inventario anterior; siguen siendo copias parciales.
- Se generó [TAREO360_POSTGRES_20261115.cms](https://drive.google.com/file/d/1cP8i4tc6KB1H4rOOsJw58_VICSuHg5ol/view) y su [SHA-256](https://drive.google.com/file/d/1frSSot6K4wECxUM0wy6OiNoL6X5OGCbE/view). El archivo CMS cifrado mide 43.548 bytes y su SHA-256 es `3f8d121cd3ff8ce15fe76c2faa7aebd031e4176e4b79d6b73c270f30fd1f4a95`. La descarga desde Drive produjo exactamente ese hash. Se descifró en memoria con la clave privada custodiada fuera del repositorio y se validaron los siete archivos internos y sus hashes. El ensayo independiente de PostgreSQL, Auth y PostgREST se describe abajo.
- `supabase.cmd` 2.119.0 quedó autenticado con el perfil aislado `tecsur`. `projects list` y `orgs list` muestran el proyecto `lzinqccixnlxjyghozyf` en la organización TECSUR. `supabase link --project-ref lzinqccixnlxjyghozyf` terminó correctamente y `supabase/.temp/project-ref` contiene ese mismo ID. La sesión predeterminada de otros proyectos no se utilizó para estas operaciones.
- `migration list --linked` registra `20261112210904` tanto local como remoto y cinco versiones locales pendientes. `db push --dry-run --linked --skip-vault` terminó con código 0 y enumeró solo las cinco migraciones indicadas abajo. Ninguna se aplicó.

## Acceso CLI y custodia de la clave

1. El acceso CLI ya se completó con una cuenta miembro de TECSUR. En CLI 2.119.0, `--profile` es una ruta a un archivo de configuración de plataforma, no un alias libre de cuenta. El perfil YAML local `C:\Users\edwin\.supabase-tecsur\tecsur.yaml` usa los mismos endpoints oficiales con el nombre de credencial `tecsur`; `SUPABASE_HOME` separa los archivos del CLI. Esto conserva la credencial `supabase` de los otros proyectos. Para comprobar de nuevo el acceso:

   ```powershell
   $env:SUPABASE_HOME = 'C:\Users\edwin\.supabase-tecsur'
   $perfil = Join-Path $env:SUPABASE_HOME 'tecsur.yaml'
   supabase.cmd projects list --profile $perfil
   ```

   El comando muestra `lzinqccixnlxjyghozyf`. Si se requiere renovar el acceso, `supabase.cmd login --profile $perfil --name TAREO360-TECSUR --agent no --output-format text` permite el ingreso interactivo del código en una terminal iniciada por un agente. El mensaje de éxito de un `supabase login` sin este perfil no confirma el acceso aislado. No escribir tokens en comandos, mensajes, archivos del repositorio ni registros.
2. Se creó un Codespace temporal con Docker **remoto**. Su Supabase CLI 2.119.0 se autenticó interactivamente en TECSUR y se vinculó solo a `lzinqccixnlxjyghozyf`. `supabase db dump --linked` usó el rol temporal proporcionado por el CLI; no se introdujo, registró ni restableció la contraseña PostgreSQL. No se instaló Docker ni PostgreSQL en Windows. La configuración TLS detallada del rol temporal no se auditó por separado.
3. La clave privada de recuperación protegida con frase de paso está **fuera de Git y de Drive**, en `C:\Users\edwin\.tareo360-setup\tareo360-recovery-private.pem`. Solo el certificado público se transfirió al Codespace. Se debe conservar una segunda copia segura de la clave privada y su frase de paso: sin ambas, el respaldo cifrado es ilegible.

## Exportación y verificaciones realizadas

1. El paquete cifrado contiene `roles.sql`, `schema.sql`, `data.sql`, `managed_schema.sql`, `history_schema.sql`, `history_data.sql` y `manifest.json`. Incluye cinco tablas de aplicación, funciones, triggers, grants, doce políticas RLS de `public`, el trigger `auth_profile_created`, estructuras de `auth` y `storage`, datos de 3 usuarios Auth, 3 identidades, 3 perfiles y 7 registros operativos, y una versión en el historial de migraciones. El manifiesto registra tamaño, SHA-256 y conteos por tabla sin copiar datos personales en texto abierto fuera del archivo cifrado.
2. Las seis exportaciones terminaron con código 0. Se comprobó que el tar contiene los siete archivos esperados, `gzip -t` pasó, OpenSSL CMS AES-256-GCM aceptó el archivo, SHA-256 coincidió entre Codespace, Windows y la descarga de Drive, y la clave privada abrió el CMS en memoria. Los hashes de los seis SQL del manifiesto también coincidieron. El archivo cifrado local está fuera del repositorio: `C:\APLICACIONES\TAREO360_POSTGRES_20261115.cms`.
3. Este es un respaldo **lógico de PostgreSQL**, no una copia integral del proyecto Supabase. No incluye configuración externa de Google OAuth, claves API, secretos de servicios, la clave raíz de cifrado ni bytes de objetos Storage (el inventario actual contó cero objetos). El esquema administrado de `auth`/`storage` puede requerir una restauración selectiva según la [guía oficial](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore).
4. El ensayo independiente posterior restauró roles, esquema, datos y la migración de TAREO360. El archivo CMS **por sí solo** omite las filas de `auth.schema_migrations` y `storage.migrations`; se guardó un complemento de recuperación separado, descrito abajo. La configuración externa de OAuth y los secretos del servicio tampoco están en un respaldo lógico.
5. Se borraron los SQL y el tar sin cifrar del Codespace usado para generar este respaldo. El ensayo de restauración utilizó otro Codespace temporal, que también se eliminó. El Codespace ajeno de `ford_josi` quedó intacto. Las copias parciales anteriores se conservan con su descripción correcta. No aplicar migraciones productivas sin autorización final.

## Ensayo independiente de restauración — 15/11/2026

- Se verificó antes la cuota de GitHub Free de `edwinvqm38-commits`: 120 horas núcleo y 15 GB-mes incluidos; el consumo registrado era 1,12475 horas de máquina de 2 núcleos y 2,468 GB-mes, con importe neto cero. Se creó un Codespace **privado** de 2 núcleos, 8 GB y 32 GB, con inactividad de 10 minutos y retención de una hora. No se creó ningún proyecto Supabase ni servicio de pago. La facturación puede registrar el cómputo con demora; la consulta final todavía mostraba importe neto cero.
- Se descargó de Drive el CMS original y se comprobó su SHA-256. La clave privada y la frase de paso permanecieron en Windows; OpenSSL descifró en memoria, validó los siete archivos y envió el tar por SSH al directorio privado del Codespace. No se guardó SQL abierto en Windows. Se usó la configuración oficial `self-hosted/v0.8.4` con imagen Supabase PostgreSQL **17.6**; el origen es 17.11, de la misma versión principal.
- La primera ejecución transaccional detectó diferencias de arranque del destino: faltaba el rol administrado `supabase_realtime_admin` y el esquema Auth inicial vacío era anterior al dump. En **esa base desechable** se creó el rol y se reemplazó el esquema Auth vacío. El trigger `auth_profile_created` del dump se aplicó después de crear su función de TAREO360. El CMS original no se editó. Con ese orden, la restauración de roles, esquemas, funciones, triggers, políticas, datos e historial `supabase_migrations` terminó sin errores.
- El destino contó **3 usuarios Auth, 3 identidades, 3 perfiles, 4 departamentos, 7 registros, 10 auditorías, 0 ítems de catálogo, 0 objetos de Storage y la migración `20261112210904`**. No aparecieron perfiles, identidades, registros ni auditorías huérfanos; las restricciones eran válidas. Las cinco tablas públicas tenían RLS y 12 políticas; `auth_profile_created` y `tareo_private.create_pending_profile()` existían. El administrador activo veía los 7 registros. Los dos supervisores históricos estaban inactivos y uno de ellos veía 0 registros por RLS. No había un jefe ni un supervisor activo para probar esos permisos con cuentas reales.
- Auth inicialmente no arrancó porque `auth.schema_migrations` estaba vacío en el CMS. Una consulta **de solo lectura** al origen obtuvo sus 82 versiones; se insertaron solo en la base de ensayo y la huella MD5 ordenada coincidió exactamente con la del origen (`a39a6625824a961c445673001a211a1d`). Auth y PostgREST quedaron sanos. La API de Auth respondió a una consulta administrativa de usuarios; PostgREST devolvió 7 registros al administrador y 0 al supervisor inactivo, con JWT nuevos exclusivos del ensayo. No se mostraron usuarios ni tokens.
- Se guardó [TAREO360_RECOVERY_METADATA_20261115.json](https://drive.google.com/file/d/1rjgAh2Eu_H2_g-M6Hv3GgarBOoQ-1ljv/view) como **complemento**, sin alterar el CMS: contiene solo las 82 versiones internas de Auth y las 81 filas de historial de migraciones de Storage que el dump había omitido. Mide 16.679 bytes; SHA-256 `0362c0c554d0d5ad553573859eca749ff6e818c3fe08df09269a2297db3c7fa0` tanto local como después de descargarlo de Drive. Se comprobó que no contiene correos, contraseñas, tokens ni datos personales. Drive lo colocó en `TAREO360_BACKUPS` con `ing.cocsa@gmail.com` como única propietaria. Es JSON sin cifrar porque contiene solo metadatos de migración, dentro de la carpeta privada. No se repitió toda la restauración desde este complemento; su historial Auth sí se probó en el ensayo con valores idénticos leídos del origen.
- **Límites:** no se inició Storage (no había objetos ni buckets), Realtime, Edge Functions ni Google OAuth. La configuración del proveedor Google, claves JWT/API y otros secretos externos se deberán reconstruir por separado en un destino nuevo; las sesiones emitidas por producción no servirán allí. El ensayo verifica recuperación de la base y funcionamiento de Auth/PostgREST con el complemento, pero no equivale a restaurar íntegramente un proyecto administrado de Supabase. Se detuvieron los contenedores, se eliminaron sus volúmenes y archivos de SQL, se borró la copia temporal cifrada en Windows y se eliminó el Codespace de ensayo. El CMS original de Drive y la clave privada permanecen intactos.

## Simulación del CLI completada

Tras corregir el acceso, ejecutar solo lectura:

```powershell
$env:SUPABASE_HOME = 'C:\Users\edwin\.supabase-tecsur'
$perfil = Join-Path $env:SUPABASE_HOME 'tecsur.yaml'
supabase.cmd migration list --linked --profile $perfil
supabase.cmd db push --dry-run --linked --skip-vault --profile $perfil
```

El resultado verificado por el CLI es la versión inicial registrada y estas cinco migraciones pendientes, en este orden:

1. `20261112214849_user_administration.sql`
2. `20261113162103_personnel_directory.sql`
3. `20261114163903_team_assignments_production.sql`
4. `20261114163908_tareo_execution_production.sql`
5. `20261114203528_activity_pairs_import.sql`

`--dry-run` no aplica migraciones. La restauración independiente de PostgreSQL, Auth y PostgREST pasó con el complemento de historial administrado y los ajustes documentados; Google OAuth, Storage y el despliegue productivo siguen sin prueba de recuperación integral. No ejecutar cambios productivos sin autorización final expresa.

Referencias: [Supabase Database Backups](https://supabase.com/docs/guides/platform/backups), [Backup and Restore using the CLI](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore), [PostgreSQL pg_dump](https://www.postgresql.org/docs/current/app-pgdump.html).
