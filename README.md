# WARPATH · Total Dominion

![WARPATH](public/assets/warpath-logo.webp)

Shooter militar multijugador por equipos con identidad propia, inspirado en la profundidad jugable de los shooters de guerra combinada. Se juega con **clientes descargables** (Linux AppImage hoy; Windows y Android en revisión) que se conectan a los servidores; el portal web solo ofrece descargas, cuentas, comunidad y estado de los servidores.

- **5 mapas** (Colinas del Valle, Dunas de Sirocco, Paso Nevado, Distrito Cero —ciudad—, Puerto Industrial), cada uno con **4 variantes de tamaño**.
- **4 modos**: Conquista pequeña (3 banderas), Conquista grande (5 banderas, muchos vehículos), Dominación (zona compacta, captura rápida, sin vehículos) y Combate por equipos (sin banderas, 75 bajas).
- **Portada web** con servidores en vivo y los **perfiles públicos de todos los jugadores** registrados (búsqueda, ranking, estadísticas). Registro por **correo electrónico**.
- **Cuentas, nivel y rangos** estilo Battlefield: XP por partida, 100 niveles, armas/accesorios/vehículos que se desbloquean al subir, loadouts guardados y ranking. Base de datos SQLite.
- **Salas**: cada sala es una partida independiente que rota de mapa al terminar la ronda.
- **2 equipos** (EE.UU. contra RUSIA) con **bots** que rellenan los huecos: capturan banderas, se cubren, disparan, y los ingenieros lanzan cohetes a los vehículos.
- **4 clases**: Asalto (botiquín), Ingeniero (lanzacohetes RL-7), Apoyo (caja de munición), Reconocimiento (baliza para reaparecer).
- **10 armas** más el lanzacohetes y la ametralladora montada: 2 fusiles de asalto, carabina, subfusil, ametralladora ligera, escopeta, tirador designado, francotirador, pistola y revólver.
- **Accesorios**: 5 miras (hierro, punto rojo, holográfica, ACOG 4x, 8x), 4 opciones de cañón (silenciador, compensador, cañón pesado) y 4 empuñaduras. Cada una cambia el retroceso, la dispersión, el alcance o el daño.
- **Vehículos** (según el modo): hasta 2 tanques y 3 jeeps por equipo, con 2 asientos (conductor y ametrallador). El tanque tiene cañón con recarga. Se puede atropellar, los vehículos se reparan solos y reaparecen a los 25 s de ser destruidos.
- Daño con caída por distancia, disparos a la cabeza, granadas, explosiones con daño en área, regeneración de vida, protección al aparecer, enemigos marcados en el minimapa cuando disparan, killfeed, marcador, chat.
- El **servidor tiene la autoridad**: valida movimiento, cadencia, línea de visión de cada impacto, munición de explosivos, capturas y tickets.
- Gráficos low-poly con 3 niveles de calidad. En "Baja" corre en celulares modestos.

## Requisitos
- **Node.js 22.13 o superior** (usa el SQLite integrado, no hay que instalar nada más)

## Jugar en tu PC / red local
```bash
npm install
npm start
```
Abre `http://localhost:3000` para ver la portada o `http://localhost:3000/app/` para abrir la aplicación. En producción está disponible en `https://sebastixpasdev.prod.page/app/`. La aplicación y el juego necesitan conexión con el servidor; la URL del servidor es el mismo origen desde el que se abre la app.

**Clientes:** `desktop/` (Electron: Linux AppImage / Windows NSIS, con menú y juego empaquetados y comprobación de versión obligatoria) y `android-app/` (WebView que carga el cliente remoto; aún sin paquete local). Consulta sus README para compilar.

**En red local:** desde el celular abre `http://IP-DE-TU-PC:3000/app/`. La instalación y el service worker normalmente requieren HTTPS (o localhost); usa la URL pública HTTPS para instalarla.

## Configuración (variables de entorno)
| Variable | Por defecto | Qué hace |
|---|---|---|
| `PORT` | 3000 | Puerto HTTP/WebSocket |
| `BOTS` | según el modo | Bots por equipo (se quita uno por cada humano de ese equipo). `0` = sin bots |
| `BOT_SKILL` | 0.8 | Puntería de los bots (0.3 fácil … 1.2 difícil) |
| `MAX_PLAYERS` | según el modo | Máximo de jugadores humanos por sala |
| `DB_PATH` | `data/easy-shooter.db` | Archivo de la base de datos de cuentas |
| `GUEST_UNLOCK_ALL` | 0 | `1` = los invitados tienen todo desbloqueado |

Ejemplo: `BOTS=10 BOT_SKILL=1 npm start` (en Windows PowerShell: `$env:BOTS=10; npm start`).

## Ponerlo en internet (servidor)
El juego es **un solo proceso Node** que sirve la página y el WebSocket por el mismo puerto, así que cualquier hosting que acepte Node con WebSockets sirve.

