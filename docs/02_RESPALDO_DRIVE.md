# Respaldo diario automático Tareo360 → Google Drive

## Decisión arquitectónica

Supabase PostgreSQL es la **base principal**. Google Drive contiene **archivos independientes de respaldo**, no es la base que consulta la interfaz.

El Worker programado a las **09:00 UTC (04:00 en Lima)** genera por fecha:

- `Tareo360_AAAA-MM-DD.json` (jornadas + tareo + salida + acompañamiento)
- `Tareo360_AAAA-MM-DD_tareo_actividades.csv`
- `Tareo360_AAAA-MM-DD_salidas.csv`
- `Tareo360_AAAA-MM-DD_acompanamientos.csv`

Se actualizan los siete días previos y las fechas históricas cuyos registros cambiaron en las últimas 48 horas, para reflejar correcciones tardías; **no es recuperación continua (PITR)** ni respaldo completo de roles/credenciales, extensiones y otras estructuras de PostgreSQL. Necesitas adicionalmente un backup recuperable de PostgreSQL y simulacros de restauración.

## 1. Cuenta propietaria de Drive

Utiliza una cuenta de Google corporativa administrada para respaldos. No compartas la carpeta con supervisores ni jefes si no corresponde. Permisos de Drive: **Restringido**.

En Google Cloud Console:

1. Habilita **Google Drive API**.
2. Configura pantalla de consentimiento OAuth; para operación recurrente debe quedar publicada adecuadamente. En modo pruebas externo, el token de renovación puede expirar a los **7 días**.
3. Crea un OAuth Client ID de **Aplicación web** con Redirect URI `http://localhost:3333/callback` para el asistente local.
4. Usa únicamente el alcance `https://www.googleapis.com/auth/drive.file`; la herramienta creará su propia carpeta para que la aplicación solo gestione los archivos que crea.

Copia `.env.drive.local.example` a `.env.drive.local` en la raíz. Rellena CLIENT_ID y CLIENT_SECRET, y ejecuta:

```powershell
node scripts/autorizar-drive.mjs
```

Abre la URL indicada, autoriza y vuelve a la consola. El script escribirá `GOOGLE_REFRESH_TOKEN` y `GOOGLE_DRIVE_FOLDER_ID` en `.env.drive.local`, que está excluido de Git.

No compartas ese archivo ni introduzcas sus datos en Cloudflare Pages (frontend). Solo en los secretos del Worker de respaldo.

## 2. Publicar Cloudflare Worker

Desde la carpeta `workers/drive-backup`:

```powershell
npm install
npx wrangler login
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_SECRET_KEY
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put GOOGLE_REFRESH_TOKEN
npx wrangler secret put GOOGLE_DRIVE_FOLDER_ID
npm run deploy
```

- Para `SUPABASE_URL`, utiliza la URL del proyecto, `https://xxx.supabase.co`.
- Para `SUPABASE_SECRET_KEY`, usa la **clave secreta del servidor**. Esta clave omite RLS y nunca debe incorporarse a React, repositorios o la web pública.
- Los demás valores provienen de `.env.drive.local`.
- Revisa en Cloudflare **Workers & Pages > Worker > Triggers** que esté habilitado `0 9 * * *`.

## 3. Comprobación imprescindible

El Worker se ejecuta automáticamente, pero debes validar la primera copia. Usa un trigger de prueba autorizado desde Cloudflare/Wrangler de tu propia cuenta (según versión de Wrangler, consulta `npx wrangler --help` para el comando correcto), o verifica la ejecución programada al día siguiente.

Debes revisar:

1. Cloudflare Worker > Logs: sin errores.
2. Google Drive: archivos `.json` y `.csv` de las fechas procesadas.
3. Supabase tabla `backup_runs`: estado `ok` y fecha de ejecución.
4. Abre un JSON y comprueba su número de registros frente a Supabase.
5. Realiza una restauración de prueba en un **proyecto Supabase distinto** antes de considerarlo respaldo operativo.

Si algún paso falla, el reporte de respaldo NO se considera completo. Configura alertas de Cloudflare y revisión de `backup_runs`.

## 4. Cambios antiguos, límites y continuidad

El Worker repite los siete días anteriores y detecta fechas históricas con cambios `updated_at` en las últimas 48 horas. Si una operación falla repetidamente durante más de dos días sin monitorización, no garantiza recuperar todas las modificaciones; por ello necesitas alertas, un procedimiento de reproceso y un respaldo íntegro de PostgreSQL.

Los planes gratuitos y límites de Workers, Drive y Supabase pueden cambiar. Prueba tamaño/tiempo con la carga proyectada de 180 personas. El código implementa un límite de 100.000 filas por tabla y día para evitar agotar memoria; es un guardarraíl técnico, no una garantía de capacidad.

## 5. ¿Por qué NO exportar masivamente desde Drive?

Porque los respaldos son copias de una fecha determinada y pueden incluir modificaciones recientes solo después del siguiente respaldo. El consolidado solicitado por el usuario siempre consulta Supabase con sus permisos RLS. Los archivos de Drive son históricos y una vía de recuperación, no una segunda fuente transaccional.
