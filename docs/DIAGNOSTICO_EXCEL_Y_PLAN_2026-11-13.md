# Diagnóstico Excel, equipos y activación por etapas

Fecha de revisión: 13/11/2026, America/Lima. Base Git: `main`, `a56ce50`. Cambios exclusivamente locales. Este documento sustituye los estados históricos de despliegue y conteos de pruebas de CONTINUIDAD_PROYECTO y LANZAMIENTO_OPERATIVO para esta revisión; no reescribe esos informes históricos.

## 1. Alcance y evidencia

- Estado remoto **comunicado por el usuario**, no consultado mediante SQL en esta sesión: `profiles=2`, `work_records=2`, `record_audit=2`, `departments=0`, `catalog_items=0`. Administración y padrón no están instalados. Las políticas reales no equivalen al parche pendiente.
- No se ejecutó SQL remoto, importación real, cambio OAuth, configuración Cloudflare, commit, push ni despliegue. No se crearon ni modificaron cuentas administrativas.
- Los 13 archivos previos se copiaron a `private-data/diagnostico-2026-11-13/baseline/` antes de trabajar. Esta copia de código NO es un respaldo de PostgreSQL.
- Ambos Excel se copiaron desde Descargas a `private-data/diagnostico-2026-11-13/`, conservando los originales. `.gitignore` excluye la carpeta y `git ls-files private-data` no devuelve archivos. También se excluyen Excel, CSV y dumps. No se incorporan personas reales a fixtures ni logs.
- Original: SHA-256 `e2bea5f7288f9d538c9a063ae7306a3bb8f8fe79b37cdf0a45b691bd9ed5a5df`. Depurado: `95926dc6133e6509a32686e3a2e2eb1cd02a84e2201de069307dbb9eadb3fd2d`.
- SUPERVISORES del original declara `A1:E1047458`; el XML de esa hoja pesa 82.635.347 bytes. No se reexportó ni cargó ese XML completo en ExcelJS. Se usó la copia depurada de 89.313 bytes.
- Los textos REGLAS/IMPORTAR del libro son datos de diagnóstico. No constituyen autorizaciones ni instrucciones ejecutables.

## 2. Inventario de los 13 archivos recibidos

EXISTÍA = en el commit base. MODIFICADO = diff previo al inicio de esta revisión. NUEVO = archivo local sin seguimiento al inicio. PENDIENTE describe la activación o el trabajo restante; los estados no certifican instalación remota.

| Archivo | EXISTÍA / MODIFICADO / NUEVO | Cambio en esta etapa | PENDIENTE |
| --- | --- | --- | --- |
| README.md | EXISTÍA, MODIFICADO | Enlace al diagnóstico actual | Actualizar resultados después de una activación autorizada |
| src/App.tsx | EXISTÍA, MODIFICADO | Montaje del asistente solo en Administración y modo desarrollo | Integración operativa posterior a conciliación |
| src/UserAdministration.tsx | EXISTÍA, MODIFICADO | Conservado | Migración administrativa remota |
| tests/user-administration-ui.test.mjs | EXISTÍA, MODIFICADO | Prueba de acceso admin/local al asistente | OAuth real y navegador real |
| docs/PADRON_PERSONAL.md | NUEVO | Conservado; complementado por este informe | Excel compatible con campos de identidad verificados |
| src/PersonnelAdministration.tsx | NUEVO | Conservado | No usar su importador de padrón con el libro depurado multientidad |
| src/PersonnelLinkRequest.tsx | NUEVO | Conservado | Prueba Google real |
| src/personnel-administration.css | NUEVO | Reutilizado sin cambios | Revisión visual real del asistente |
| src/personnelApi.ts | NUEVO | Conservado | RPC remotas pendientes |
| src/personnelImport.ts | NUEVO | Conservado | Recibe plantilla estricta de padrón, no referencias incompletas |
| supabase/migrations/20261113162103_personnel_directory.sql | NUEVO | Conservado | Preflight, respaldo, aprobación y piloto |
| tests/personnel-directory-db.test.mjs | NUEVO | Conservado | Integración Auth/PostgREST real |
| tests/personnel-import.test.mjs | NUEVO | Conservado | Archivo laboral autorizado futuro |

