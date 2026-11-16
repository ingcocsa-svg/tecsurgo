# Tareo: planificación, ejecución y registro retroactivo

Revisión local del 13/11/2026, America/Lima. Rama `main`, base `a56ce50`. **No aplicado ni publicado**. Este informe continúa el diagnóstico Excel y el plan de respaldo anteriores; no sustituye sus pendientes de identidad, equipos, catálogos ni restauración.

## 1. Preservación y línea base

Antes de editar se revisaron Git, los dos informes anteriores, el prototipo de equipos, el esquema histórico, el parche RLS, los triggers y las pruebas. Se copiaron todos los archivos modificados y nuevos a `private-data/continuacion-tareo-20261113-181945/`. Es una copia local de código, no un respaldo PostgreSQL.

La línea base volvió a pasar: **120/120 pruebas**. No se descartaron cambios anteriores. Padrón, aprobación de usuarios, importación Excel/CSV, departamentos y prototipo de equipos se conservaron. No se modificaron sus migraciones existentes.

## 2. Qué está implementado y qué está pendiente

| Función | Implementación local | Activación / límite |
| --- | --- | --- |
| Planificar varias actividades | Selección múltiple del catálogo y detalle libre en el mismo editor. Guardado en una transacción, máximo 50 registros | En demo, solo memoria; con backend exige RPC nueva |
| Planificar sin horario | Inicio/fin vacíos, sin duración inventada | Estado derivado «Planificada» |
| Iniciar/finalizar | Horas manuales; botones de hora actual para la fecha de hoy; duración automática al tener ambos extremos | No cronómetro obligatorio. Una actividad abierta no genera horas ficticias |
| Retroactivo | Fecha real elegida por el supervisor; sin asignación automática de hora actual | Completar una planificación actualiza su mismo ID |
| Sugerencia | Acción «Usar horario sugerido», siempre editable; usa intervalos cronológicos del supervisor | Usa los registros cargados, actualmente hasta 2.000. La validación SQL es definitiva |
| Jornada real | Fecha de inicio de jornada separada de fecha de ejecución; no turno fijo | Admite 04:00, varios días y medianoche explícita. No impone un máximo de jornada no aprobado |
| Estado operativo | Derivado de horas: Planificada / En ejecución / Finalizada | No agrega otra columna de estado redundante |
| Revisión | Conserva borrador/enviado/aprobado/observado. Envío/aprobación requieren actividad completa | Aprobados mantienen bloqueo; jefe puede observar para corrección; admin debe documentar reapertura |
| Hora móvil | Campo 24 horas con teclado numérico; acepta `0430` y lo normaliza a `04:30` al salir | Evita el diálogo nativo «Establecer». Android físico pendiente |
| Cierre mensual | Configuración tipada disabled/preview, tercer hábil por defecto, calendario validado y excepciones independientes | Simulador, sin bloqueo, tabla administrativa ni RPC de aprobación activados |
| Permisos por jefe | Reutiliza el prototipo previo de equipos y su RLS restrictiva | Sigue pendiente convertir ese prototipo en migración productiva con RPC/UI de asignaciones |
| Respaldos | Se conserva el plan anterior | Kit inaccesible, sin dump/restauración real en esta etapa |

El flujo nuevo se habilita en la demo de desarrollo o cuando `tareo_execution_status()` devuelve versión 1. Una base sin esa capacidad conserva su ruta operativa antigua. La consulta de capacidad tiene timeout y su ausencia no causa carga infinita. Si falla una escritura nueva, **no se reintenta silenciosamente con el esquema antiguo**.

## 3. Representación de fechas y compatibilidad

Se reutiliza `public.work_records`. La migración candidata agrega:

- `execution_version`: nulo para legado; 1 para el nuevo formato.
- `execution_start`, `execution_end`: timestamptz explícitos; fin nulo representa actividad abierta.
- `jornada_date`: fecha de inicio de jornada, sin catálogo obligatorio de turnos.
- `record_revision`: revisión para impedir que una edición obsoleta sobrescriba otra.
- `client_request_id`: clave estable de creación y reintento por propietario.

