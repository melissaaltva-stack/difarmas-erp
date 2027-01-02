# Farmi Testing — remediación de auditoría integral (02/01/2027)

Base Testing: 70d4bf86bfd8c70a8cbd190f4c9384c18ca4f004; el candidato Local previo es 9fb3bcdbaad7d5f2851b56766286fbcd12de9c5f. Producción main intocable. No se utilizarán datos comerciales para pruebas. No se activará la sincronización real ni se correrán migraciones reales sin respaldo completo restaurable y ventana de mantenimiento aprobada. La aprobación de Melissa cubre corregir los hallazgos; se distingue corrección de código y validación de instalación.

## Etapas y criterios
- [ ] Devoluciones: seleccionar costo/línea/lote real de factura y proveedor, bloquear procedencia ambigua y comprobar entradas de reemplazo; caso A y B no mezcla. Pruebas de ACK incierto y cantidades. Cambios de esquema aditivos y probados en PostgreSQL aislado; guardas compatibles si la migración sigue pendiente.
- [ ] Factura estándar a pedido: preservar borrador, líneas, descuento, ISV, nivel y total, serializar guardado y esperar ACK; conflicto 409 no elimina formulario; no duplica reserva.
- [ ] Caja: bloquear corrección física en turno cerrado; conservar edición de movimiento manual válido del turno actual; caso dos turnos no varía caja B. No obligar estándar a caja POS sin política confirmada.
- [ ] Seguridad: comprobación de rol activo/ban frescos, revocación REST; QZ restringir firma y certificado, catálogo público aplicar autorización; segmentación de lectura debe conservar operaciones autorizadas y separar campos sensibles mediante validación server-side. No habilitar servicios desactivados. Lockfile, instalación reproducible y CSP compatible.
- [ ] Configuración: alinear UI con techo real del rol y proteger datos fiscales, numeración y usuarios; preferencias personales siguen disponibles dentro del alcance permitido; selector móvil compacto.
- [ ] Diseño: Reportes KPI fluido, POS e Inventario compactos y controles sin superposición, separación 4px y margen de descuento; pruebas responsive/teclado y corrección de aserción de ribbon obsoleta.
- [ ] Integrar en rama privada, revisar diferencias y ejecutar unitarias, compilación, pruebas de regresión Chromium y PostgreSQL. Someter migraciones no instaladas a pruebas independientes, separar las correcciones compatibles con esquema real de las que requieren activación.
- [ ] Publicar sólo cambios seguros en Testing y replicar en candidato local sin activar sincronización. Verificar SHA, preview READY, CI, main intacto, no cambios a datos. Informar limitaciones y definir el siguiente paso para restauración/activación.
