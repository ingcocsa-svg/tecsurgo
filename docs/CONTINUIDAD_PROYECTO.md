# Continuidad del proyecto TAREO360

Estado preparado el 12 de noviembre de 2026 (Lima) para continuar el trabajo desde otra computadora.

## Resumen ejecutivo

TAREO360 es una aplicación React 19 + TypeScript 5.8 construida con Vite 6. El frontend utiliza `@supabase/supabase-js` para autenticación Google y persistencia PostgreSQL en Supabase. La salida estática se genera en `dist` y está preparada para Cloudflare Pages. El repositorio remoto configurado es el repositorio privado `edwinvqm38-commits/tareo360-operativo`, rama `main`.

El commit remoto y local de referencia sigue siendo `b1d1431eb81b540192c08110e84962213b991e31` (`chore: inicializar Tareo360 React Supabase Cloudflare`). Todos los avances descritos en este documento están todavía en el árbol de trabajo local: no se ha creado un nuevo commit, no se ha hecho push y no se ha desplegado esta versión.

## Arquitectura

| Componente | Estado actual |
| --- | --- |
| Interfaz | React 19, TypeScript, Vite, CSS responsive para celular, tablet y computadora. |
| Datos y autenticación | Supabase Auth con Google, cliente web con clave publishable y PostgreSQL protegido mediante RLS. |
| Proyecto Supabase | `lzinqccixnlxjyghozyf`. La aplicación rechaza en compilación una URL de proyecto distinta. |
| Backend operativo | Tablas `departments`, `profiles`, `catalog_items`, `work_records` y `record_audit`; helpers existentes en `tareo_private`. |
| Hospedaje previsto | Cloudflare Pages, build `npm run build`, salida `dist`, Node 22 mediante `.nvmrc`. |
| Integración continua | GitHub Actions ejecuta TypeScript, toda la suite y build en Node 22 y 24. Requiere configurar la variable pública de Actions indicada más adelante. |
| Respaldo Drive | Código histórico separado en `backup-worker` y `drive-backup`; no está activado ni validado como parte del lanzamiento actual. |

## Autenticación y administrador

La aplicación mantiene Supabase Auth con Google. Después del OAuth obtiene la identidad mediante `auth.getUser()` y consulta el perfil real en `public.profiles`; no concede permisos por correo, `localStorage` ni `user_metadata`.

La API pública real de `lzinqccixnlxjyghozyf` respondió HTTP 200 en `/auth/v1/settings` y comunicó que Google está habilitado. Las consultas anónimas reales a `work_records`, `profiles` y `catalog_items` devolvieron HTTP 401 / PostgreSQL `42501`, sin filas. Estas comprobaciones no sustituyen una prueba autenticada de RLS.

La cuenta administradora principal confirmada mediante conexión independiente es `ing.cocsa@gmail.com`, con `role='admin'` y `active=true`. No se modificó esa cuenta ni se añadió una regla que otorgue privilegios por coincidencia de correo.

## Funcionalidades operativas implementadas

- Inicio y cierre de sesión con Google.
- Consulta del perfil activo real y menú según rol.
- Formularios de tareo diario, salida de cuadrillas y acompañamiento.
- Validación de fecha, propietario, departamento, detalle, campos obligatorios y horarios.
- Detección local y validación PostgreSQL de cruces de intervalos de tareo.
- Creación mediante `INSERT` y edición mediante `UPDATE` de registros en Supabase.
- Confirmación posterior al guardado: la aplicación recibe el UUID y relee la misma fila antes de mostrar éxito.
- Consulta responsive de registros, filtros, búsqueda, revisión de estado autorizada y exportación Excel.
- Catálogos compartidos para lectura de todos los usuarios activos; escritura reservada a políticas administrativas.
- Modo demostración limitado a desarrollo. La compilación de producción no ofrece perfiles simulados.
- Los tareos reales no se almacenan en `localStorage`; Supabase es la fuente de persistencia. Supabase Auth conserva su mecanismo normal de sesión.
- Protección de la compilación frente a variables `VITE_` que parezcan claves secretas, `service_role`, claves privadas o credenciales backend.

## Registro y persistencia de tareos

La ruta operativa es compatible con el esquema original y no depende de la migración administrativa. El usuario registró desde la aplicación local dos filas y recibió dos UUID de Supabase, lo que evidencia que el servidor aceptó escrituras autenticadas. Los UUID no se reproducen en este documento para evitar publicar identificadores operativos innecesarios.

