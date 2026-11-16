# Tareo360 — Revisión de fases 2 y 3

Fecha: 12 de noviembre de 2026 (Lima).

Proyecto: raíz del repositorio Tareo360 (`.`).

Alcance autorizado: auditoría y correcciones locales, comprobación de tipos, pruebas y compilación. No se crearon commits ni remotos, no se hizo push ni despliegue, y no se accedió a datos de Supabase o Google Drive. El SQL existente se leyó, sin modificarlo ni ejecutarlo.

## Resultados

| Verificación | Resultado | Evidencia y corrección |
| --- | --- | --- |
| Archivos sensibles | Correcto dentro del alcance del análisis | No se encontraron credenciales literales en los archivos fuente revisados. Se revisaron también los artefactos compilados. Un hallazgo automático en el bundle resultó ser la etiqueta `access_token`, sin valor de credencial. El análisis por patrones no garantiza detectar cualquier secreto futuro. |
| Índice e historial Git | Correcto | Rama `main`, cero archivos rastreados, cero commits y sin remotos. No existe historial que sanear. No se añadieron archivos al índice. |
| Exclusiones | Correcto | `.gitignore` ampliado para claves, credenciales, archivos de entorno, `.dev.vars`, configuración npm local, datos, exportaciones, dumps, respaldos, archivos temporales y cachés. Comprobado con `git check-ignore`; se conservan publicables `.env.example`, lockfile, migración SQL, semilla de actividades y código de respaldos. |
| Variables públicas | Correcto | El código usa `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY`. Vite bloquea nombres públicos sospechosos, claves secretas Supabase, claves privadas y JWT con rol `service_role`. Cuatro pruebas con valores sintéticos fueron rechazadas antes de generar bundles. No se configuraron credenciales reales. |
| Dependencias del frontend | Advertencia | Auditoría en línea final: cero avisos altos, cero críticos y dos moderados asociados a ExcelJS/UUID. Vite se actualizó de `6.3.0` a `6.4.6`, dentro de la misma versión mayor. No se ejecutó `npm audit fix --force`. |
| `npm.cmd run check` | Correcto | Código de salida 0. Corregidos los tipos de `import.meta.env` y la admisión de horas opcionales del editor. |
| `npm.cmd run test:logic` | Correcto | Código de salida 0; cinco pruebas aprobadas. |
| `npm.cmd run build` | Correcto con advertencia | Código de salida 0 con Vite `6.4.6`. Se generaron `dist/index.html`, CSS, JavaScript, icono, manifiesto, `_headers` y `_redirects`. Advertencia por chunk JavaScript grande. |
| Demostración | Correcto en DOM simulado | 15 comprobaciones sobre el bundle real sin credenciales y 15 con cliente Supabase simulado disponible. Se verificaron los tres perfiles, creación y edición de tareos, validaciones de salida, acompañamiento, exportación Excel con cuatro hojas, catálogos y usuarios del administrador, y salida de demo. Sin solicitudes externas ni errores de ejecución. |
| Respuestas asíncronas | Correcto en prueba simulada | Una respuesta tardía de perfil real simulado no reemplaza la demo ni inicia consultas adicionales. Las cargas obsoletas se descartan mediante un contador de versión. |
| Roles y RLS | Advertencia | Se conservan Administrador, Jefe de Área y Supervisor. La revisión estática encuentra RLS y triggers de autorización, pero no sustituye pruebas con cuentas reales. No se probaron ni modificaron políticas desplegadas. |
| Node 22 y 24 | Correcto en configuración; validación de 22 pendiente | `engines` admite Node 22 y 24; `.nvmrc` selecciona 22. CI queda preparado para ejecutar tipos, pruebas y build en ambas versiones con `npm ci`. La validación local se hizo en Node `24.19.0`, npm `11.17.0`; CI todavía no se ejecutó. No se modificó Node global. |
| Cloudflare Pages | Correcto en preparación local | Raíz `/`, rama prevista `main`, build `npm run build`, salida `dist`. Se conservaron las reglas SPA y cabeceras; ambos archivos fueron copiados correctamente a `dist`. La vista previa devolvió HTTP 200 para `/`, una ruta interna y el archivo JavaScript. No hay despliegue ni URL pública verificados. |
| Revisión visual de PC y celular | Advertencia | No hay navegador automatizable disponible en esta sesión. Las pruebas DOM no verifican apariencia, tamaño de pantalla ni interacción táctil. |
| Conservación | Correcto | No se eliminó ningún archivo de la línea base. Migración, semilla, tipos de roles, formularios existentes y código de respaldos se conservaron. |

## Archivos modificados o añadidos

