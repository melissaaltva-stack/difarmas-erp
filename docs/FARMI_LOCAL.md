# Farmi Local — piloto Windows 0.1

**Solo pruebas con información ficticia.** No instalar como servidor comercial, no exponer a LAN/internet, no utilizar CAI real, no importar respaldos de DIFARMÁS. Supabase CLI es una pila de desarrollo, no un servicio endurecido de producción. Esta rama no se fusiona ni despliega en Vercel. No utiliza los proyectos de nube.

## Primera instalación (requiere internet)

1. Instalar Git, Node.js 22 LTS (22.12 o superior), Docker Desktop con WSL2 y Supabase CLI 2.122.1 con PostgreSQL 17 (verificar git --version, node --version, docker info y supabase --version).
2. Clonar una carpeta independiente, nunca reutilizar la carpeta del ERP Online:

```powershell
git clone --branch local/farmi-windows --single-branch https://github.com/melissaaltva-stack/difarmas-erp.git FARMI-Local
cd FARMI-Local
npm run local:install
npm run local:test
npm run local:prepare
```

La instalación del piloto usa npm 11.21.3 con las versiones de package-lock.json y reinstala solo las dependencias en node_modules de esta copia. No cambia la instalación global de npm.

3. Mantener el equipo aislado de redes no confiables y bloquear en firewall el acceso entrante a puertos Docker/Supabase y 4175. No autorizar redes públicas. La CLI puede publicar puertos en otras interfaces; localhost en el navegador no protege por sí solo todos los servicios.
4. Abrir Docker Desktop, ejecutar npm run local:start (o local/INICIAR_FARMI_LOCAL.cmd). Primera vez descarga imágenes. Mantener consola abierta.
5. Con servicios iniciados, ejecutar en otra consola npm run local:admin (o local/CREAR_ADMIN_FARMI_LOCAL.cmd). Crea admin-local en Auth local con contraseña aleatoria mostrada una vez. Guardar de forma segura. No sobrescribe cuentas.
6. Abrir http://127.0.0.1:4175 e iniciar sesión. API http://127.0.0.1:55421; Studio http://127.0.0.1:55423. No compartir servicios por red.
7. Detener frontend con Ctrl+C y ejecutar npm run local:stop. No usar db reset, stop --no-backup, link, db push ni comandos remotos. Las siguientes ejecuciones reutilizan las dependencias e imágenes instaladas; validar desconexión de internet antes de usar.

## Separación y actualización

El script genera .farmi-local/supabase/ con un plan cerrado de esquema, SHA-256 e inventario inicial vacío. No copia los fixtures de usuarios/ventas ni instala runtime fiscal. Incluye la definición de consolidación sin datos. Revoca acceso directo a erp_state y usa RPC compartido. Impide configurar CAI. No sincroniza con nube. Algunas funciones optimizadas faltantes usarán fallback a snapshot compartido; su paridad queda pendiente. Si cambia un archivo del plan, se bloquea el inicio en lugar de migrar o borrar datos. Conservar volúmenes de Docker y .farmi-local. No borrar la carpeta para reparar errores.

## Límites

No incluye instalador firmado, actualizador, respaldo integral/recuperación verificada, sincronización, API de administración web, IA, tienda en línea, impresión directa certificada ni acceso multi-PC. Las funciones dependientes de servicios en nube o API Vercel deben adaptarse/deshabilitarse. CI prueba esquema y código de aislamiento, no instalación real de Auth/Docker Windows. Para operar la farmacia: pila Supabase autoalojada endurecida, credenciales nuevas, HTTPS LAN, respaldos cifrados fuera del servidor, restauración probada y actualizaciones firmadas con migraciones no destructivas y rollback. No usar stack de desarrollo con información real.
