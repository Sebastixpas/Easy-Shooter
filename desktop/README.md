# WARPATH para Windows y Linux

Cliente Electron instalable. Empaqueta el lanzador, el menú, el juego Three.js y sus recursos en el protocolo local `warpath://client`. Se conecta a `https://sebastixpasdev.prod.page` para verificar la versión, gestionar cuentas, consultar salas y jugar por WebSocket. Cambios al cliente requieren distribuir una nueva compilación. No hay juego sin conexión.

## Desarrollo y distribución

Requiere Node.js 22 o superior y npm. Desde este directorio:

```sh
npm ci
npm test
npm start
npm run dist:win     # instalador Windows x64
npm run dist:linux   # AppImage Linux x64
```

En Linux, concede permiso de ejecución al AppImage (`chmod +x WARPATH-*.AppImage`) y ábrelo. Necesita acceso a Internet; si falta FUSE, prueba `./WARPATH-*.AppImage --appimage-extract-and-run`.

El último comando intenta generar un instalador NSIS x64 en `dist/`. En Windows es el entorno recomendado; para compilar desde Linux electron-builder puede necesitar Wine y acceso a sus binarios descargables. El artefacto no está firmado digitalmente ni incluye actualización automática: Windows SmartScreen puede advertir al ejecutarlo. Para distribuirlo de forma confiable se requiere firma de código de Windows y un proceso de publicación propio. No publiques este cliente sin validar instalador, inicio de sesión, controles de ratón, pantalla completa y partida real en Windows.

El icono incluido procede de `public/app/icons/icon-512.png`. Las dependencias y el instalador se mantienen en `desktop/`; no instala dependencias del servidor.

## Límites de seguridad y coordinación con backend

La ventana solo permite navegar al origen HTTPS configurado. Abre únicamente el enlace conocido al repositorio en el navegador del sistema; rechaza otras ventanas, redirecciones fuera del origen y descargas. Desactiva Node en el contenido, activa aislamiento de contexto y sandbox, no expone APIs ni secretos por preload, y rechaza permisos salvo los de pantalla completa y bloqueo del puntero para el juego. Esto reduce superficie de ataque, pero el contenido remoto y los recursos que este cargue siguen siendo código web y deben mantenerse seguros. Verifica CSP y dependencias del sitio; no se han restringido las solicitudes de red de la página para no romper el juego. Las credenciales y sesiones siguen siendo gestionadas por el servidor y Chromium.

**Esto no impide que alguien use la web o imite este cliente.** No se ha integrado ningún control de acceso firmado: el repositorio no define un contrato ni credenciales con el backend. Un secreto compartido, cabecera fija, User-Agent, clave incluida en el ejecutable o una firma generada con una clave extraíble del cliente no acreditan que sea una app genuina. El backend debe definir y aplicar un protocolo verificable, con autenticación de usuario, autorización de corta duración y protección contra reutilización, y aplicarlo también a los recursos, API y handshake WebSocket según su política. Si el objetivo es bloquear navegadores comunes o clientes modificados, requiere además una estrategia de atestación/gestión de dispositivo y aceptación explícita de sus límites; ningún cliente distribuido garantiza exclusividad por sí solo. Coordinar el protocolo, la provisión y rotación de credenciales y el tratamiento de sesiones antes de habilitarlo. Una vez que el servidor lo exija, este cliente sin integración será rechazado.

## Recuperación

Ante fallo de carga principal aparece un diálogo para reintentar o cerrar. Los errores de autenticación, desconexión de la partida y recuperación de sesión dependen de la aplicación remota. Si se necesita un proveedor de login externo, hay que diseñar y aprobar su flujo: actualmente la navegación externa se bloquea por defecto.

## Partida local y en red (sin internet, sin progreso)

Desde el lanzador, **Jugar sin conexión** abre el menú local:

- **Crear partida:** eliges mapa, tipo de partida, nivel de los bots (Fácil, Normal, Difícil, Experto), bots por equipo, máximo de jugadores y puerto. El servidor corre dentro de la app y no usa ninguna base de datos.
- **Unirme a otra:** escribes la dirección que muestra quien creó la partida (por ejemplo `192.168.1.20:3000`). Solo se aceptan este equipo y redes privadas (192.168.x.x, 10.x.x.x, 172.16-31.x.x); nunca internet abierto.
- No hay cuenta, nivel, experiencia ni desbloqueos en estas partidas. Se juega con el equipo inicial.
- Para que otros entren, deben estar en la misma red y el cortafuegos del sistema debe permitir el puerto elegido.

El servidor empaquetado vive en `desktop/server-bundle/` (generado por `npm run bundle`). `ws` viaja en `vendor/` porque electron-builder descarta cualquier carpeta `node_modules`.