`work_date` es la fecha real del inicio en Perú en los registros nuevos. `end_date` existe solo en el editor; se combina con la hora para generar `execution_end`, no es otra columna SQL. Inicio/fin/duración antiguos se derivan mediante trigger para conservar consultas y exportación. La duración ya no usa módulo 24 en los registros nuevos; el límite antiguo de 1.439 minutos permanece para el legado y otros módulos.

**La migración no actualiza las filas históricas.** Crea reservas derivadas en un esquema privado. Para interpretar registros antiguos reproduce la referencia del turno existente: una hora menor al inicio del turno pertenece al día siguiente. Abrir un histórico lo prepara en memoria; solo guardarlo explícitamente lo convierte al formato nuevo. Aprobar/observar usa una RPC de estado y no convierte fechas ni horarios históricos.

Esta interpretación necesita conciliación con la copia real antes de activar: sin fechas explícitas no es posible reconstruir con certeza toda jornada antigua. Precisión de segundos, fechas ambiguas, intervalos ya cruzados y actividades antiguas abiertas requieren revisión; el editor nuevo trabaja en minutos. No se ejecutó ninguna conversión real.

La exportación conserva las columnas previas y añade al final estado operativo, jornada e instantes reales UTC, identificados como tales. El editor y las sugerencias usan Perú. Las tarjetas muestran la fecha de fin cuando es distinta del inicio.

## 4. SQL, seguridad y concurrencia

Archivo nuevo: `supabase/migrations/20261113231946_tareo_execution_local.sql`, creado mediante `supabase migration new` con CLI instalado 2.119.0. No se actualizó el CLI ni dependencias. **Es una candidata para auditoría aislada, no una migración lista para producción.** Exige `tareo360.review_mode=isolated` y el prototipo de equipos instalado; una base sin esos requisitos falla antes de cambiar tablas.

### Funciones y políticas existentes

- Se inspeccionaron `prevent_overlap()` y `prevent_unauthorized_record_change()`. La fixture local conserva esos cuerpos históricos en public; el estado comunicado puede tenerlos en tareo_private. El preflight reconoce el trigger de superposición en ambos esquemas; los cuerpos remotos y sus owners/ACL aún deben compararse.
- `record_write_authorization` permanece: protege propietario, departamento, tipo y campos operativos ajenos. Un guard adicional protege las nuevas columnas y normaliza horarios antes de esa validación.
- `record_audit_log` permanece y registra también las columnas nuevas mediante JSON. No se borra ni reescribe auditoría.
- `records_assigned_team_read/update`, `profiles_assigned_team_read` y auditoría acotada reutilizan el prototipo anterior. No se otorga acceso por compartir departamento.
- Las RPC nuevas son **SECURITY INVOKER**: no evitan RLS. Los triggers privados elevados tienen search_path vacío y EXECUTE revocado a clientes. `reservations` tiene RLS sin políticas de acceso y sin grants de cliente.

### Superposición definitiva

`record_no_overlap` pasa a mantener `tareo360_execution.reservations`. Una restricción PostgreSQL `EXCLUDE USING gist(owner_id WITH =, occupied WITH &&)` comprueba rangos reales `[inicio, fin)`. Requiere `btree_gist` y actúa también ante escrituras directas, entre fechas y jornadas diferentes del mismo supervisor. Fin igual al inicio de otro intervalo está permitido. No se reservan planificaciones sin inicio.

Una actividad abierta reserva `[inicio, infinito)`: exige finalizarla antes de registrar una actividad posterior que se cruce. No se inventa su fin ni un descanso. Si se completa retroactivamente una actividad que tiene registros posteriores, se deben indicar inicio **y fin reales juntos**. No se declararon actividades simultáneas compatibles; si el negocio necesita permitirlas por un criterio concreto, deberá revisarse explícitamente.

La creación de reservas históricas falla y revierte la transacción si encuentra cruces existentes. No borra ni corrige esos datos automáticamente. El mensaje al escribir indica que hay un cruce y pide actualizar o finalizar la actividad abierta. La interfaz muestra además actividad y fechas cuando el registro está entre los datos autorizados cargados.

### Escritura y revisión

