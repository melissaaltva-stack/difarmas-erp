# Farmi Testing — calendario dinámico compartido

Melissa solicitó modernizar todos los campos de fecha, conservando la identidad visual de Farmi A/B/C. Base 9d7f32e READY. Mejorar el selector común sin sustituir los input nativos, sin alterar fechas guardadas, min/max/step, formato ISO, validaciones, handlers, impresión, producción ni datos reales.

1. Modelos puros UTC para mover fechas entre días/meses/años, fin de mes y selector por décadas; pruebas de salto y límites.
2. Tres vistas Días/Meses/Años: cuadrícula de meses y décadas para vencimientos y fechas lejanas, selectores de mes/año conservados, anterior/siguiente contextual y pie Hoy/Limpiar/Cerrar. Sólo seleccionar día/Hoy/Limpiar actualiza input; Escape cancela.
3. Navegación de teclado por calendario (flechas cruzan mes; Inicio/Fin semana, RePág/AvPág mes, Mayús+RePág/AvPág año), un único día en tabulación, foco regresa al campo. Mantener teclado nativo y fallback si no hay Popover API.
4. CSS de pantalla basado en tokens A/B/C, tamaños táctiles y ubicación según viewport visual; probar 1440/390/320, contrastes y límites de fechas. Validación con compra/facturación/ventanas sintéticas, sin escrituras reales. Desplegar sólo Testing tras pruebas.
