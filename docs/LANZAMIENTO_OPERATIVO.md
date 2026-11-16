# Preparación del lanzamiento operativo mínimo

TAREO360 · proyecto `lzinqccixnlxjyghozyf` · 12 de noviembre de 2026.

**Estado: versión local compilada y probada; las doce políticas recibidas confirman que hace falta corregir el aislamiento operativo antes de habilitar uso multiusuario. Sigue pendiente confirmar la reapertura del tareo tras recargar.** No se ejecutaron migraciones ni escrituras remotas desde las herramientas de esta tarea. No se crearon commits, no se hizo push y no se creó ni desplegó un proyecto Cloudflare.

## Operación sin la migración administrativa

La ruta operativa usa únicamente el esquema original: `profiles`, `departments`, `catalog_items` y `work_records`. Consulta el perfil real tras Google OAuth y respeta su `active`, rol y departamento. No requiere `revision`, `approval_status`, `admin_manage_user`, `admin_list_users` ni `user_approval_audit` para registrar, consultar o editar tareos.

Si el perfil no contiene las columnas administrativas, las aprobaciones nuevas no se montan ni llaman RPC: se muestra un aviso de activación pendiente. El formulario operativo y las cuentas activas existentes siguen disponibles. La creación/edición de departamentos reutiliza las políticas administrativas originales y tampoco necesita esas RPC. No se crea ningún administrador por coincidencia de correo.

Cambios mínimos de guardado:

- INSERT para crear y UPDATE por ID para editar. Se retiró UPSERT de los registros operativos: el trigger histórico BEFORE INSERT puede impedir editar registros ajenos incluso a un administrador cuando se usa UPSERT.
- Las horas vacías se envían como NULL; `crew` vacío se envía como `{}`, conforme a la restricción NOT NULL original. Se conservan campos y formularios existentes.
- Se valida fecha real, cuenta, departamento, formato, estado, detalle obligatorio, requisitos de salida/acompañamiento y coherencia de horas. Se conservan las validaciones de cruce y los triggers del servidor.
- Solo se muestra éxito después de recibir el ID de Supabase y hacer una consulta separada del mismo registro que confirme ID, usuario, departamento, fecha y detalle. Un fallo de lectura posterior informa del ID aceptado y pide actualizar antes de repetir el guardado.
- En producción no se guardan ni restauran borradores de tareos desde localStorage. Supabase Auth conserva su mecanismo normal de sesión; ese almacenamiento no se utiliza como base de registros ni autorización. La demostración continúa limitada al desarrollo.
- Se conserva explícitamente el departamento NULL de un registro existente al editarlo. En la base sin departamentos, el administrador puede crear registros propios con departamento NULL según el esquema histórico; permanecen de acceso administrativo. Antes de incorporar personal se deben crear y asignar departamentos reales.

## Evidencia obtenida

| Verificación | Resultado |
| --- | --- |
| URL local de Supabase | Exactamente `https://lzinqccixnlxjyghozyf.supabase.co`. |
| Tipo de clave local | Publishable pública; no se imprimió su valor. |
| GET real `/auth/v1/settings` | HTTP 200, Google habilitado. No demuestra por sí solo login completo ni allowlist de redirecciones. |
| GET reales anónimos a registros, perfiles y catálogos | HTTP 401, código PostgreSQL 42501; no se devolvieron filas. Esto no sustituye las pruebas RLS autenticadas. |
| Administrador existente | Confirmado previamente por conexión independiente; la revalidación y el uso real del formulario se solicitaron al usuario. No se cambió su perfil. |
| Guardado/lectura en el Supabase real como administrador | El usuario comunicó dos UUID de registros desde la aplicación. Falta confirmar explícitamente que se recargó la página y se abrió de nuevo uno de ellos con sus datos conservados; no se atribuye a las herramientas una lectura autenticada remota. Los UUID operativos no se incorporan a este documento publicable. |
| Estado administrativo remoto comunicado | La conexión independiente devuelve `administration_rpc_installed=false` y `administration_columns_installed=false`. Confirma que el módulo nuevo no está instalado y no bloquea por sí solo el registro operativo. |
| Políticas remotas comunicadas después | Recibidas las doce políticas de las cinco tablas. Confirman el acceso de registros por propietario sin límite de departamento y la falta de lectura del equipo para supervisores. La auditoría sí exige actividad y usa propietario/jefe a través del registro; no tiene rama changed_by. |
| `npm.cmd run check` | Correcto, código 0. |
| `npm.cmd run test` | **74 pruebas aprobadas, cero fallos**, código 0. |
| `npm.cmd run build` | Correcto, código 0; `dist/index.html` y `dist/build-info.json` generados. |
| Credenciales en código publicable y dist | Sin patrones de claves secretas Supabase, claves privadas ni JWT service_role en la revisión automática de 61 archivos fuente y los artefactos. No equivale a una garantía absoluta frente a cualquier secreto desconocido. |
| Exclusiones | `.env.local`, node_modules, dist, semilla operativa y backups continúan excluidos de Git. |
| Remoto Git | Consulta de solo lectura: main sigue en `b1d1431eb81b540192c08110e84962213b991e31`. Los cambios validados están locales, sin commit/push. |
| Visibilidad GitHub | No se cambió. Último estado confirmado: privado. El conector devuelve Unknown tool y gh no está instalado; pendiente reconfirmarla antes de publicar. |

