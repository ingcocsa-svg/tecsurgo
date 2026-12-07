# Pruebas de aceptación antes de usar con 180 trabajadores

Estado inicial: **pendiente de ejecución real**. Marcar cada caso con fecha, evidencia y resultado.

## Identidad y permisos (obligatorio)

- [ ] Usuario Google nuevo queda `pending` y no puede ver catálogos operativos ni registros.
- [ ] Administrador puede aprobar supervisor, asignar área y suspender acceso.
- [ ] Supervisor A no puede leer ni editar registros de supervisor B, aunque modifique la solicitud HTTP.
- [ ] Jefe Área 1 puede leer/exportar registros de sus supervisores; no puede editar los ajenos.
- [ ] Jefe Área 1 no puede leer registros del Área 2.
- [ ] Administrador puede ver todos los registros y catálogos; los roles no se cambian desde el navegador.
- [ ] Usuarios sin login no pueden hacer consultas ni escribir en tablas (`anon`).

## Registros

- [ ] Tareo del 23/10/2026: 21:30–22:30, 22:30–05:30, 05:30–06:30, 06:30–07:30 totaliza 10 h.
- [ ] El siguiente registro comienza exactamente cuando finalizó el anterior.
- [ ] Dos usuarios simultáneos no pueden guardar intervalos superpuestos en la misma jornada (exclusión SQL).
- [ ] Salida requiere SST, contratista y capataz o selección expresa «Sin capataz».
- [ ] Acompañamiento suma 8 cargos y registra SST, contratista, horas e incidencias.
- [ ] Acompañamiento V9 guarda cabecera, ubicaciones, actividad del catálogo y varias SST.
- [ ] Acompañamiento V9 suma los 8 cargos y calcula el total de cuadrilla.
- [ ] Acompañamiento V9 admite varios intervalos, cruces de medianoche y descripción/incidencia por intervalo.
- [ ] Acompañamiento rechaza intervalos superpuestos y duplicados por supervisor/fecha.
- [ ] Los borradores incompletos de Acompañamiento se guardan; el envío exige contratista, capataz, actividad, cuadrilla y detalle completo.
- [ ] Los registros antiguos de Acompañamiento siguen visibles y editables sin perder sus campos históricos.
- [ ] La exportación incluye una hoja ACOMPANAMIENTO_DETALLE con cada intervalo.
- [ ] Cierre inesperado del navegador conserva el borrador por usuario y tipo de registro.
- [ ] Modificaciones quedan con fecha/hora de actualización y auditoría.

## Exportación, respaldo y rendimiento

- [ ] Supervisor descarga únicamente sus Excel.
- [ ] Jefe descarga un rango temporal con registros de su área, nunca otros departamentos.
- [ ] Administrador descarga consolidado con tareo, salida y acompañamiento.
- [ ] Excel se abre en Android, PC; verificar columnas reales contra plantillas originales.
- [ ] Worker de respaldo produce un JSON y 3 CSV por fecha en carpeta Drive privada.
- [ ] `backup_runs` muestra `ok`; si Google falla, queda `error` y se genera alerta.
- [ ] Restaurar un día a una base Supabase de pruebas, comparando conteos y muestras.
- [ ] Simulación de 20 sesiones concurrentes y plan de crecimiento a 180.

**Observación:** pruebas no ejecutadas no equivalen a funciones certificadas; no publicar datos empresariales reales hasta cerrarlas.