Todavía falta una confirmación explícita de que, después de recargar la página, se abrió nuevamente uno de esos registros y se conservaron fecha, detalle y demás campos. No debe declararse cerrada la prueba remota de lectura posterior hasta completar esa comprobación.

Localmente se probó contra PostgreSQL en memoria que el esquema original permite al administrador crear y releer un tareo sin instalar las RPC administrativas, que la edición utiliza `UPDATE`, que un fallo RLS no se presenta como éxito y que una lectura posterior inconsistente se reporta al usuario.

## Administración de usuarios y departamentos

El módulo React de administración está implementado localmente: lista solicitudes y cuentas por estado, busca y filtra, asigna Supervisor o Jefe de Área, asigna departamento, aprueba, rechaza, reactiva o desactiva con confirmación, y muestra historial. Incluye interfaz responsive y gestión de departamentos para crear, renombrar, activar y desactivar sin borrado.

El servidor remoto todavía no tiene este módulo. La conexión independiente informó:

- `administration_rpc_installed = false`.
- `administration_columns_installed = false`.

La aplicación detecta ese estado y deshabilita temporalmente las operaciones nuevas de aprobación, sin bloquear los formularios operativos para cuentas que ya están activas. No vuelve a una actualización directa insegura de perfiles.

## SQL preparado, todavía no aplicado

### Migración administrativa

`supabase/migrations/20261112214849_user_administration.sql` está preparada y validada localmente, pero **no está aplicada en Supabase**. Conserva las cinco funciones canónicas de `tareo_private`, sus propietarios, cuerpos, ACL, OID y dependencias; añade estados de aprobación, RPC verificadas, auditoría, protección del último administrador y límites RLS adicionales.

No ejecutar la migración inicial histórica ni esta migración sin completar el preflight, respaldo restaurable, autorización expresa y validación posterior. Si una versión anterior de la migración hubiese sido aplicada en otro entorno, no debe reaplicarse: se necesita una migración incremental.

### Parche RLS operativo

`supabase/review/operational_rls_patch.sql` está preparado como corrección mínima independiente, pero **no está aplicado en Supabase**. No requiere las columnas ni RPC administrativas, no modifica datos, no sustituye funciones `tareo_private` y no cambia catálogos, perfiles o credenciales.

Las doce políticas reales comunicadas por la conexión independiente confirman el problema que aborda:

- `records_read` y `records_update` permiten al propietario consultar y editar por `owner_id=auth.uid()` incluso después de cambiar de departamento.
- Un supervisor no obtiene actualmente lectura de los registros de sus compañeros del departamento actual.
- `audit_read` exige cuenta activa y usa la visibilidad del registro; por la rama de propietario conserva acceso al histórico anterior mientras siga visible el registro.
- La lectura de catálogos es global para usuarios activos, como se decidió, y no debe recibir filtros por departamento.

Las políticas reales se reconstruyeron en PostgreSQL local antes de probar el parche. El ensayo reproduce primero la fuga por traslado y después comprueba que el parche la cierra, mantiene el acceso global del administrador, habilita lectura del equipo actual y no concede al supervisor edición de registros ajenos.

## Evidencia real contra Supabase y evidencia local

| Evidencia | Tipo | Alcance y límite |
| --- | --- | --- |
| Respuesta de `/auth/v1/settings` y Google habilitado | Real, API pública del proyecto | Confirma servicio y proveedor; no confirma toda la allowlist OAuth. |
| HTTP 401 / `42501` anónimo en tablas operativas | Real, API pública del proyecto | Confirma denegación anónima; no prueba aislamiento entre usuarios autenticados. |
| Administrador activo y funciones `tareo_private` | Real, conexión independiente comunicada por el usuario | Confirma estado y metadatos informados; Codex no realizó esa consulta directamente. |
| Doce políticas RLS actuales | Real, conexión independiente comunicada por el usuario | Permite revisar expresiones reales; no equivale a ejecutar sesiones de dos usuarios reales. |
| Dos UUID recibidos al guardar desde la aplicación | Real, prueba manual del usuario | Confirma escrituras aceptadas; falta confirmar reapertura tras recarga. |
| 74 pruebas automáticas | Local, datos sintéticos | PGlite/PostgreSQL en memoria, roles y UUID independientes, DOM simulado; sin escrituras a Supabase. |
| Migración administrativa y parche RLS | Local, SQL revisado y probado | Ninguno fue ejecutado remotamente. |
| Build de producción | Local | Genera `dist`; no prueba cabeceras, OAuth ni ejecución en Cloudflare. |

