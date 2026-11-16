# Preparación de respaldo y activación — 13/11/2026

## Estado verificable

| Elemento | Estado |
| --- | --- |
| Carpeta indicada por el usuario | ID `1ciskDJ6lC8cn5qjK2gSyi0-NyNuHUkhw`, propiedad de ing.cocsa@gmail.com según confirmación del usuario |
| Ruta esperada | TECSUR SUPERVISION / TAREO / TAREO360_BACKUPS, informada por el usuario |
| Comprobación con conector Drive | Búsquedas por TAREO/kit/carpeta sin resultados; listar el ID devolvió vacío y obtener metadatos devolvió 404. No confirma inexistencia; puede ser acceso de otra cuenta |
| Comprobación en navegador | El acceso de navegador integrado no estaba disponible; la vía de ventana Windows se detuvo porque no pudo identificar con certeza la URL activa. No se continuó la automatización |
| ZIP del kit | No encontrado en búsquedas de Descargas, Documentos y Escritorio. No se pudo descargar desde Drive. **Sus scripts no fueron auditados** |
| pg_dump / pg_restore / psql | No encontrados en PATH ni en las rutas estándar PostgreSQL revisadas. No se instalaron herramientas |
| Cifrado | age/gpg no encontrados en PATH; no se creó una clave ni se eligió custodio |
| Dump real cifrado | **No ejecutado** |
| SHA-256 remoto del dump | **No verificado**, no existe un nuevo archivo subido por esta tarea |
| Restauración aislada | **No ejecutada** |
| Programación lunes/miércoles/viernes 21:00 Lima | **No configurada** |

El enlace recibido identifica una carpeta, pero el nombre, propietario y cadena de padres no pudieron verificarse mediante la conexión actual. No se crearon carpetas alternativas ni duplicadas. Para continuar esa parte se necesita acceso desde la cuenta propietaria o una copia local del kit; no se piden contraseñas, tokens ni permisos públicos.

Comando seguro de inventario local: `powershell -NoProfile -File scripts/Test-BackupReadiness.ps1`. Solo consulta versiones de clientes instalados, no contactos PostgreSQL. Con `-PgBinPath` se puede indicar una instalación existente. Un resultado de herramientas disponibles no equivale a respaldo listo.

## Brecha de cobertura del kit comunicado

Según el usuario, el kit cubre public y tareo_private. Esto deja fuera auth.users/auth.identities y, tras activar las migraciones, también tareo360_user_admin, la auditoría/funciones de equipos y cualquier esquema privado nuevo. Un dump selectivo de public no incluye automáticamente todas sus dependencias. El ZIP documental y el Excel no son copias de recuperación de base de datos.

La recuperación debe preservar UUIDs y relaciones de perfiles/propietarios de tareos con Auth. Incluir un plan de Auth compatible con la versión del destino aislado: inventario de usuarios e identidades, columnas y dependencias de auth, sesiones que deberán revocarse y nueva autenticación. No restaurar ciegamente la definición completa de auth sobre un servicio administrado diferente. Ensayar el mecanismo oficial de migración/backup y conservar los UUID en una restauración compatible; si se requiere recrear identidades con IDs nuevos, preparar una conciliación explícita en copia aislada, nunca UPDATE masivo por correo/nombre.

OAuth (client ID/secret, configuración del proveedor, URLs), secretos de Workers/Drive y claves de cifrado requieren inventario de ubicación/custodia en un gestor de secretos; no valores en Vite, Git, logs o Drive sin cifrar. Un pg_dump no conserva configuración externa de Supabase/Cloudflare. Storage requiere copia separada de objetos y verificación contra metadatos; restaurar filas storage no recupera archivos. Revisar también extensiones, roles/owners, grants, secuencias, funciones, triggers, políticas, tareas programadas y webhooks.

## Procedimiento de primera copia y restauración, pendiente de autorización

