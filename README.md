# Tareo360 — React + Cloudflare Workers + Supabase

Aplicación para tres registros de supervisión: **tareo diario, salida de cuadrillas y acompañamiento**, preparada para navegador móvil y escritorio.

> **Estado al 15/11/2026:** las cinco migraciones incrementales están aplicadas en el proyecto Supabase de TAREO360. El postcheck confirmó 3 perfiles, 7 registros y 10 auditorías históricas, con las nuevas tablas de personal, equipos y actividades vacías. La versión del Worker debe verificarse por su `build-info.json` después de publicarla. La demo local puede probarse sin credenciales.

> **Administración de usuarios:** el módulo y su migración están instalados; el administrador existente conserva acceso sin departamento. Consulta [Administración y activación inicial](docs/ADMINISTRACION_USUARIOS.md). La demo está disponible únicamente en desarrollo y se deshabilita al compilar para producción.

> **Padrón maestro:** la estructura está instalada y vacía. El personal real se importará después desde Administración. Consulta [Padrón personal y activación](docs/PADRON_PERSONAL.md).

> **Revisión local del 13/11/2026:** [Diagnóstico del Excel, equipos y reglas](docs/DIAGNOSTICO_EXCEL_Y_PLAN_2026-11-13.md) y [Preparación de respaldo y planes de activación](docs/RESPALDO_Y_ACTIVACION_2026-11-13.md). Contienen resultados locales y pendientes; no autorizan importaciones, SQL remoto ni despliegues.

> **Nuevo flujo de tareo:** [Planificación, ejecución y registro retroactivo](docs/FLUJO_TAREO_LOCAL_2026-11-13.md). Su migración productiva ya está aplicada; la operación real debe verificarse con usuarios autorizados.

> **Preparación de integración:** [Auditoría y orden de migraciones](docs/PREPARACION_PUBLICACION_2026-11-13.md) conserva las comprobaciones anteriores a la activación.

> **Preparación y recuperación:** [Migraciones, permisos y validación](docs/CORRECCION_AUDITORIA_2026-11-14.md), [secuencia de activación](docs/SECUENCIA_ACTIVACION_2026-11-14.md) y [ensayo de recuperación sin Docker](docs/RESPALDO_RECUPERABLE_SIN_DOCKER_2026-11-14.md). El administrador configura después departamentos, actividades, padrón y equipos desde su panel.

## 1. Requisitos

- Visual Studio Code
- Node.js 22 LTS y npm
- Cuenta GitHub (repositorio privado)
- Proyecto Supabase autorizado para desarrollo o piloto aislado
- Cloudflare Workers para una publicación posterior autorizada
- Google Cloud/Google Apps Script exclusivamente para recibir copias de respaldo (NO para login de usuarios)

## 2. Abrir en Visual Studio Code

1. Extraer el ZIP.
2. En VS Code, **Archivo → Abrir carpeta**, seleccionar `Tareo360_Cloudflare_Supabase`.
3. Abrir Terminal → Nuevo terminal y ejecutar:

   ```powershell
   npm install
   Copy-Item .env.example .env.local
   npm run dev
   ```

4. Abrir `http://localhost:5173`.
5. Antes de configurar Supabase, probar cualquiera de los perfiles de **Vista previa**. NO guarda nada en la base.

## 3. Configurar Supabase (nuevo proyecto)