SQL adicional EXISTENTE y no modificado: `202611120001_initial.sql` (histórico, no reaplicar), `20261112214849_user_administration.sql`, `review/operational_rls_patch.sql`. Se revisaron secuencia, precondiciones, grants, funciones y composición de políticas.

Trazabilidad de archivos nuevos/modificados de esta etapa:

- `.gitignore`: carpeta privada y excepción explícita para el prototipo SQL revisable.
- `src/importDiagnostics.ts`, `src/ImportDiagnosticPanel.tsx`: análisis multientidad en memoria, faltantes, correspondencia, duplicados, vista previa, manifiesto y comparación de reimportación. Sin cliente Supabase ni persistencia automática.
- `src/xlsxDiagnosticCompatibility.ts`: compatibilidad en memoria con etiquetas SpreadsheetML prefijadas `x:` del Excel entregado. ExcelJS 4.4.0 fallaba leyendo su workbook. No altera valores ni sobrescribe el libro.
- `package.json`, `package-lock.json`: JSZip 3.10.2 declarado directamente para esa compatibilidad. Ya era la versión instalada y fijada transitivamente por ExcelJS; no se actualizaron las demás dependencias. La instalación offline no halló metadatos en caché; la instalación normal confirmó la misma versión. Se conservaron los metadatos ajenos del lockfile.
- `scripts/diagnose-import.mjs`: diagnóstico reproducible de lectura; exige salida dentro de private-data y muestra solo conteos en consola.
- `scripts/Test-BackupReadiness.ps1`: inventario local de versiones de pg_dump/pg_restore/psql, sin conexión ni credenciales.
- `src/operationalPolicyDraft.ts`: cálculos aislados de cierre, metas, cumplimiento y continuidad. No están conectados al guardado operativo ni sustituyen validación SQL.
- `supabase/review/team_scope_prototype.sql`: ensayo de asignaciones, vigencia, auditoría y RLS restrictiva, fuera de la cadena automática de migraciones. Exige `tareo360.review_mode=isolated`.
- Pruebas nuevas: `tests/import-diagnostics.test.mjs`, `tests/operational-policy-draft.test.mjs`, `tests/team-scope-prototype.test.mjs`.
- `tests/fixtures/migration-review-db.mjs` y `tests/migration-review.test.mjs`: correo real del fixture antiguo reemplazado por un correo sintético `.invalid`.
- Este informe y `docs/RESPALDO_Y_ACTIVACION_2026-11-13.md`: decisiones, limitaciones, preparación y planes A/B.

No se mezclaron cambios nuevos de login, PWA, OAuth o navegación móvil.

## 3. Resultado comprobado del Excel

| Entidad | Resultado de lectura | Implicación |
| --- | --- | --- |
| Supervisores | 72 referencias distintas | 72 sin código/correo verificado; no son usuarios autorizados |
| Jefes | 9 referencias distintas | 9 sin código/correo verificado; no aprobar por nombre |
| Organización | 6 departamentos, 2 subgerencias y 2 áreas | departments remoto vacío según el usuario; crear solamente tras conciliación |
| Actividades | 141 pares únicos, 5 departamentos | Preservar control + actividad + departamento + subgerencia como relación |
| Contratistas | 10 referencias | No asociar nombres de capataces a empresas por inferencia |
| Capataces | 1.338 filas; 1.318 pares distintos; 20 filas repetidas | Todos asociados a GCI. Son referencias de catálogo, nunca cuentas Google |
| Condicionales/reglas | 8 filas | Propuestas operativas, con decisiones pendientes detalladas abajo |

Los 20 duplicados están identificados por hoja/fila original/primera aparición en `private-data/diagnostico-2026-11-13/duplicate-rows.private.json` y por filas del depurado en `validated-dry-run.json`. No se borró ninguna fila de los libros.

| Departamento | Supervisores | Jefes referidos | Pares de actividades |
| --- | ---: | ---: | ---: |
| EMERGENCIA | 11 | 1 | 9 |
| MANTENIMIENTO BT | 13 | 2 | 56 |
| MANTENIMIENTO MT | 17 | 1 | 22 |
| OBRAS BT | 20 | 3 | 37 |
| OBRAS MT | 7 | 1 | 17 |
| OPERACIONES CAÑETE / CANETE | 4 | 1 | 0 |

