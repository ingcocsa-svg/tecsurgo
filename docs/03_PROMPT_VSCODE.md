# Prompt para continuar Tareo360 con GitHub Copilot, Codex o Claude Code desde Visual Studio Code

Copia todo el siguiente bloque en tu agente de programación **después de abrir el proyecto extraído**, y revisa el plan antes de autorizar operaciones destructivas:

---

Soy responsable de Tareo360, aplicación de control operativo de 180 supervisores, jefes y administradores en Perú. El proyecto React/Vite/TypeScript está en esta carpeta y contiene `src`, `sql`, `workers/drive-backup`, y documentación. NO empieces desde cero. Primero lee `README.md`, `docs/01_INSTALACION.md`, `docs/02_RESPALDO_DRIVE.md`, los scripts SQL, las pruebas y el código React existente.

**Objetivo inmediato:** Convertir el proyecto entregado en un MVP operativo probado sin modificar ninguna base de datos externa hasta obtener autorización explícita.

Trabaja por fases con verificaciones:

1. Diagnóstico: instala dependencias, ejecuta `npm run test:logic`, `npm run typecheck` y `npm run build`; repara todos los errores de TypeScript/React. Asegura accesibilidad móvil de 320/390 px, tablet 768 px y PC 1440 px. Comprueba formularios, estados, carga/edición y navegación. Genera screenshots de cada módulo si dispones de un navegador de pruebas.
2. Base: revisa `sql/01_schema.sql` y `sql/02_seed_catalogos.sql`. Inspecciona RLS y triggers con enfoque de seguridad. No ejecutes migraciones en producción ni alteres proyectos existentes. Prepara pruebas automatizadas con dos supervisores de áreas distintas, un jefe y un administrador. Un jefe puede leer/exportar su equipo, pero solo escribir registros propios. El admin puede todo. Nadie sin aprobar puede consultar registros. DNI nunca es contraseña.
3. Operación: tareo continuo con intervalos nocturnos, horario siguiente desde el fin anterior, prevención de superposición en cliente y restricción de base. Salida requiere SST, contratista, capataz o «Sin capataz»; acompañamiento incluye ocho cargos y total automático. Separa los tres tipos y relaciónalos por jornada y supervisor. Mejora el catálogo editable con búsquedas, filtros por departamento y opción de alta controlada.
4. Exportación: comparar con Excel originales de usuario antes de dar por idénticos los formatos. Verificar en Android una descarga real XLSX. Implementar PDF A4 vertical con firmas como fase diferenciada. La exportación individual respeta RLS, jefe solo su área y admin global. Trabaja en lotes para periodos largos; nunca transfieras datos no autorizados al navegador.
5. Respaldo: revisa Cloudflare Worker `workers/drive-backup`. Confirma OAuth Drive restringido, secretos, snapshots diarios, `backup_runs`, logs y prueba de restauración. Google Drive es respaldo, no base transaccional. Se deben detectar cambios históricos recientes y respaldarlos. No declarar respaldo correcto sin comparar recuentos y verificar restauración.
6. Publicación: repositorio GitHub privado, Cloudflare Pages (`npm run build`, `dist`), Supabase OAuth Google, variables públicas en Pages; claves secretas únicamente en Worker. Agrega CI GitHub Actions para tests y build, alertas, protección de ramas y dependencias fijadas con lockfile.

**Reglas:** No subas `.env`, contraseñas, tokens, DNI reales o service_role al repositorio. No uses `DEMO` para datos operativos. No abras Google Sheets a supervisores. No confíes en `user_metadata` para roles. No permitas que usuarios modifiquen roles por frontend. Prioriza UX con tarjetas compactas, formularios en drawer en PC y pantalla completa en celular. No inventes información no presente en Excel. Entrega un resumen de cambios, riesgos pendientes y evidencia de pruebas.

---