1. Crear proyecto en [Supabase](https://supabase.com/dashboard).
2. Para una instalación nueva, obtener y revisar la migración inicial segura completa del proyecto. El marcador `supabase/migrations/20261112210904_initial_tareo360_secure.sql` corresponde al historial alojado y no crea tablas. La versión local antigua está archivada solo para pruebas en `supabase/review/202611120001_initial_legacy_local.sql`.
3. Opcionalmente, importar el catálogo operativo desde una copia local autorizada de `supabase/seed_actividades_141.sql`. Este archivo deriva del Excel del usuario, se conserva localmente y está excluido de GitHub. Verificar las relaciones departamentales antes de producción. No es necesario para compilar ni probar la demo.
4. En **Project Settings / API Keys** copiar **Project URL** y **Publishable key**. Nunca `service_role`.
5. Pegar ambas en `.env.local`:

   ```env
   VITE_SUPABASE_URL=https://xxxxx.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_xxxxx
   ```

6. En **Authentication → Providers → Google**, habilitar Google. Crear cliente OAuth en Google Cloud y configurar el ID y secreto de cliente según la documentación oficial de Supabase. La URL de redirección de Google es la que muestra Supabase en el panel.
7. En **Authentication → URL Configuration**: Site URL = `http://localhost:5173` durante pruebas y agregar `http://localhost:5173/**` como URL autorizada; luego añadir la URL final de Cloudflare y actualizar Site URL.
8. Ejecutar `npm run dev` de nuevo. Ingresar con tu Gmail y esperar: el usuario queda **pendiente** (`active=false`).
9. Para activar **al primer administrador**, seguir el procedimiento manual de [administración de usuarios](docs/ADMINISTRACION_USUARIOS.md), verificando previamente el usuario Auth, UUID e identidad Google. No se otorgan permisos automáticamente por correo. El SQL de administración está preparado localmente y requiere autorización antes de aplicarlo; no volver a ejecutar el esquema inicial sobre una base existente.
10. Volver a entrar a Tareo360 como administrador; abrir **Usuarios** y autorizar supervisores/jefes asignando departamento y rol.

## 4. Flujo de permisos

- **Supervisor:** ve sus registros, crea y edita sus propios registros no aprobados. No cambia propietario ni departamento. Exporta solo lo visible por RLS.
- **Jefe de Área:** ve y revisa registros de su departamento. Crea sus registros y puede aprobar/observar los de su área. Exportación por periodo desde la misma app.
- **Administrador:** revisa usuarios y catálogos; ve y exporta todos los registros. Puede aprobar, editar y configurar permisos.

Toda la lectura depende de las políticas RLS en PostgreSQL. No se confía en el rol enviado por el navegador.

## 5. Subir el repositorio privado a GitHub

Desde la terminal (sustituir TU_USUARIO y el nombre del repositorio):

```powershell
git init
git add .
git commit -m "feat: iniciar Tareo360 React Supabase Cloudflare"
git branch -M main
git remote add origin https://github.com/TU_USUARIO/tareo360.git
git push -u origin main
```

Crear primero en GitHub un **repositorio privado vacío**, sin README añadido desde la web, para evitar conflictos iniciales. NO subir `.env.local`.

## 6. Publicación controlada

La aplicación existente se publica en el Worker `tareo360-operativo`. La [secuencia de activación](docs/SECUENCIA_ACTIVACION_2026-11-14.md) exige respaldo restaurable verificado, ensayo aislado, migraciones en orden y comprobación administrativa antes de cualquier nueva versión. `tecsurgo` y el Worker de respaldo parcial son destinos distintos. No se cambian las redirecciones OAuth que funcionan en producción.

## 7. Respaldo

Supabase sigue siendo la fuente oficial. El Worker de respaldo parcial está deshabilitado **solo en el código local** y no equivale a una copia recuperable. Seguir el [procedimiento sin Docker](docs/RESPALDO_RECUPERABLE_SIN_DOCKER_2026-11-14.md) y verificar restauración aislada antes de modificar producción. Google Apps Script no participa en el ingreso de supervisores.

## 8. Consolidado y Excel

- Consultar **Reportes** → **Exportar Excel** → seleccionar módulos, día, mes, rango personalizado o todo el historial.
- Aplicar filtros por departamento, sección, supervisor y estado de revisión.
- El libro `.xlsx` incluye `LEEME`, `RESUMEN`, una hoja de detalle por módulo y `REGISTROS COMPLETOS`.
- Tareo se exporta por actividad/parámetro; Salidas, por desplazamiento; Acompañamiento, por intervalo.
- La hoja de datos completos conserva los campos originales y serializa estructuras como cuadrillas, desplazamientos e intervalos para trazabilidad.
- El backend RLS determina qué puede exportar cada persona. No se modifican registros durante la exportación.
- No es necesario leer manualmente varios archivos de Drive.
- La exportación por cliente pagina hasta 100.000 filas; para mucho más volumen conviene crear exportación asíncrona por lotes desde backend.

## 9. Borradores y seguridad del dispositivo

El editor guarda una copia temporal del formulario en `localStorage` para retomar si se cierra el navegador. Se mantiene por usuario. **No cifrada**: en dispositivos compartidos o sensibles, se recomienda desactivar esta caché y sustituirla por borradores autenticados en Supabase. No equivale a respaldo.

## 10. Pruebas antes de uso real

Lee `docs/SEGURIDAD_Y_PRUEBAS.md`. Especialmente: RLS con cuentas independientes, varios supervisores simultáneos, horas nocturnas, continuidad del tareo, render de Excel, restauración de backups y privacidad del Drive.

## Estado de esta entrega

✅ Fuente React/TypeScript, interfaces móvil/PC, demo, tres tipos de registro, RLS, catálogos, usuarios, exportación Excel, borrador local, SQL inicial, 141 actividades, Worker cron y receptor Drive.

⚠️ Sin credenciales ni cuentas conectadas: no se ha desplegado ni probado contra Supabase/Google real. Requiere pruebas de integración y seguridad antes de operación comercial.

## 11. Prompt para desarrollar en VS Code

Consulta `docs/PROMPT_IMPLEMENTACION_VSCODE.md` si utilizarás Codex o un asistente de programación. No reemplaces sin revisar la configuración de Supabase ni las políticas RLS.
