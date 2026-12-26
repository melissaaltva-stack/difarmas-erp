# Farmi: tres imágenes aprobadas (solo Testing)

Melissa aprobó A Petróleo ejecutivo como tema claro principal, C Oscuro profesional como nocturno y B Claro minimalista como alternativa. Conservar todos los módulos, permisos, registros, lógica, impresión, tamaños de tablas y opciones personales. Base validada fd9bcec (746 unitarias; navegador general 176/20 omitidas y cinco precios adicionales; los cinco workflows correctos).

1. En `personalPreferences.ts`, normalizar la preferencia de variante clara (`petroleum`/ `minimal`), default petróleo; conservar formato export v1 y cuentas anteriores. Probar round-trip y aislamiento.
2. En Apariencia, selector Claro A, Oscuro C y Claro B. El interruptor de noche vuelve a la variante clara elegida; no modificar su semántica. Aplicar `data-farmi-palette` en la app para no afectar la pantalla de login ni impresión.
3. Capa CSS compartida de las paletas, encabezado, barra de pestañas, icono Farmi existente, Dashboard y alertas; respetar geometría y contraste de controles, tablas y ventanas incluso móvil y modos de menú.
4. Validar los tres temas, recarga, alternancia nocturna, navegación, menú lateral y móvil, sin escrituras comerciales. Compilar, unitarias, contrato de diseño, Chromium y CI. Solo rama feat/qa-farmi-81-revalidation después de pruebas. Producción main intacta.
