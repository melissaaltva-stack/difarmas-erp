# Farmi Local para Windows · piloto 0.2

**Usa únicamente datos ficticios en una sola computadora.** El piloto usa Supabase local con PostgreSQL 17. No tiene conexión con los proyectos de Farmi Testing o Producción. No importes información de la farmacia, respaldos reales ni autorizaciones fiscales. No está habilitado para emitir facturas fiscales.

## Primera instalación

Necesitas Windows con Docker Desktop para contenedores Linux y WSL2, Node.js 22.12 o posterior de la serie 22 y Supabase CLI 2.122.1 disponible como `supabase.exe` en el PATH. Para comprobar las herramientas abre PowerShell y ejecuta cada comando por separado.

```powershell
node --version
npm.cmd --version
docker info
supabase --version
```

Descarga y descomprime la rama `local/farmi-windows` en una carpeta nueva, por ejemplo `FARMI-Piloto`. Si usas Git puedes obtenerla así.

```powershell
git clone --branch local/farmi-windows --single-branch https://github.com/melissaaltva-stack/difarmas-erp.git FARMI-Piloto
```

No reutilices la carpeta del ERP en línea, una copia anterior de FARMI-local ni una carpeta de respaldos. La preparación instala las dependencias de esta copia con npm 11.21.3 y `package-lock.json`. No cambia el npm global.

Antes de iniciar, bloquea el acceso entrante a los puertos de Docker, Supabase y 4175 en el firewall del equipo. Mantén el equipo aislado de redes no confiables. Docker puede publicar servicios en otras interfaces aunque el navegador abra una dirección local.

## Cómo abrir Farmi

Dentro de `FARMI-Piloto`, abre la carpeta `local`. Ejecuta los archivos en el orden indicado.

| Archivo | Cuándo usarlo | Qué esperar |
| --- | --- | --- |
| `PREPARAR_FARMI_LOCAL.cmd` | Primera instalación | Ejecuta las pruebas, prepara el esquema e instala las dependencias. Necesita internet. |
| `INICIAR_FARMI_LOCAL.cmd` | Cada vez que uses Farmi, con Docker Desktop abierto | En el primer arranque descarga imágenes. Espera la dirección de Farmi y deja la ventana abierta. |
| `CREAR_ADMIN_FARMI_LOCAL.cmd` | Una sola vez, con Farmi iniciado | Crea el usuario **admin-local** y muestra la contraseña una sola vez. Guárdala en un lugar seguro. Repetirlo no cambia la cuenta. |
| `DETENER_FARMI_LOCAL.cmd` | Al terminar | Primero cierra la sesión y pulsa Ctrl+C en la ventana de inicio. Luego ejecuta este archivo para detener los servicios conservando los datos. |

Abre [Farmi Local](http://127.0.0.1:4175). Inicia sesión con **admin-local** y la contraseña generada. Comprueba que aparezcan **FARMI LOCAL · PILOTO** y **Sincronizado con la base local**. La opción de prueba sin cuenta guarda solo en el navegador.

Para verificar la instalación registra un cliente de prueba, espera la confirmación de guardado, cierra sesión y detén Farmi. Inicia de nuevo con la misma cuenta y comprueba el cliente en Registros de clientes. No repitas la creación del administrador.

## Si ya preparaste el piloto L01

Con los servicios detenidos, usa la versión actualizada de la misma rama. Si aparece el aviso de plan L01, abre PowerShell en la raíz de esa copia y ejecuta lo siguiente.

```powershell
npm.cmd run local:upgrade-plan
```

Luego repite la preparación y el inicio. Este comando verifica los archivos generados y actualiza únicamente la copia local de la migración del registro de facturas, la configuración de acceso y el manifiesto. No ejecuta SQL, no migra registros y no elimina volúmenes. Rechaza planes desconocidos, enlazados o modificados. Si el primer arranque quedó incompleto, conserva la carpeta y los volúmenes para revisar el error. No borres la base ni ejecutes `db reset`, `stop --no-backup`, `link` o `db push`.

## Diagnóstico y alcance

- Para consultar el estado sin imprimir claves usa `npm.cmd run local:status` en la raíz del proyecto.
- Si Docker apunta a un servidor remoto, selecciona el motor local de Docker Desktop. Si un puerto está ocupado, identifica primero qué aplicación lo usa. El piloto utiliza 4175 para Farmi, 55421 para la API, 55422 para PostgreSQL y 55423 para Studio.
- El plan prepara 43 migraciones en `.farmi-local/supabase`, inicia un inventario vacío y conserva sus huellas SHA-256. El registro público de cuentas está deshabilitado. Las escrituras de inventario requieren sesión y control de revisión. La configuración de CAI queda bloqueada.
- La conservación de datos tras detener Docker no reemplaza un respaldo. Quedan pendientes la recuperación desde una copia independiente, las actualizaciones firmadas, la prueba sin internet y la validación completa de los módulos, periféricos e impresión.
- Este piloto no ofrece acceso por red, sincronización con la nube, gestión web de usuarios, tienda en línea ni IA. No publicar esta rama en Vercel ni fusionarla con la versión de operación.
