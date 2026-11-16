# Tareo360 — Instalación en Visual Studio Code

> Documento histórico: algunas rutas y campos de esta guía corresponden a una propuesta anterior. Para el código actual, seguir `README.md` y `docs/ADMINISTRACION_USUARIOS.md`. No ejecutar el SQL de activación de este documento: el flujo nuevo requiere revisar la migración local, verificar el UUID y la identidad Google y obtener autorización explícita.

## 0. Qué contiene

- `src/`: React + TypeScript (interfaz responsive con dashboard, login, tres formatos, jefatura, Excel y administración).
- `sql/01_schema.sql`: esquema PostgreSQL, funciones, auditoría y RLS.
- `sql/02_seed_catalogos.sql`: 141 actividades operativas y parámetros A–F, basados en el catálogo aportado.
- `workers/drive-backup/`: copia diaria independiente a Drive en JSON y CSV.
- `scripts/autorizar-drive.mjs`: autorización OAuth de la cuenta propietaria de Drive.

**No sobrescribas el Google Sheets CONSOLIDADO anterior.** Esta nueva plataforma tiene una base distinta y requiere un proyecto Supabase de pruebas.

## 1. Abrir y probar la interfaz local

1. Instala Node.js LTS y Visual Studio Code.
2. Descomprime el ZIP y abre la carpeta `Tareo360_Cloudflare_Supabase` en VS Code.
3. En **Terminal > Nuevo terminal** ejecuta:

   ```powershell
   npm install
   npm run dev
   ```

4. Abre `http://localhost:5173`. Si todavía no configuraste Supabase, verás **DEMO LOCAL**, con tres roles seleccionables. Es una demostración; no sube datos a la nube.
5. Ejecuta `npm run test:logic` y `npm run build`. **Confirma que ambos funcionan en tu PC**. Después del primer `npm install`, guarda `package-lock.json` en GitHub.

## 2. Supabase desde cero

1. Crea un proyecto de prueba en https://supabase.com/dashboard.
2. En **SQL Editor**, ejecuta `sql/01_schema.sql`, después `sql/02_seed_catalogos.sql`.
3. En **Project Settings > API** (o apartado de claves actual) copia la URL y la **publishable key**.
4. Crea `.env.local` en la raíz copiando `.env.example` y rellena `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY`.
5. Reinicia `npm run dev`.
6. En Supabase **Authentication > Providers > Google**, habilita Google. Para ello crea credenciales OAuth en Google Cloud: el Redirect URI del proveedor Google debe ser el callback de Supabase `https://<project-ref>.supabase.co/auth/v1/callback` (consulta la pantalla específica del dashboard de Auth).
7. En **Authentication > URL Configuration**, configura Site URL `http://localhost:5173` durante la prueba; añade `http://localhost:5173/**` en Redirect URLs. Posteriormente añade la URL Cloudflare `https://TU-APP.pages.dev/**` y cambia Site URL a producción.
8. Inicia sesión con Google. El usuario se insertará automáticamente en `profiles` con `role=supervisor,status=pending`, sin acceso a los datos.
9. **Primer administrador, una sola vez:** desde SQL Editor y con tu correo exacto, ejecuta:

   ```sql
   update public.profiles set role='admin',status='active',full_name='Administrador Tareo360'
   where email='CORREO_DEL_PROPIETARIO@GMAIL.COM';
   ```

   Verifica que se actualizó **exactamente una fila**. Vuelve a abrir la app. El administrador podrá activar usuarios y asignar áreas desde su panel.
10. En administración, crea áreas/secciones, asigna cada jefe y supervisor a su área, y aprueba sus correos. Antes de habilitar al personal, verifica las 141 actividades y departamentos.

**Seguridad:** La aplicación pública solo lleva la URL y clave **publishable**. Nunca pongas claves `service_role`, claves secretas, contraseñas Google ni refresh tokens en variables `VITE_`, JavaScript del navegador o GitHub.

## 3. Crear repositorio GitHub privado

Desde una terminal en la carpeta:

```powershell
git init
git add .
git commit -m "feat: Tareo360 base React Supabase"
git branch -M main
```

En GitHub: **New repository** > Nombre `tareo360-operativo` > **Private** > no inicializar con README (ya está incluido). Copia la URL del repositorio y ejecuta:

```powershell
git remote add origin https://github.com/TU_USUARIO/tareo360-operativo.git
git push -u origin main
```

No subas `.env.local`, `.env.drive.local` ni ninguna clave privada. El `.gitignore` ya las excluye.

## 4. Cloudflare Pages desde GitHub

1. En https://dash.cloudflare.com abre **Workers & Pages > Create application > Pages > Connect to Git**.
2. Autoriza acceso al repositorio privado `tareo360-operativo`.
3. Framework: **React (Vite)**, build command: `npm run build`, directorio de salida: `dist`, rama: `main`.
4. Variables de entorno del proyecto: `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` (solo variables públicas).
5. Despliega. Cloudflare mostrará `https://<nombre>.pages.dev`.
6. Añade esa URL en Supabase Auth > URL Configuration. Vuelve a publicar si cambiaste las variables de Pages.
7. Prueba Google login, registro de tareo, salidas, acompañamientos y Excel en celular y PC.

## 5. Respaldo diario a Google Drive

Sigue **`docs/02_RESPALDO_DRIVE.md`**. La app funciona con Supabase antes de instalar el respaldo, pero **no afirmes que está protegido hasta que pruebes una copia y su restauración**.

## 6. Reglas para tres roles

- Supervisor: registra y edita **solo sus datos**, exporta los propios.
- Jefe de área: también registra y edita solo sus datos; consulta y exporta masivamente los de su área.
- Administrador: gestiona usuarios, catálogos, todas las áreas y las exportaciones globales.

RLS de Supabase limita las filas, incluso si alguien manipula el navegador o ejecuta consultas desde herramientas externas. Se necesita probar esa seguridad antes de habilitar 180 usuarios reales.

## 7. Preparación para producción

- Revisar SQL de RLS con asesores de seguridad y prueba de dos supervisores en áreas distintas.
- Evaluar Supabase Pro o política de respaldos de PostgreSQL, alertas y monitoreo.
- Probar concurrencia: al menos 20 usuarios simultáneos y un crecimiento estimado a 180.
- Versionar e imprimir PDF A4 de los tres formatos originales (siguiente etapa; la exportación XLSX ya está incluida).
- Comprobar descarga Excel en Android y en Safari/iOS si aplica.
- Desactivar cuenta de demo y no entregar URL de pruebas con datos reales.