Las 74 pruebas incluyen las 64 anteriores y diez nuevas: nueve de compatibilidad/guardado/RLS del esquema original con PostgreSQL en memoria y una de interfaz sin columnas/RPC administrativas ni persistencia de borradores. El adaptador local reproduce las respuestas de PostgREST, incluidas fechas YYYY-MM-DD; no simula que esos datos hayan llegado al Supabase real.

Se validó en Node.js 24.19.0 local. Se mantienen `.nvmrc` 22 y CI para 22/24, sin modificar Node global. CI necesitará la variable pública de repositorio indicada más abajo antes del primer push. Vite conserva un aviso no bloqueante de bundle >500 kB (JS 1.336,85 kB, gzip 387,80 kB); no se añadieron optimizaciones ajenas al lanzamiento.

## Aislamiento: requisito independiente de administración

**No se puede certificar el lanzamiento multiusuario seguro solo deshabilitando las aprobaciones.** Las políticas remotas recibidas confirman que `owner_id=auth.uid()` en `records_read` y `records_update` permite consultar y editar un registro del área anterior después de trasladar al propietario. El supervisor, además, no ve todo su equipo actual. La auditoría real difiere de la primera fixture histórica local: ya exige `is_active()` y no usa `changed_by`; su EXISTS admite al propietario o jefe del registro. Por ello también conserva acceso al histórico del propietario trasladado mientras `records_read` permita verlo. No se atribuye al servidor la antigua rama changed_by.

Se recibió mediante el usuario el resultado de `pg_policies` por la conexión independiente. Las doce definiciones se conservan sin datos operativos en `tests/fixtures/remote-policy-snapshot.json` y se reconstruyen en PostgreSQL en memoria antes de probar el parche. Esto no equivale a ejecutar pruebas autenticadas contra el servidor. `supabase/review/operational_readiness.sql` sigue disponible para revisar el resto de metadatos, permisos y triggers; el conector SQL devolvió Unknown tool y no se reintentó en esta revisión.

La corrección local mínima preparada es `supabase/review/operational_rls_patch.sql`. **No ejecutada.** Agrega únicamente límites RLS operativos por departamento, lectura de equipo y auditoría ligada al registro visible, con guardas de actividad y escritura por rol. No usa columnas/RPC administrativas, no cambia catálogos/departamentos/perfiles ni grants, no sustituye helpers, no hace DML y no toca al administrador. Es de una sola aplicación, con precondiciones y reversión transaccional; requiere respaldo, revisión de los metadatos restantes y autorización separada. Solo se actualizó su comentario descriptivo al recibir la política de auditoría real: sus sentencias SQL ya cubren este caso.

La alternativa fue probada localmente reconstruyendo las doce políticas recibidas: reproduce primero lectura, edición y auditoría tras el traslado y demuestra después que el parche las bloquea. También verifica lectura del equipo actual, conservación del bloqueo UPDATE de compañeros, actividad obligatoria, acceso global administrativo y catálogos compartidos. Sus nombres `operational_*` no colisionan con las políticas de la migración administrativa futura; ambas deben revisarse conjuntamente en el inventario antes de aplicar esa migración. No es necesario ejecutar la migración administrativa completa para corregir estos límites, pero tampoco se puede solucionar RLS únicamente desde React.

## Cloudflare Pages: configuración preparada, sin crear proyecto