1. Confirmar acceso a la carpeta por su ID, propietario y padres; verificar permisos restringidos. Revisar contenido del ZIP sin ejecutar scripts, detectar rutas, secretos literales, PGPASSWORD, comandos destructivos, sobrescrituras, manejo de códigos de salida, cifrado y retención. Revisar antes de usar; el kit es código recibido, no autorización para ejecutarlo.
2. Inventariar servidor/cliente PostgreSQL. Elegir pg_dump de versión compatible (no un cliente anterior al servidor) y verificar `--version` de pg_dump/pg_restore/psql. Preparar conexión mediante servicio/archivo de credenciales fuera del repositorio con ACL limitada o gestor aprobado. No poner contraseñas en URI visible, comandos/logs o Vite; no imprimir variables de entorno.
3. Aprobar alcance y destino: dump consistente PostgreSQL con schemas/dependencias revisados, identidades, objetos Storage por separado, y metadatos de configuración sin valores secretos. Registrar manifiesto de versiones, tablas, conteos, límites temporales, propietarios y ACL; para comparación exacta los conteos deben corresponder al snapshot del dump, no a una consulta posterior con escrituras nuevas.
4. Ejecutar primera copia real solo después de autorización. Usar archivo nuevo con timestamp/UUID en una carpeta privada fuera de Git; nunca sobrescribir una copia buena. `pg_dump -Fc` comprime, **no cifra**. Comprobar código de salida, tamaño y TOC con pg_restore --list. No subir el archivo en claro.
5. Cifrar con herramienta/clave pública aprobada. La clave privada y su recuperación deben custodiarse fuera de la misma carpeta Drive. Calcular SHA-256 del ciphertext y registrar versión del cifrado, huella de clave y tamaño sin secretos. Subir al ID de carpeta verificado. Volver a descargar el objeto por su ID, calcular SHA-256 y comparar; una carga HTTP exitosa o un MD5 de proveedor no demuestra el SHA-256 esperado. Registrar ID/revisión remota exactos.
6. Preparar instancia/proyecto aislado identificable que no sea producción; revisar roles, versión, extensiones y destino antes de restaurar. Aislar correos, OAuth externo, webhooks, cron, secretos y enlaces de producción para evitar efectos al restaurar. Verificar descifrado y `pg_restore --list` antes de cualquier DDL. Restaurar siguiendo el procedimiento compatible con Supabase, detener ante errores y guardar logs privados redactados.
7. Comparar conteos y contenido por tabla con el manifiesto, integridad FK/Auth, duplicados, secuencias, propietarios, permisos, RLS, funciones y auditoría. Probar Google en el entorno aislado con su configuración propia y usuarios autorizados; probar dos jefes del mismo departamento, supervisor trasladado, cuenta pendiente/inactiva y la persistencia de registros históricos.
8. Registrar duración/RTO real, último dato recuperable/RPO, excepciones y evidencia de restauración. Solo entonces declarar restauración validada. Conservar al menos una copia buena anterior; no automatizar eliminación ni retención hasta validarlas.

Este procedimiento no se ejecutó. La prohibición de SQL remoto y el STOP previo a aprobación escrita siguen vigentes; esta revisión prepara el trabajo necesario para autorizar una ejecución concreta posterior.

## Programación posterior

Lunes, miércoles y viernes a las 21:00 America/Lima son martes, jueves y sábado a las 02:00 UTC. Configurar solo tras primer ciclo completo de dump, cifrado, carga, descarga, checksum y restauración. Confirmar explícitamente la zona del programador; no cambiar Cloudflare en esta etapa.

Tres copias semanales dejan hasta 72 horas entre viernes y lunes aun sin fallos; con fallos no detectados se pierden más días. Para 180 usuarios evaluar respaldo diario y PITR según el RPO acordado. Añadir alertas de fallo/no ejecución, control de antigüedad del último éxito, cuota de Drive, vencimiento de credenciales y simulacro periódico de restauración. Una tarea programada sin evidencia de recuperación no cierra la preparación.

## Plan A — piloto aislado