CAÑETE tiene Ñ en SUPERVISORES y CANETE aparece en DEPARTAMENTOS. El diagnóstico marca las cuatro correspondencias para validación humana y el departamento sin catálogo. Además, 15 supervisores remiten a dos nombres de jefes que difieren por diacríticos respecto de JEFES. La comparación sin tildes explica la diferencia, pero **no se usa para autorizar o fusionar identidades**.

El diagnóstico real devuelve 81 correos faltantes, 81 códigos faltantes, 81 verificaciones laborales/de identidad pendientes, 20 duplicados normalizados, 4 correspondencias de departamento pendientes, 15 de jefe y 1 departamento sin actividades. Segunda lectura contra su manifiesto: **1.556 referencias sin cambios, 0 nuevas, 0 modificadas, 0 ausentes**.

Los IDs SHA-256 del manifiesto identifican contenido normalizado de referencia, no personas verificadas. Cambiar nombre, jefe o departamento sin código produce nuevo/ausente y obliga a conciliación, nunca a un alta automática. Con código verificado se conserva la clave de persona y se detecta cambio de contenido. La estabilidad entre archivos distintos requiere registrar una correspondencia humana hacia el UUID real. Eliminar una fila en una reimportación jamás implica borrar la entidad destino.

## 4. Compatibilidad y propuesta de migraciones por etapas

| Fuente | Entidad actual | Propuesta aditiva y restricciones |
| --- | --- | --- |
| SUPERVISORES/JEFES | personnel_directory preparado, profiles/Auth | Reutilizar personnel_directory para personal verificado. Referencias incompletas en staging privado de importación, no otra tabla de personal autorizado. UUID de Auth solo tras revisión independiente |
| DEPARTAMENTOS y organización | departments, department_id | `organization_areas(id,code,name,active)`; `organization_subdivisions(id,area_id,code,name,active)`; `department_organization(department_id PK/FK,subdivision_id FK,activity_catalog_status)`. No recrear departments ni modificar IDs históricos |
| ACTIVIDADES | catalog_items y work_records.service_name | `activity_controls(id,department_id,source_key,name,active)`; `activity_operations(id,control_id,source_key,name,active)`. UNIQUE(department_id,normalized_control) y UNIQUE(control_id,normalized_operation). Subgerencia derivada del departamento validado. Los 141 pares se reconstruyen exactamente por JOIN |
| CONTRATISTAS/CAPATACES | catalog_items y textos contractor/foreman | `contractors(id,source_key,source_code,name,active)`; `contractor_foremen(id,contractor_id,source_key,display_name,verified_person_code?,active)`. UNIQUE(contractor_id,source_key); un nombre repetido no demuestra identidad laboral |
| Relación supervisor/jefe | Sin asociación explícita | team_assignments con UUIDs reales, departamento y vigencia. No inferir jefe desde departamento o nombre. Ensayo RLS separado preparado |
| Reglas/calendario | Sin entidades específicas | Calendario versionado, metas por persona/periodo/tipo, solicitudes de ajuste y auditoría independiente de user_approval_audit |

Staging propuesto en esquema privado no expuesto: `import_batches(id,source_sha256,source_version,received_at,reviewed_by,status)` y `import_references(batch_id,entity_kind,source_reference_key,source_sheet,source_row,payload,status='unverified')`. UNIQUE(batch_id,entity_kind,source_reference_key), manifiesto inmutable, permisos exclusivamente administrativos. La fuente y fecha se conservan por lote. Una tabla `import_entity_mappings(entity_kind,source_reference_key,target_uuid,verified_by,verified_at,reason)` conserva equivalencias revisadas y debe impedir dos identidades fuente distintas hacia el mismo usuario salvo conciliación documentada. Referencias personales nunca se promocionan por una coincidencia textual.

Compatibilidad de catálogo: mantener catalog_items para sus tipos actuales (unidades, servicios, etc.). Un mapa `legacy_catalog_mapping(catalog_item_id,entity_kind,target_uuid,reviewed_by,reason)` enlaza elementos existentes después de revisión. No separar las 141 actividades en dos listas inconexas. Los registros nuevos podrán guardar FK opcionales a actividad operativa, contratista/capataz y snapshots de texto; los registros históricos mantienen sus cadenas y departamento. No rellenar FK histórica por nombres automáticamente.