### Opción A: VPS (Ubuntu)
```bash
# en el servidor
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
git clone https://github.com/Sebastixpas/WARPATH.git && cd WARPATH
npm install --omit=dev
sudo npm i -g pm2
pm2 start server/index.js --name easy-shooter
pm2 save && pm2 startup
```
Abre el puerto 3000 en el firewall (`sudo ufw allow 3000`) y juega en `http://IP-DEL-VPS:3000`.

**Con dominio y HTTPS (recomendado):** usa Nginx como proxy. El cliente cambia solo a `wss://` cuando la página va por https.
```nginx
server {
  server_name juego.tudominio.com;
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_read_timeout 3600s;
  }
}
```
Luego ejecuta `sudo certbot --nginx -d juego.tudominio.com`.

### Opción B: Docker
```bash
docker build -t easy-shooter .
docker run -d -p 3000:8080 -v easy-shooter-data:/app/data --restart unless-stopped easy-shooter
```

### Opción C: hosting tipo PaaS (Render, Railway, Fly.io…)
Crea un "Web Service" de Node (versión 22 o superior) con build `npm install` y start `npm start`. El servidor ya lee `PORT` de la plataforma.

**Importante:** la base de datos es un archivo SQLite. Añade un **disco persistente** (Render: *Disks*, Railway/Fly: *Volume*) montado en `/app/data`, o las cuentas se borrarán en cada despliegue. La ruta se cambia con `DB_PATH`.

`/status` devuelve en JSON cuántos jugadores hay, los tickets y las banderas.

## Controles
**PC:** WASD moverse · ratón apuntar · clic izquierdo disparar · clic derecho apuntar con mira · Shift correr · C agacharse · Espacio saltar (en el jeep es el claxon) · R recargar · Q, rueda, 1 o 2 cambiar de arma · 3 o F lanzacohetes (ingeniero) · F usar el equipo de clase · G granada · E subir o bajar del vehículo · X cambiar de asiento · Tab marcador · Enter chat · Esc pausa.

**Celular:** joystick a la izquierda (aparece donde toques; empújalo al máximo hacia arriba para correr) · desliza en la mitad derecha para mirar · el botón de disparo grande también sirve para mirar mientras disparas · botones de mira, recargar, saltar, agacharse, granada, equipo, cambiar arma, subir/bajar y asiento. Arriba a la derecha están el marcador y la pausa.

## Estructura del código
```
server/index.js    Servidor HTTP (web + API) y WebSocket
server/rooms.js    Salas: cada una con su modo y rotación de mapas
server/game.js     Lógica de la partida (autoritativa): banderas, tickets, daño, vehículos, XP
server/bots.js     Inteligencia de los bots
server/api.js      API REST de cuentas, perfil, catálogo, loadouts, ranking y servidores
server/db/         Base de datos SQLite: esquema, catálogo de armas/accesorios/vehículos, auth, progresión
shared/            Código común a cliente y servidor
  constants.js     Velocidades, tiempos
  weapons.js       Armas, accesorios, clases, vehículos, proyectiles  ← aquí se ajusta el balance
  progression.js   Curva de XP, rangos y qué se desbloquea en cada nivel
  maps.js          Los 5 mapas: tema visual, terreno y banderas de cada variante
  modes.js         Los 4 modos de juego
  world.js         Generador de mundo, colisiones y raycasts
public/index.html  Portada: servidores, perfiles de jugadores, registro/inicio de sesión (site.js, site.css)
public/play.html   El juego (Three.js)
public/js/         Cliente del juego
test/              Pruebas (npm test)
docs/SERVER.md     Esquema de la base de datos y endpoints de la API
```

### Añadir un arma
1. Agrégala en `shared/weapons.js`, dentro de `WEAPONS` (copia una parecida y cambia los valores).
2. Ponla en la lista `primaries` de una clase en `CLASSES`.
3. Elige un `model` de los que ya existen (`ar`, `carbine`, `smg`, `lmg`, `shotgun`, `dmr`, `sniper`, `pistol`, `revolver`) o crea uno nuevo en `public/js/models.js`, dentro de `makeGun`.

### Añadir un mapa o un modo
- **Mapa**: agrega una entrada en `shared/maps.js` (semilla, forma del terreno, colores, cantidad de edificios/árboles y posición de banderas por variante) y ponlo en `MAP_ORDER`. El generador está en `shared/world.js` (`style`: `town`, `urban` o `port`).
- **Modo**: agrégalo en `shared/modes.js` (variante de mapa, tickets, vehículos, velocidad de captura) y úsalo en una sala de `server/rooms.js`.

## Ideas para siguientes versiones
Helicópteros, escuadras con aparición sobre un compañero, modo Asalto, destrucción de edificios y compensación de lag en los impactos. La app actual es una PWA instalable; los instaladores nativos y su publicación en tiendas requieren trabajo adicional.


## Contribuir
Este proyecto es **público y abierto**: cualquiera puede mejorarlo. Lee [CONTRIBUTING.md](CONTRIBUTING.md), haz un fork y abre un Pull Request. Licencia [MIT](LICENSE).
