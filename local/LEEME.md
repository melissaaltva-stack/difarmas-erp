# Farmi Testing completo · instalación Docker local independiente

Base de código de la interfaz: Testing `91f17b541dd52a9e6b4dc5b6486bd8e0a21eca00`. No es la interfaz reducida del piloto Native. Mantiene los módulos, assets, fuentes, estilos, navegación, lógica de interfaz, impresión y stock de Testing. Se adapta exclusivamente la conexión local y los controles de disponibilidad de módulos.

Servidor: Supabase local con PostgreSQL 17, Auth, PostgREST y Studio. Plan de 116 pasos: dos bases previas, 111 migraciones aplicadas en Testing, inicialización de inventario vacío, activación de inventario compartido y configuración local. Las 36 revisiones que no coincidían con el repositorio se reconciliaron por huella y código de esquema, sin exportar filas comerciales ni usuarios. Caja obligatoria activa. Se conserva el bloqueo de CAI local hasta validación y autorización fiscal. No hay conexión a producción o Testing. Las funciones de correo directo, IA, tienda pública, Turnstile, firma de QZ necesitan configuración y conectividad externas; no se simula un envío exitoso. El sistema mantiene sus pantallas y rutas locales, y las integraciones no configuradas informan su estado. El historial previo está vacío hasta que se autorice importar una copia restaurable.

## Preparar en Windows 11/10

- Docker Desktop ejecutándose con contenedores Linux (WSL2), Node 22, Git, y Supabase CLI 2.122.1 en PATH. La primera descarga necesita conexión; luego el ERP local funciona con el motor Docker activo y sus imágenes almacenadas.
- Debe mantenerse aislado de redes no confiables. Puertos de este entorno: interfaz 4180 (loopback), API 57421, DB 57422, Studio 57423, correo local 57424, shadow 57420. El perfil Docker de Supabase CLI puede publicar servicios en interfaces de red: **verificar firewall Windows y accesibilidad desde otro equipo, bloquear acceso entrante a estos puertos antes de usar datos reales**. No habilitar port forwarding ni acceso público.
- Nunca reutilizar una carpeta de Native, el antiguo piloto local, ni Testing web. No ejecutar `db reset`, `db push`, `link`, `stop --no-backup`, ni eliminar volúmenes.
- En la revisión exacta aprobada por CI, ejecutar `local/PREPARAR_FARMI_LOCAL.cmd` una sola vez. Con Docker abierto, `local/INICIAR_FARMI_LOCAL.cmd`. Mantener la ventana abierta.
- En otra ventana, `local/CREAR_ADMIN_FARMI_LOCAL.cmd` una sola vez. Guardar privadamente la contraseña generada; no compartirla. Abrir http://127.0.0.1:4180 e iniciar sesión con `admin-local`. Se comienza con inventario vacío.
- Cerrar la sesión y el servidor web con Ctrl+C; luego `local/DETENER_FARMI_LOCAL.cmd`, que conserva la base. Para reabrir, usar el archivo de inicio. Docker debe permanecer activo durante uso.
- Antes de datos reales, comprobar apertura y cierre de caja, compra, venta de prueba, reimpresión, usuarios/permisos, lotes, respaldo y restauración en entorno separado. Hacer copia verificable independiente de cualquier base a importar. La revisión en CI no sustituye aceptación local ni autorización tributaria.

## Evidencia previa a instalación

Pruebas de utilidades local HTTP, validación de URL/manifest, build y verificación de diseño. Ensayo del orden de 116 pasos en PostgreSQL WASM aislado con Auth sintético y extensión cron simulada: 41 tablas, 175 funciones Farmi (incluye guardia local adicional), caja activa. CI con Supabase real en Docker pendiente: autenticación, registro público bloqueado, persistencia de cliente tras reinicio, sucursales y caja, navegador exacto. No ejecutar contra datos reales hasta resultado CI y validación del equipo.