- `save_tareo_activities(jsonb)`: lote atómico, solo propietario en altas, ID existente al completar, revisión esperada en cambios y clave estable en altas. Un reintento idéntico no duplica; reutilizar la clave con contenido diferente falla.
- `review_tareo_activity(uuid,text,bigint)`: modifica exclusivamente el estado con control de revisión; conserva la representación histórica.
- `tareo_execution_status()`: capacidad disponible para cuentas activas.
- La exclusión de intervalos corresponde a PostgreSQL, no a una consulta previa del navegador. La revisión de versión protege la ruta RPC de pérdida de actualizaciones; clientes antiguos con UPDATE directo no envían una revisión esperada. Deben retirarse/coordinarse antes de activar el nuevo flujo. No se declara resuelto ese riesgo de compatibilidad de clientes antiguos.
- Las pruebas PGlite comprueban la restricción, rollback, versiones obsoletas y permisos. **No equivalen a dos conexiones concurrentes de PostgreSQL/Supabase.** Deben probarse bloqueos, deadlocks, retry y aislamiento en el piloto real.

## 5. Cierre mensual preparado, sin enforcement

`monthlyClosing.ts` reutiliza `closingDeadline()` de la etapa anterior. La configuración inicial es `{mode:'disabled',workingDays:3,timeZone:'America/Lima',calendarVersion:''}`. El modo preview requiere calendario completo con fuente y validación. Una excepción solo se simula si identifica persona/mes, aprobación independiente, motivo y vencimiento; el helper no certifica que una aprobación exista en la base real.

No hay feriados legales inventados ni fechas fijas de noviembre. No se conectó esta simulación al guardado ni se agregaron bloqueos mensuales SQL. Continúan pendientes fuente oficial aplicable, días no laborables, calendario por persona, autoridades y evidencia para excepciones, duración máxima de jornada y tratamiento de descansos.

## 6. Archivos de esta etapa y reutilización

| Archivo | Acción |
| --- | --- |
| `src/App.tsx` | Integra el nuevo flujo en el editor existente, capacidad backend, lote, revisión, exportación y estados visibles |
| `src/types.ts` | Campos opcionales compatibles con registros antiguos |
| `src/styles.css` | Horarios móviles, botones, scroll y altura dinámica del editor |
| `src/TareoExecutionFields.tsx` | Campos de jornada/horario y planificación múltiple |
| `src/Time24Input.tsx` | Entrada 24 horas sin modal nativo; reutilizada también en los horarios existentes |
| `src/tareoExecution.ts` | Fechas Perú, normalización, estados derivados, conflictos y sugerencia |
| `src/tareoExecutionApi.ts` | Capacidad, guardado y revisión mediante RPC |
| `src/operationalPolicyDraft.ts` | Tercer hábil reutilizado con número de días configurable, valor por defecto preservado |
| `src/monthlyClosing.ts` | Configuración y simulación de cierre/excepciones |
| `supabase/migrations/20261113231946_tareo_execution_local.sql` | Única migración nueva de esta etapa; candidata aislada |
| `tests/fixtures/migration-review-db.mjs` | Permite cargar btree_gist de PGlite en la fixture existente |
| `tests/tareo-execution.test.mjs` | Reglas, fechas, sugerencias, calendario y ausencia de capacidad |
| `tests/tareo-execution-db.test.mjs` | SQL, permisos, integridad, revisión y reintentos |
| `tests/tareo-execution-ui.test.mjs` | Flujo completo en JSDOM y rechazo de envío incompleto |
| `README.md`, este informe | Punto de continuidad y condiciones de activación |

Se reutilizaron `blank`, `formatDuration`, `validateOperationalRecord`, catálogos, editor, roles, estados administrativos, exportador Excel, esquema de registros, auditoría, fixtures y RLS de equipos. `saveOperationalRecord`, `conflict`, `duration` y el esquema antiguo siguen disponibles para la compatibilidad y los otros módulos. No se duplicó el padrón ni se implementó otra administración de equipos.

## 7. Validación