## Pruebas locales actuales

La última suite completa terminó con **74 pruebas aprobadas y cero fallos**. Incluye lógica horaria, interfaz de producción sin demo, operación sin migración administrativa, persistencia confirmada por relectura simulada, RLS, dos departamentos, cuentas pendientes/desactivadas, protección administrativa, auditoría y compatibilidad con las políticas remotas comunicadas.

Comandos de validación:

```powershell
npm.cmd run check
npm.cmd run test
npm.cmd run build
```

La compilación genera `dist/index.html` y `dist/build-info.json`. Existe una advertencia no bloqueante por el tamaño del bundle JavaScript, aproximadamente 1,34 MB antes de gzip. `dist` es un artefacto reproducible y está excluido de Git.

## RLS pendiente y pruebas remotas pendientes

El lanzamiento multiusuario todavía no debe considerarse cerrado porque el aislamiento histórico por departamento permite acceso del propietario a registros del área anterior. La corrección preparada necesita respaldo, autorización separada, aplicación controlada y postcheck.

Después de una aplicación autorizada se deben usar cuentas Google independientes y sin `service_role` para comprobar:

1. Administrador: consulta de todos los departamentos.
2. Supervisor A: consulta del equipo A y ausencia total de registros B aun con UUID conocido.
3. Supervisor B: situación inversa.
4. Jefe A: consulta y revisión de estado únicamente en A.
5. Traslado A → B: pérdida inmediata de lectura, actualización y auditoría del histórico A; conservación física del histórico en A.
6. Cuenta pendiente, rechazada o desactivada: sin lectura ni escritura operativa.
7. Catálogos: lectura global para usuarios activos y escritura denegada a jefe/supervisor.

## Estado de Cloudflare

No existe todavía un proyecto Cloudflare Pages ni una URL HTTPS real confirmada. El nombre propuesto es `tareo360-operativo`, pero `https://tareo360-operativo.pages.dev` es solo una URL tentativa hasta que Cloudflare cree el proyecto.

El repositorio contiene configuración de build, SPA redirects y cabeceras, pero no contiene un workflow de despliegue a Cloudflare ni identificadores de un proyecto Pages. La integración directa GitHub–Cloudflare se configura en la cuenta de Cloudflare y no puede confirmarse desde este árbol local. Con el estado comunicado de que aún no existe proyecto Pages, el despliegue automático debe registrarse como **pendiente/no confirmado**. No realizar push suponiendo que desplegará automáticamente.

Configuración prevista de Pages:

- Repositorio privado: `edwinvqm38-commits/tareo360-operativo`.
- Rama de producción: `main`.
- Raíz: `/`.
- Build: `npm run build`.
- Directorio de salida: `dist`.
- Node: 22 (`.nvmrc`).
- Variables públicas: las dos indicadas en la sección siguiente.

Después de obtener la URL real se debe añadir a Supabase Auth Site URL y Redirect URLs, conservar el callback Google de Supabase y verificar el retorno OAuth por HTTPS. No se configuró ni publicó nada en Cloudflare durante esta preparación.

## Variables de entorno requeridas

El frontend requiere únicamente estos nombres:

```text
VITE_SUPABASE_URL
VITE_SUPABASE_PUBLISHABLE_KEY
```

No copiar valores reales al repositorio. `.env.local` se crea en cada computadora y está ignorado. En GitHub Actions debe configurarse `VITE_SUPABASE_PUBLISHABLE_KEY` como variable del repositorio; la URL pública del proyecto está declarada en el workflow. En Cloudflare Pages deben configurarse ambas como variables públicas de build.

Nunca usar en el frontend `service_role`, `sb_secret`, contraseñas, secretos Google, refresh tokens, claves privadas o credenciales de Drive. Los secretos de un eventual Worker de respaldo son independientes y no son necesarios para ejecutar la aplicación React.

## Clonar y ejecutar desde otra computadora

