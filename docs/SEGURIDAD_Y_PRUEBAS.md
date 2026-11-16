# Seguridad y pruebas obligatorias

- No habilitar a los 180 usuarios antes de verificar en una segunda cuenta la RLS de las tres funciones.
- Empezar con Google OAuth; los nuevos perfiles nacen `active=false` y `role=supervisor`.
- El primer administrador debe habilitarse con SQL ejecutado únicamente por el dueño del proyecto.
- Nunca usar DNI ni `user_metadata` como autorización; DNI solo es campo del padrón.
- `VITE_SUPABASE_PUBLISHABLE_KEY` puede estar en cliente. `service_role` NO.
- En Supabase revisar Advisors de seguridad; el SQL contiene funciones privilegiadas para helpers y triggers con controles explícitos.
- El backup cron usa service_role SOLO en Cloudflare Worker secrets y se ejecuta por separado de la app.
- Acceso Google Sheets/Drive restringido al dueño. Los usuarios NO necesitan compartir el Sheet.
- El consolidado es una consulta a Supabase limitada por RLS. Jefes ven solo su área; administrador ve todo.
- La exportación completa puede necesitar paginación de más de 2000 registros: este starter limita lectura visual a 2000; antes de producción implementar exportación por lotes, CSV/Excel en backend si volumen alto.
- Se requiere un test de concurrencia, recuperación de borradores sin red y validación de intervalo de turno nocturno.
- Backups incrementales de 48 horas NO equivalen a una restauración integral PostgreSQL: programar también un dump completo periódico y probar restauración.
- Los datos demo no se guardan ni sincronizan. No usar datos reales en modo demo.
- No guardar claves privadas, contraseñas, credenciales Google ni tokens de servicio en repositorio.