| Comprobación | Resultado final |
| --- | --- |
| Línea base anterior | 120/120 aprobadas antes de editar |
| `npm.cmd run check` | Correcto, salida 0 |
| `npm.cmd run test` | **139/139 aprobadas**, 0 fallidas, 0 omitidas; 43,31 segundos |
| `npm.cmd run build` | Correcto, salida 0; 10,60 segundos de Vite |
| Advertencia de compilación | JavaScript 1.472,07 kB, gzip 428,50 kB; supera el umbral de 500 kB. Optimización de carga pendiente |
| `git diff --check` | Sin errores; Git mantiene aviso LF/CRLF del lockfile anterior |
| Preservación | Ningún archivo de la copia inicial falta; los cambios adicionales sobre esa copia están documentados |
| Privacidad / Git | private-data no rastreado; HEAD continúa `a56ce50`, sin commit |

Se añadieron **19 pruebas**: 7 de reglas/API/configuración, 10 de SQL y permisos, 2 de flujo de interfaz. Las 120 previas continúan pasando sin eliminar ni relajar sus aserciones.

Las pruebas nuevas cubren planificación múltiple atómica, reintento sin duplicación, completar el mismo ID, 04:00, retroactivo, medianoche, más de 24 horas, fronteras consecutivas, cruces entre jornadas, abierto sin fin, fecha/hora inválida, revisión obsoleta, jefe ajeno, cuenta pendiente, cambios operativos del jefe, protección de aprobados, auditoría, integridad histórica y simulación de cierre.

Se detectó y corrigió una incompatibilidad de etiquetas/mensaje con la prueba anterior del editor; no se eliminaron pruebas anteriores. Las pruebas públicas contienen datos sintéticos. El intento de navegador devolvió «browser access host is unavailable»; no se inició una sesión remota ni se intentó eludir el bloqueo.

**Pendientes reales:** Android/teclado y botón de cierre, render a 360/375/390/412 px y escritorio, consola del navegador, Google/F5 reales, PostgREST, usuarios productivos, dos conexiones concurrentes, inventario SQL real, extensión/owners/ACL reales y respaldo restaurado. JSDOM comprueba interacción, no diseño visual de Android.

## 8. Activación y reversión

1. Auditar este diff y las migraciones pendientes; obtener aprobación escrita. Mantener la prohibición de SQL remoto, importaciones y despliegue hasta entonces.
2. Resolver el acceso al kit y realizar el ciclo de respaldo/restauración autorizado del informe previo. No existe una restauración nueva comprobada.
3. En copia aislada: comparar helpers canónicos y funciones operativas reales, triggers, owners, ACL, políticas, datos históricos y `btree_gist`. No reaplicar initial.sql.
4. Revisar administración/padrón y convertir el prototipo de equipos en migración productiva con gestión autorizada de asignaciones. Sembrar solo asignaciones verificadas.
5. Ensayar esta candidata, conciliar cruces históricos sin modificación automática, comprobar JSON/fechas de PostgREST, catálogo y estados. Ejecutar las pruebas de dos dispositivos, idempotencia, edición obsoleta y RLS reales.
6. Revisar o reemplazar el preflight aislado únicamente en una migración de activación posteriormente aprobada. No desactivar la guarda en producción para probar.
7. Coordinar frontend y backend; retirar clientes antiguos que desconozcan timestamps/revisión. Probar los tres módulos y exportaciones. El cierre mensual continúa desactivado hasta aprobación independiente.
8. Ante falla durante migración, rollback transaccional. Después de nuevas escrituras, conservar los timestamps y auditorías; no volver ciegamente al frontend antiguo ni borrar columnas/reservas. Preferir corrección hacia adelante o restauración en entorno separado con conciliación. No se preparó un DROP automático que pierda datos nuevos.

No se ejecutó SQL remoto, importación real, cambio de secretos/OAuth, cambio Cloudflare, commit, push ni despliegue. Supabase y producción no fueron modificados.

Fuentes técnicas consultadas: [funciones Supabase](https://supabase.com/docs/guides/database/functions), [changelog Supabase](https://supabase.com/changelog.md), [bloqueos PostgreSQL](https://www.postgresql.org/docs/current/explicit-locking.html). La revisión de documentación no sustituye las pruebas pendientes del entorno real.