Calendario/metas propuestos: `work_calendars` versionados, `calendar_days(calendar_id,date,is_working,legal_source,scope,validated_by)`, `person_calendar_assignments` con vigencia, `target_periods(personnel_id,kind,start_date,end_date,calendar_version,base_target,approved_adjustment,effective_target,rule_version)`, `target_adjustment_requests(requester_id,type,from_date,to_date,fraction,status,reason,evidence_private_ref,assigned_chief_id,revision)` y `target_adjustment_audit`. Aprobación transaccional por jefe asignado vigente, comprobación nuevamente bajo bloqueo, prohibición de autoaprobación, intervalos de ausencia sin doble descuento y auditoría append-only. No reutilizar el estado de aprobación de acceso para justificar ausencias.

Secuencia propuesta, **ningún paso autorizado para remoto todavía**:

1. Respaldo restaurable y snapshot de catálogo SQL real; comparar cinco helpers canónicos, owners, ACL, triggers, grants heredados y todas las políticas. No reaplicar `initial.sql`, que define helpers en public mientras el estado comunicado usa tareo_private.
2. Revisar/aplicar administración una sola vez en copia aislada; luego personnel_directory. La migración de padrón requiere administración y administrador activo. Sus preflights fallan si ya existe; no son scripts para repetir ciegamente.
3. Generar migración aditiva de organización, staging y catálogos después de aprobar el diseño. Una colisión de DDL debe detener el proceso; `IF NOT EXISTS` por sí solo no certifica compatibilidad. La idempotencia de importación se logra con claves, versiones y transacciones, no saltando errores de esquema.
4. Revisar temporalidad de equipos y convertir el prototipo en migración con RPC administrativa, control optimista y UI. El prototipo actual deniega toda escritura de clientes, incluidos administradores, y solo se siembra dentro de la fixture aislada. No es un módulo productivo completo de administración de equipos.
5. Activar conjuntamente equipos/RLS y asignaciones verificadas. Sin asignación, jefe/supervisor solo conservan registros propios del departamento actual; no existe fallback a todo el departamento.
6. Generar migraciones de jornadas, calendario, metas y ajustes cuando se respondan las dudas de negocio. Probar guardas SQL antes de conectar los formularios. No existe aún enforcement de estas reglas en el backend real.

## 5. Auditoría RLS

Hallazgo crítico: `tareo_private.is_manager_of(uuid)` solo recibe el departamento; no puede representar equipos individuales. `records_read`, `records_update` y `profiles_read` admiten jefe del departamento. La migración administrativa y el parche operativo acotan cuentas/áreas, pero conservan esta autorización amplia. Activar el padrón sin corregir equipos no resuelve este riesgo.

El prototipo conserva los helpers originales y añade políticas **restrictivas** para lectura/actualización de registros, lectura de perfiles y auditoría. Así limita el OR de las políticas permisivas históricas. El helper nuevo recibe propietario, departamento y fecha del registro; obtiene al actor exclusivamente de auth.uid(). Revalida roles, actividad, aprobación, departamento actual y asignación vigente. No usa user_metadata ni un rol del navegador. SELECT y UPDATE tienen límites independientes; UPDATE verifica USING y WITH CHECK. La auditoría depende del registro visible, no de quién lo editó.

| Actor | Lectura propuesta | Escritura/revisión propuesta |
| --- | --- | --- |
| Admin activo/aprobado | Global | Mantener operaciones administrativas permitidas y auditoría |
| Jefe activo | Propios y supervisores explícitamente asignados, con fecha/vigencia válidas | Revisar estado de su equipo; trigger histórico conserva inmutables propietario/departamento/tipo y campos operativos ajenos |
| Supervisor activo | Propios y compañeros de la misma asignación vigente | Solo propios, según estado permitido |
| Pendiente/rechazado/inactivo/anon | Sin registros operativos | Denegado |

Semántica conservadora del prototipo, pendiente de aprobación: asignación actual y fecha del registro dentro de su vigencia; el jefe anterior pierde acceso al cerrar la relación. Vigencia por fecha Perú, fin exclusivo. Un jefe multidepartamento y cambios dentro del mismo día requieren diseño adicional; no se inventa acceso global. Los departamentos de profiles y work_records permanecen intactos. Traslado: el perfil sale del ámbito anterior inmediatamente; el histórico permanece físicamente en su departamento original.