El usuario confirmó que todavía no existe proyecto ni URL. Nombre propuesto: `tareo360-operativo`. La URL **tentativa**, sin reservar ni crear, sería `https://tareo360-operativo.pages.dev`; utilizar la URL real que entregue Cloudflare si el nombre no está disponible.

| Campo | Valor previsto |
| --- | --- |
| Repositorio | `edwinvqm38-commits/tareo360-operativo`, mantener PRIVATE. |
| Producción | Rama main, raíz del repositorio. |
| Framework | React/Vite. |
| Comando build | `npm run build`. |
| Salida | `dist`. |
| Node | 22 mediante `.nvmrc` o `NODE_VERSION=22`, coherente con CI. |
| `VITE_SUPABASE_URL` | `https://lzinqccixnlxjyghozyf.supabase.co`. |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Clave pública del proyecto, copiada directamente a la configuración de build, sin incluir `.env.local` en Git. |
| Claves backend | Ninguna: no service_role, sb_secret, contraseña, refresh token ni credencial Drive. |

La compilación falla si falta la configuración pública correcta o se introduce una credencial privilegiada. Para que CI también compile, configurar en GitHub Settings → Secrets and variables → Actions → Variables la variable `VITE_SUPABASE_PUBLISHABLE_KEY` con esa clave pública. La URL está fijada en el job. No se configuraron variables remotas en esta tarea.

Se conservan `_redirects` para SPA, `_headers` y el manifiesto. El nuevo `build-info.json` tiene Cache-Control no-store y expone únicamente huella de fuentes, commit, estado local y proyecto, nunca claves. No se incorporaron funciones Workers ni dependencias administrativas al backend.

Referencias verificadas: [React en Pages](https://developers.cloudflare.com/pages/framework-guides/deploy-a-react-site/), [versión de Node/build image](https://developers.cloudflare.com/pages/configuration/build-image/) e [integración GitHub](https://developers.cloudflare.com/pages/configuration/git-integration/github-integration/).

## Supabase Auth y Google para el dominio real

Google ya está habilitado según la API pública. La allowlist completa y Site URL requieren acceso de administración; no son verificables con la publishable key.

Después de obtener la URL definitiva, preparar en Supabase Authentication → URL Configuration:

1. Site URL: origen HTTPS real de producción, con barra final.
2. Redirect URLs: ese mismo origen y barra final, conforme a `redirectTo: window.location.origin` de la aplicación; conservar solo las URLs locales que se usen para pruebas, por ejemplo `http://localhost:5173/`. Evitar permitir indiscriminadamente cualquier dominio Pages.
3. En las credenciales OAuth Google, confirmar el callback `https://lzinqccixnlxjyghozyf.supabase.co/auth/v1/callback`. El callback de Google es Supabase; la redirección de vuelta de Supabase es la aplicación. No cambiar secretos para esta preparación.

Comprobar el flujo en navegador, retorno al HTTPS correcto y perfil real. No se conectan Gmail o Drive. Referencias: [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls) y [Google OAuth](https://supabase.com/docs/guides/auth/social-sign-in/auth-google).

## Correspondencia con la versión validada

Huella de las fuentes operativas compiladas: `880ebf1bd1d458a48f9280a223a10c20ff05ddbd65d5502cefc597af98d1678b`.

Los hashes de los ocho archivos de dist se conservan localmente en `backups/lanzamiento_operativo_20261112/validated-artifacts.json` (ignorado por Git). `dist/build-info.json` identifica la compilación actual; el commit base es b1d1431 y working_tree_dirty es true porque esta versión aún no tiene commit.

Tras aprobar commit/push/despliegue, verificar que Cloudflare construya el commit aprobado y que el `/build-info.json` HTTPS coincida en huella y commit. Probar Google, guardar un tareo autorizado, recargar y releer/editar el mismo ID; probar cuentas independientes de dos departamentos y una inactiva. No se puede afirmar ahora que una versión publicada corresponde a esta: todavía no se publicó.

## Punto de detención

Quedan pendientes: confirmación de reapertura del tareo tras recargar, respaldo y autorización de la corrección RLS operativa identificada (con preflight y validación posterior de cuentas independientes), confirmación del repositorio privado y configuración final OAuth/Pages. Ya se recibieron y revisaron las doce políticas; no es necesario volver a pedir esa misma tabla. El módulo de aprobación puede esperar; el aislamiento del servidor y la persistencia real deben validarse antes de habilitar uso empresarial. Se espera autorización explícita antes de aplicar SQL, hacer push o desplegar.