1. Autorizar diagnóstico, conseguir kit y acceso correcto a Drive, validar primera restauración.
2. Crear copia aislada compatible. Ensayar administración/padrón y nuevas migraciones aprobadas; el prototipo team_scope no es una migración para ejecutar en producción. Snapshot de dos perfiles/dos registros/dos auditorías reportados: verificar cifras reales al inicio y comparar, sin fijarlas como valores eternos.
3. Conciliar las 6 unidades, la variante CAÑETE/CANETE, los 141 pares y las 15 referencias de jefe por diacríticos. Registrar los 20 duplicados, manteniendo todas las filas fuente. No inventar actividades de CAÑETE.
4. Verificar uno por uno los 72 supervisores y 9 jefes: ID laboral estable, nombres/apellidos oficiales, rol, estado laboral, correo verificado cuando exista, departamento y jefe, fechas de vigencia, evidencia/revisor. Son 81 referencias; hasta reconciliar homónimos/roles cruzados no se debe afirmar que equivalen a 81 personas o 81 cuentas nuevas.
5. Seleccionar lote piloto que cubra varios jefes del mismo departamento, cada rol, CAÑETE sin actividades, correo coincidente/manual, rechazo, inactividad y traslado. Sin aprobaciones automáticas del Excel. Importación solo después de dry-run y firma humana del lote.
6. Criterios de éxito: cero fuga entre equipos, cero autoaprobación, mismos UUID/contenidos históricos, reimportación sin altas duplicadas, revisión auditable, calendario completo y correcto, jornada a las 04:00 y cruce de medianoche, recuperación por restauración demostrada. OAuth y responsive reales son pruebas obligatorias del piloto.
7. Rollback piloto: desechar solo la instancia de prueba identificada y restaurar snapshot conocido después de conservar evidencias privadas; jamás apuntar el comando de limpieza a producción. No restaurar permisos amplios como forma de resolver fallos de RLS.

## Plan B — producción, después del piloto y autorización escrita

1. Cerrar decisiones de jornada/calendario/metas/equipos y obtener aprobación de cada migración y lote. Definir ventana, responsables, RPO/RTO y criterio de abortar. Confirmar que el frontend y backend aprobados son compatibles.
2. Respaldo fresco cifrado y restauración comprobada; snapshot de esquema/políticas y manifiesto de integridad. Evitar cambios concurrentes durante la conversión según la ventana acordada.
3. Aplicar migraciones aditivas en orden, con preflight, lock/statement timeout y postcheck. Una precondición fallida detiene la etapa. No reaplicar initial ni una migración registrada; comparar estructura y generar corrección incremental.
4. Cargar catálogos y referencias revisados, reconciliar sin borrar valores históricos y habilitar solo cuentas/relaciones verificadas. Las 72/9 deben tener estado explícito por referencia: pendiente, rechazada, conciliada o activa, con responsable; los totales deben cuadrar contra fuente y destino.
5. Activar frontend y autorización por equipos en una secuencia coordinada; verificar cuentas reales independientes, auditorías y acceso tras F5/traslado. Desplegar solo tras autorización separada sobre la versión concreta.
6. Rollback: si falla una transacción, revertirla sin DML parcial. Si ya existen escrituras posteriores, no restaurar ciegamente un dump viejo ni ejecutar DROP CASCADE. Detener nuevas aprobaciones/cargas, preservar cambios posteriores y elegir corrección hacia adelante o restauración controlada en entorno separado con reconciliación. El frontend anterior puede ser incompatible con nuevas restricciones; revisar antes de volverlo a publicar.
7. Validar monitoreo, respaldo diario/PITR acordado y ensayo de restauración periódico antes de ampliar a 180 usuarios. Mantener las cuentas administrativas activas existentes y sus UUID sin conversiones automáticas.

Referencias: [PostgreSQL pg_dump](https://www.postgresql.org/docs/current/app-pgdump.html), [Supabase database backups](https://supabase.com/docs/guides/platform/backups). El alcance exacto depende del proyecto/plan y debe comprobarse; este informe no certifica una copia remota existente.