- `.gitignore`: exclusiones de seguridad y archivos generados; excepciones para SQL fuente existente.
- `package.json`: Vite corregido, Node 22/24 y servidores de desarrollo/vista previa limitados a `127.0.0.1` por defecto.
- `package-lock.json`: Vite y metadatos de compatibilidad Node actualizados, sin cambios de versión en las demás dependencias directas.
- `.github/workflows/ci.yml`: permisos mínimos de lectura, instalación reproducible con `npm ci`, comprobación de tipos y matriz Node 22/24.
- `.nvmrc` (nuevo): Node 22 como referencia de CI y Cloudflare.
- `vite.config.ts`: rechazo de credenciales backend en variables públicas.
- `src/vite-env.d.ts` (nuevo): tipos de Vite.
- `src/utils.ts`: `hhmm` admite valores opcionales, conservando su representación visual anterior.
- `src/App.tsx`: catálogos y usuarios de demo se actualizan solo en memoria; protección contra cargas obsoletas y limpieza de datos de pantalla al salir de sesión/demo.
- `docs/REVISION_FASES_2_3.md` (nuevo): este informe.

`dist/` y `tsconfig.tsbuildinfo` se generaron o actualizaron como artefactos excluidos de Git. Las herramientas y guiones temporales de validación quedaron bajo `node_modules/.tareo360-validation/`, también excluidos; jsdom `27.0.1` no se añadió a las dependencias del proyecto ni se instaló globalmente.

## Limitaciones y riesgos para producción

1. Supabase real no está configurado en este entorno. Faltan OAuth, comprobación de usuarios activos/inactivos y pruebas RLS con cuentas independientes para cada perfil y departamento. La demo permanece identificada como `VISTA DEMO`.
2. La política SQL local `audit_read`, en `supabase/migrations/202611120001_initial.sql:179`, permite leer cambios cuyo `changed_by` coincide con el usuario sin comprobar `is_active()` en esa rama. Una cuenta desactivada con sesión todavía válida podría conservar acceso a su historial si esta política está desplegada. Debe revisarse antes de producción; no se alteró SQL por la restricción expresa del usuario.
3. npm conserva dos avisos moderados, una misma causa propagada por `exceljs -> uuid`. El aviso afecta a funciones UUID v3/v5/v6 con buffers externos; el código de ExcelJS instalado invoca v4. Esto reduce la aplicabilidad observada, pero el aviso sigue pendiente. La propuesta automática de npm es retroceder ExcelJS a 3.4.0; no se aplicó porque cambia de versión mayor y podría afectar la exportación. Requiere una remediación separada con pruebas de compatibilidad.
4. Los borradores permanecen en `localStorage` sin cifrado y pueden sobrevivir al cierre de sesión. Evitar datos reales en demo y evaluar almacenamiento de borradores autenticado para dispositivos compartidos. No se borraron borradores existentes.
5. El JavaScript principal pesa aproximadamente 1,32 MB (381,87 kB gzip). La exportación Excel está incluida en la carga inicial; considerar carga diferida antes de operación móvil masiva.
6. No se verificaron permisos, OAuth, cabeceras efectivas ni compilación en Cloudflare. La vista previa Vite comprueba recursos y fallback local, pero no aplica las reglas `_headers` de Cloudflare.
7. El Worker de respaldo tiene dependencias separadas y no tiene lockfile ni instalación auditada en este entorno. Su resolución de versiones y su integración con Drive requieren validación independiente. No se ejecutaron jobs ni se modificaron respaldos.
8. El control de solapamientos SQL consulta registros existentes sin una restricción de exclusión o bloqueo explícito; requiere pruebas de concurrencia antes de habilitar a los 180 usuarios.

Los errores iniciales `spawn EPERM` de las pruebas y de esbuild se resolvieron ejecutando los mismos comandos fuera del aislamiento de procesos. No se requirieron privilegios de administrador ni cambios globales. El primer resultado de auditoría de npm utilizó la caché del entorno; se descartó y se repitió con acceso en línea explícito.

## Referencias consultadas

- [Claves API de Supabase](https://supabase.com/docs/guides/getting-started/api-keys): claves publicables para el cliente y secretos únicamente en backend.
- [Vite 6.4.6](https://github.com/vitejs/vite/releases/tag/v6.4.6): versión instalada tras consultar npm y su auditoría.
- [Aviso UUID GHSA-w5hq-g745-h8pq](https://github.com/advisories/GHSA-w5hq-g745-h8pq): alcance de los avisos moderados pendientes.
- [React en Cloudflare Pages](https://developers.cloudflare.com/pages/framework-guides/deploy-a-react-site/): build y directorio de salida.
- [Entorno de compilación de Pages](https://developers.cloudflare.com/pages/configuration/build-image/): selección de Node mediante `.nvmrc`.

Las fases 2 y 3 concluyen con compilación correcta y advertencias documentadas. La creación del repositorio remoto, los commits, el push y el despliegue quedan pendientes de aprobación expresa.
