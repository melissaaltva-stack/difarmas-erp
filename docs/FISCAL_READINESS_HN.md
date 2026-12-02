# FARMI — Auditoría fiscal Honduras

Estado: control interno de facturación, no autorización fiscal. No se han cambiado datos de DIFARMÁS, precios, inventario ni documentos históricos.

## Fuentes oficiales
- SAR: https://www.sar.gob.hn/facturacion/
- Reglamento Acuerdo 481-2017 y reformas: https://www.sar.gob.hn/download-category/leyes-de-facturacion/
- Preguntas frecuentes ISV: https://www.sar.gob.hn/faqs/
- Oficina Virtual, validador fiscal: https://oficinavirtual.sar.gob.hn/

## Controles de esta fase
- Se exige fecha límite válida y no vencida, formato de CAI y RTN emisor de 14 dígitos cuando se usa numeración POS con CAI configurado.
- El control se ejecuta en cliente y en el candidato central del servidor, con fecha de Honduras.
- Los formatos POS y estándar deben mostrar una advertencia fija de documento interno. La configuración no es prueba de autorización.
- No se cambia el correlativo histórico ni se certifica el esquema actual de numeración.

## Bloqueantes para emitir documentos fiscales oficiales
1. Confirmar con el contador y el SAR el RTN, CAI real, modalidad de emisión, establecimiento, punto de emisión, tipo de documento, rango y fecha límite. Validar externamente el comprobante.
2. Conciliar la numeración de documentos internos vs. fiscales, incluidos correlativos históricos y rangos por establecimiento/punto de emisión; no renumerar registros emitidos.
3. Diseñar una autorización fiscal empresarial versionada y conservar en cada documento su configuración al emitir, sin usar datos actuales para reimpresiones históricas.
4. Revisar clasificación legal de cada producto farmacéutico o no farmacéutico, tarifas, bases imponibles, exentos/exonerados y descuentos efectivos. No alterar ISV del catálogo sin respaldo.
5. Validar requisitos completos de impresión, emisión, copias, anulaciones y notas de crédito/débito con autorización y referencia al documento original. Los ajustes comerciales internos no sustituyen estos documentos.
6. Verificar declaraciones y conciliación con contabilidad y registros fiscales. Aprobación del contador y pruebas de impresión antes de producción.
