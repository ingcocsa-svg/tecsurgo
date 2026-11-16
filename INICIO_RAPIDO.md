# Tareo360 — Inicio rápido

**Primero prueba el diseño sin modificar tu Google Sheets existente.**

1. **Extraer ZIP** y abrir carpeta `Tareo360_Cloudflare_Supabase` en VS Code.
2. Abrir terminal integrada; ejecutar `npm install` y `npm run dev`. Abrir `http://localhost:5173`.
3. Entrar como **Supervisor DEMO**, **Jefe DEMO** o **Administrador DEMO**. En esta vista no hay conexión real ni registros persistentes en Supabase.
4. Para un proyecto nuevo, recuperar la migración inicial segura completa y revisar su configuración. El archivo `supabase/migrations/20261112210904_initial_tareo360_secure.sql` es solo un marcador del historial remoto; no instala tablas. No ejecutar el esquema local antiguo sobre la base existente.
5. Copiar `.env.example` a `.env.local`. Colocar Project URL y publishable key. Configurar Google OAuth y URLs autorizadas en Supabase. Reiniciar `npm run dev`.
6. Ingresar con Google, activar tu perfil administrador usando SQL del README. Aprobar usuarios desde la app.
7. Crear repositorio **privado** GitHub; subir los archivos sin `.env.local`; configurar Cloudflare Pages (Vite, build `npm run build`, salida `dist`, variables VITE_*).
8. **Después de probar los registros**, configurar el job de respaldo diario con `backup-worker/` y `drive-backup/Code.gs` siguiendo el README.

## ¿Quién puede hacer qué?

- Supervisor: solo sus registros; exportación personal.
- Jefe de Área: sus registros y visibilidad/exportación de supervisores del mismo departamento; puede revisar estados.
- Administrador: todas las áreas, usuarios, catálogos, informes y configuración.

## Importante

- El consolidado se genera **desde Supabase**. Drive recibe respaldo diario; no es necesario unir archivos históricos para consultar.
- No compartas el Google Sheets con supervisores.
- La primera fase es un **starter funcional**, no un producto certificado. Falta validar el SQL en Supabase, completar las plantillas Excel exactas y los PDF A4 y ejecutar pruebas de seguridad, concurrencia y respaldo.
