# Prompt para continuar en VS Code (Codex / agente de programación)

Actúa como arquitecto senior de aplicaciones operativas con React, TypeScript, Cloudflare y Supabase. Trabaja sobre el repositorio Tareo360 existente. ANTES de editar, lee `README.md`, `docs/SEGURIDAD_Y_PRUEBAS.md` y `supabase/migrations/202611120001_initial.sql`.

## Objetivo
Convertir el starter en un producto listo para 180 supervisores, jefes y administradores con tres formatos: tareo diario (A-F, detalle libre, horas continuas, SST, comentarios), salida de cuadrillas (contratista y SST obligatorios, capataz/Sin capataz, salida/llegada de base), acompañamiento (personal por 8 cargos con total), reporte mensual e indicadores. Los formatos Excel/PDF deben corresponder visualmente a los originales de octubre que el usuario proporcionó; validar con muestras reales, NO asumir que el exportador genérico actual es equivalente.

## Criterios obligatorios
1. Supabase es única fuente de verdad. Google Drive recibe copias diarias; nunca bloquear el registro por falla de Drive.
2. OAuth Google; nuevas cuentas inactivas, administrador autoriza. Roles a través de `profiles` y RLS real; nunca `user_metadata` como autorización.
3. Supervisor solo CRUD de sus registros, jefe propios + equipo de su departamento (revisión y exportación), admin todos y catálogos. Auditar eventos.
4. UI móvil full screen con navegación inferior, registros compactos y un editor por fila. En PC usar tabla y panel lateral. Accesibilidad táctil, iconos consistentes, transición suave y `prefers-reduced-motion`.
5. Guardado de borradores recuperables; para producción priorizar borrador en Supabase con fallback local seguro. Nunca mostrar registros ajenos.
6. Horarios continuos en tareo, turnos cruzando medianoche, evitar solapamientos en servidor (no solo cliente) y explicar hora sugerida.
7. Catálogos departamentos→secciones→unidades→servicios y actividades operativas de `seed_actividades_141.sql`, gestión por admin y alertas de duplicidad en personal.
8. Generación Excel con plantillas fieles y PDF A4 vertical, paginación, firmas y comentario de jornada. Consolidado desde Supabase con filtros/descarga paginada y permisos.
9. Worker de respaldo diario: prueba de fallo, reintentos, Drive privado, auditoría, verificación mensual y procedimiento de restauración. No secretos en GitHub ni cliente.
10. Ejecutar `npm install`, `npm run build`, pruebas de integración RLS con cuentas distintas y validación con datos ficticios. No efectuar cambios destructivos sin aprobación explícita.

## Orden de trabajo
Fase 1: instalar y verificar build. Fase 2: RLS y Google OAuth. Fase 3: jerarquía de catálogos y formularios. Fase 4: exportaciones exactas. Fase 5: backups + tests. Fase 6: piloto 3-5 usuarios y luego carga 180.

Antes de cada fase entrega lista de archivos modificados, riesgos, comandos y resultados de pruebas. No despliegues ni cambies datos de producción sin autorización.