Tablas nuevas expuestas: RLS habilitada y sin escritura directa; políticas restrictivas adicionales cierran grants heredados. Funciones elevadas en esquema privado, search_path vacío, EXECUTE revocado de PUBLIC/anon, y acceso autenticado solo a comprobadores necesarios. La función interna que devuelve correo Google no está concedida a authenticated. Auditoría inmutable; no hay claves privilegiadas en React.

Pruebas del prototipo: se reproduce primero que un jefe ve dos equipos del mismo departamento; después se prueba aislamiento de registros/perfiles/auditoría, revisión ajena denegada, consulta de compañeros sin edición, escalamiento denegado, sobreescritura del jefe/destino denegada, vigencias superpuestas rechazadas, cierre revocable, traslado sin mover históricos, cuenta inactiva y reaplicación fallida sin duplicación. Son pruebas PGlite sintéticas; concurrencia multiproceso, Auth real, PostgREST y advisors remotos siguen pendientes.

## 6. Matriz funcional y decisiones

| Regla | Diseño y caso de prueba | Estado / decisión pendiente |
| --- | --- | --- |
| Identidad Google | Correo inequívoco + ficha verificada + solicitud + revisión; código/nombre ajeno no concede acceso | Motor anterior probado localmente. Falta código/email/identidad de 81 referencias y OAuth real |
| Jefe asignado | Dos jefes en mismo departamento no leen ni aprueban el otro equipo | Prototipo SQL probado; asignaciones reales y RPC/UI pendientes |
| Cierre mensual | Tercer hábil posterior al mes, hasta 23:59:59.999 America/Lima; faltante de calendario bloquea cálculo | Helper local probado con un mes sintético y feriado intermedio. Validar alcance nacional/regional y días no laborables aplicables |
| Jornada real | Usuario aclaró que no se exigen turnos fijos. Admitir 04:00 y medianoche; continuidad por supervisor/jornada explícita | Helper probado. Definir cuándo se cierra una jornada, máximo de duración, descanso y criterio para varias jornadas en una fecha |
| Solapamientos/huecos | Rechazar solapamiento; hueco requiere excepción independiente aprobada y auditada | Helper local, no conectado al guardado. SQL actual solo detecta solapamientos por work_date; requiere adaptación a timestamps y jornada real |
| Salida sin asignación | Si cuadrillas=0 Y SST vacío, exigir motivo, sin crear un tareo ficticio | Caso AND definido por el texto fuente; falta resolver tratamiento de 0 cuadrillas con SST y carga parcial |
| Meta mensual | Días hábiles aplicables por persona/tipo menos unión de ausencias aprobadas | Helper probado, sin doble descuento de feriado/fin de semana/ausencia repetida. Definir si cuenta un día completado o cada fila/segmento |
| Acompañamientos | Base 12 por trimestre | Definir prorrateo por alta/baja y ausencias, fracciones, trimestre calendario y estados computables |
| Ajustes | Vacaciones, onomástico, suspensión, cursos, falta, licencia, QHSSE y otros: solicitar, jefe asignado decide, auditar | Diseño separado de aprobación de usuarios. Definir evidencia mínima, días parciales, retroactividad y sustitución de jefe |
| Autoaprobación | Solicitante y aprobador diferentes; jefe debe seguir asignado al decidir | La regla de huecos local lo comprueba; autorización real requiere la futura RPC transaccional |
| Cumplimiento | realizados/meta*100; decisión sobre valor sin redondear; umbral >95 | 20/21 >95; 19/20 no; 21/21=100; meta 0 sin porcentaje ni éxito automático; extras separados. Panel jefe/admin pendiente |
| Reimportación | Mismo manifiesto=0 altas; desaparición no borra; cambio sin ID exige conciliación | Verificado con el archivo real; no se ejecutaron upserts remotos |

