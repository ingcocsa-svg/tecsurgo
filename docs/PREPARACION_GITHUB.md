# Preparación del primer commit de Tareo360

Fecha: 12 de noviembre de 2026 (Lima).

## Destino propuesto, todavía sin publicación

- Cuenta prevista y confirmada por el conector GitHub: `edwinvqm38-commits`.
- Nombre: `tareo360-operativo`.
- Visibilidad obligatoria: **PRIVATE**.
- Rama local: `main`.
- Mensaje solicitado: `chore: inicializar Tareo360 React Supabase Cloudflare`.
- El repositorio no apareció entre los repositorios accesibles de la cuenta y la consulta directa devolvió 404. Se debe repetir la comprobación inmediatamente antes de crearlo; una respuesta 404 por sí sola también puede indicar falta de acceso.
- La creación del remoto y el primer push requieren una nueva confirmación del usuario. No se configura `origin` contra un repositorio inexistente.
- GitHub CLI no está disponible en la terminal. El conector permite consultar la cuenta y los repositorios; no ofrece una herramienta para crear repositorios. Alternativa prevista: **Publish to GitHub** de Visual Studio Code, seleccionando explícitamente la opción privada.

## Contenido revisado

Se prepara una selección de 37 archivos:

| Grupo | Cantidad | Contenido |
| --- | --- | --- |
| Raíz | 10 | Configuración, lockfile, README, inicio rápido y ejemplo de entorno con marcadores de posición |
| `.github/` | 1 | CI Node 22/24 |
| `src/` | 7 | Aplicación React, estilos, tipos, utilidades y cliente Supabase |
| `public/` | 4 | Icono, manifiesto, cabeceras y rutas SPA |
| `supabase/migrations/` | 1 | Definiciones SQL de esquema, RLS y triggers; sin ejecución |
| `backup-worker/` | 3 | Código y configuración del Worker, sin secretos |
| `drive-backup/` | 1 | Código Apps Script, sin credenciales |
| `tests/` | 1 | Pruebas de lógica |
| `docs/` | 9 | Documentación e informes, incluido este documento |

No se incluyen `.env.local`, otros entornos privados, `node_modules`, `dist`, cachés, credenciales, bases de datos, exportaciones ni respaldos. Se verificaron las reglas mediante `git check-ignore`. El único archivo `.env` publicable es `.env.example`, cuyos valores son marcadores de posición.

El archivo `supabase/seed_actividades_141.sql` deriva del Excel del usuario: se conserva intacto en la carpeta local y se excluye del commit. Los módulos de administración de catálogos y el esquema permanecen incluidos. Publicar ese catálogo requerirá autorización específica.

Los ejemplos de la interfaz utilizan un nombre genérico y el identificador `DEMO-001`; se retiraron del código publicable el nombre personal y el número de SST de muestra anteriores. Se omitió la ruta local del equipo del informe compartido. No se borraron archivos ni se modificaron los roles, formularios, datos o políticas de servicios externos.

## Validación y límites

Antes del commit se ejecutan `npm.cmd run check`, `npm.cmd run test:logic` y `npm.cmd run build`, y se revisa el contenido exacto del índice. La auditoría no detectó credenciales entre los archivos candidatos; un análisis por patrones no puede garantizar la ausencia de cualquier información sensible futura.

Se mantienen las advertencias documentadas en `REVISION_FASES_2_3.md`: dos avisos moderados asociados a ExcelJS/UUID, tamaño del bundle, borradores locales sin cifrar y pruebas reales pendientes de Supabase/RLS, concurrencia, respaldo y revisión visual móvil. Node 22 está configurado para CI, pero la validación local corresponde a Node 24. Parte de la documentación histórica describe rutas o una arquitectura de respaldos distinta del código actual; contrastar siempre con `README.md`, `backup-worker/` y `drive-backup/` antes de ejecutar instrucciones.

## Continuación después de confirmar GitHub

1. Comprobar nuevamente que no exista un repositorio del mismo nombre en la cuenta prevista.
2. Crear el repositorio **privado y vacío**, sin README, licencia ni `.gitignore` adicionales. Si ya existe, revisar su contenido y visibilidad antes de decidir cómo continuar; no sobrescribirlo.
3. Consultar sus metadatos y confirmar `PRIVATE` antes de subir código.
4. Configurar `origin` con la URL real y publicar `main` sin `--force`.
5. Verificar que el SHA del remoto coincida con el commit local y comprobar el resultado de GitHub Actions.

## Cloudflare Pages — instrucciones para una fase posterior

No iniciar esta fase sin autorización independiente.

Después de publicar y verificar GitHub privado, crear un proyecto Pages conectado únicamente al repositorio autorizado, con rama `main`, raíz `/`, comando `npm run build` y salida `dist`. La referencia Node se encuentra en `.nvmrc` (22). Autorizar la integración GitHub desde la cuenta del propietario si se solicita.

Las variables que realmente consume el frontend son `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY`. No introducir secretos de Supabase, Google ni del Worker en variables `VITE_`. Si Supabase sigue sin configurar, presentar el sitio explícitamente como demostración y no usar datos reales. Tras una publicación autorizada, verificar compilación, URL real, rutas, cabeceras y visualización en PC y celular.