Requisitos: Git y Node.js 22. No instalar herramientas globales para ejecutar la aplicación.

```powershell
git clone https://github.com/edwinvqm38-commits/tareo360-operativo.git
cd tareo360-operativo
npm.cmd ci --no-audit --no-fund
Copy-Item .env.example .env.local
```

Editar `.env.local` localmente con las dos variables públicas del proyecto. No compartir ni versionar ese archivo. Luego:

```powershell
npm.cmd run check
npm.cmd run test
npm.cmd run dev
```

Abrir `http://localhost:5173/`. Para comprobar el artefacto de producción:

```powershell
npm.cmd run build
npm.cmd run preview
```

El trabajo aún no estará disponible al clonar hasta que se autorice el commit y push de este árbol local.

## Exclusiones y seguridad del repositorio

`.gitignore` excluye actualmente:

- `.env`, `.env.*` salvo `.env.example` con placeholders.
- `node_modules`, `dist`, caches de Vite/TypeScript y `.wrangler`.
- respaldos, exportaciones, ZIP, bases de datos y archivos temporales.
- claves privadas, keystores, archivos de credenciales, service accounts y archivos de tokens.
- `.aws`, `.gcloud`, secretos locales y metadatos temporales de Supabase.
- SQL fuera de `supabase/migrations` y los cuatro archivos de revisión permitidos; la semilla operativa permanece local y excluida.

El ZIP local de Cloudflare, los respaldos locales, `.env.local`, `dist`, `node_modules` y `supabase/seed_actividades_141.sql` no forman parte del conjunto publicable. El script `CREAR_ZIP_TAREO360_CLOUDFLARE_GMAIL.cmd` no contiene credenciales ni valores de entorno: solo valida nombres/prefijos y genera un ZIP local. Puede incluirse como utilidad de continuidad; no se ejecuta automáticamente ni despliega nada.

En esta preparación se revisaron los 64 archivos candidatos visibles para Git: no se detectaron claves `sb_secret`, valores publishable reales, JWT `service_role`, claves privadas, tokens GitHub, claves API Google ni secretos OAuth Google. Hay 39 cambios pendientes (12 archivos modificados y 27 nuevos). `git diff --check` terminó sin errores; los avisos mostrados son únicamente conversiones futuras LF/CRLF de Windows. El índice continúa vacío, por lo que todavía se debe revisar `git diff --cached` después de un futuro `git add` y antes del commit. La clave publishable es pública, pero su valor real tampoco debe guardarse: se conserva solo en `.env.local`, GitHub Actions y Cloudflare Pages.

La consulta de solo lectura a GitHub confirmó que `origin/main` permanece en `b1d1431eb81b540192c08110e84962213b991e31`, igual que el HEAD local. No se transfirió ningún cambio durante esta comprobación.

## Próximos pasos en orden de prioridad

1. Confirmar que uno de los tareos reales reaparece con los mismos datos después de recargar la aplicación.
2. Obtener un respaldo restaurable de Supabase antes de cualquier cambio RLS.
3. Revisar y autorizar por separado `operational_rls_patch.sql`; aplicarlo de forma controlada y ejecutar postchecks.
4. Probar RLS remotamente con usuarios reales de dos departamentos, un jefe y una cuenta desactivada.
5. Revisar el conjunto exacto de Git, crear el commit de continuidad y hacer push al repositorio privado únicamente con autorización.
6. Clonar en la segunda computadora, recrear `.env.local`, ejecutar `npm ci`, check, test y build.
7. Decidir y aplicar posteriormente la migración administrativa completa, con preflight y respaldo propios; no es requisito para que las cuentas activas existentes registren tareos.
8. Crear Cloudflare Pages conectado al GitHub privado, configurar variables públicas, obtener la URL HTTPS real y configurar Supabase Auth/Google OAuth.
9. Desplegar el commit validado y comparar `/build-info.json` con el commit y la huella aprobados.
10. Repetir login, guardado, recarga, lectura, edición, responsive y RLS desde la URL de producción.

## Punto de continuidad

Este documento describe el estado real conocido y distingue evidencia remota de simulaciones locales. No declara aplicada la migración administrativa ni el parche RLS. No declara un despliegue Cloudflare ni una conexión automática GitHub–Cloudflare. El siguiente operador debe conservar estas restricciones hasta obtener respaldo, autorización y resultados remotos verificables.