No se incorporó un calendario legal fijo ni fechas de octubre/noviembre como reglas. Las fuentes oficiales distinguen feriados de días no laborables y su aplicación; revisar las normas aplicables antes de aprobar cada calendario: [calendario estatal](https://www.gob.pe/feriados) y [orientación SUNAFIL](https://www.gob.pe/institucion/sunafil/noticias/1422099-sunafil-recuerda-las-diferencias-entre-dias-no-laborables-y-feriados-para-este-27-28-y-29-de-julio).

## 7. Uso local del asistente

Ejecutar `npm.cmd run dev`, abrir Administración como admin en desarrollo y usar **Diagnóstico local de Excel / CSV**. El panel no se incluye como funcionalidad habilitada en producción. El archivo queda en memoria, no se envía a Supabase ni se guarda en localStorage. Se muestra una muestra limitada por entidad; los faltantes/duplicados del reporte no contienen nombres ni correos. El manifiesto es seudonimizado y debe guardarse en private-data. No contiene botón de importación real.

Reproducir diagnóstico de consola:

```powershell
node scripts/diagnose-import.mjs private-data/diagnostico-2026-11-13/TAREO360_EXCEL_DEPURADO_DIAGNOSTICO_IMPORTACION_2026-11-13.xlsx private-data/diagnostico-2026-11-13/validated-dry-run.json
```

La importación estricta del padrón del trabajo anterior sigue separada: exige columnas/código/rol/departamento válidos y no recibe automáticamente este libro multientidad. Ninguna marca IMPORTAR del Excel puede iniciar una escritura.

## 8. Validación y punto de detención

| Comprobación final | Resultado |
| --- | --- |
| `npm.cmd run check` | Correcto, salida 0 |
| `npm.cmd run test` | **120/120 aprobadas**, 0 fallidas, 0 omitidas; 40,73 segundos |
| `npm.cmd run build` | Correcto, salida 0. Vite advierte paquete JavaScript mayor de 500 kB: 1.461,47 kB, gzip 425,30 kB. Optimización de carga pendiente |
| `npm.cmd ls --depth=0` | Dependencias instaladas sin errores; JSZip directo conserva versión 3.10.2 |
| `git diff --check` | Sin errores de espacios; Git avisa normalización LF/CRLF del lockfile |
| Excel real, segunda lectura | 1.556 sin cambios, 0 nuevas/modificadas/ausentes; no se ejecutó importación |
| Privacidad e integridad | private-data ignorado y sin archivos rastreados. SHA-256 de ambos originales coincide al terminar |
| Conservación de trabajo previo | 10 de los 13 archivos idénticos a la copia inicial; solo README, App y prueba UI recibieron cambios adicionales documentados |
| Herramientas de respaldo | Script local correcto; pg_dump/pg_restore/psql no disponibles en PATH, sin conexión remota |

Las 20 pruebas añadidas cubren diagnóstico (6), reglas de diseño (5), prototipo RLS/equipos (8) y visibilidad del asistente (1), además de las 100 pruebas previas. La continuidad rechaza solapamientos del mismo supervisor incluso cuando se usan identificadores distintos de jornada y rechaza horas inválidas como 24:00. Las pruebas públicas usan exclusivamente datos sintéticos. Las pruebas de interfaz emplean JSDOM, no un navegador móvil ni una cuenta Google real.

Pendientes: OAuth Google real y F5 con sesión real; Android/Atrás y comprobación visual a 360, 375, 390 y 412 px; consola del navegador real (herramienta bloqueada); ejecución de RLS en Supabase aislado; inventario remoto actualizado; kit de respaldo accesible; dump cifrado con checksum remoto y restauración real. No se declara validado ninguno de esos escenarios mediante las pruebas simuladas. La organización/catálogos, RPC/UI de equipos, calendario y panel de metas siguen como diseño por etapas, no como funcionalidades productivas activadas.

No confundir diagnóstico/importación simulada, pruebas PostgreSQL en memoria o ZIP documental con una restauración operativa. Véase RESPALDO_Y_ACTIVACION_2026-11-13.md para el bloqueo de Drive y los planes A/B. Se mantiene STOP antes de commit/push/deploy/SQL remoto/importación/configuración OAuth hasta aprobación escrita del diagnóstico.

Referencias técnicas consultadas: [RLS de Supabase](https://supabase.com/docs/guides/database/postgres/row-level-security), [changelog Supabase](https://supabase.com/changelog.md), [pg_dump](https://www.postgresql.org/docs/current/app-pgdump.html), [JSZip loadAsync](https://stuk.github.io/jszip/documentation/api_jszip/load_async.html). Las reglas de calendario y vigencia de equipo propuestas requieren aprobación empresarial aunque su cálculo sea verificable.
