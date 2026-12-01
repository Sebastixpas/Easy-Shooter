# LÍNEA DE FUEGO

Shooter multijugador estilo Battlefield 4 para **navegador**: se juega en **PC y celular** desde un link, sin instalar nada.

- **Modo Dominación**: 3 banderas (A, B, C), 300 tickets por equipo. Si un equipo tiene la mayoría de banderas, al otro se le descuentan tickets, y cada muerte resta 1.
- **2 equipos** (EE.UU. contra RUSIA) con **bots** que rellenan los huecos: capturan banderas, se cubren, disparan, y los ingenieros lanzan cohetes a los vehículos.
- **4 clases**: Asalto (botiquín), Ingeniero (lanzacohetes RL-7), Apoyo (caja de munición), Reconocimiento (baliza para reaparecer).
- **10 armas** más el lanzacohetes y la ametralladora montada: 2 fusiles de asalto, carabina, subfusil, ametralladora ligera, escopeta, tirador designado, francotirador, pistola y revólver.
- **Accesorios**: 5 miras (hierro, punto rojo, holográfica, ACOG 4x, 8x), 4 opciones de cañón (silenciador, compensador, cañón pesado) y 4 empuñaduras. Cada una cambia el retroceso, la dispersión, el alcance o el daño.
- **Vehículos**: 1 tanque y 2 jeeps por equipo, con 2 asientos (conductor y ametrallador). El tanque tiene cañón con recarga. Se puede atropellar, los vehículos se reparan solos y reaparecen a los 25 s de ser destruidos.
- Daño con caída por distancia, disparos a la cabeza, granadas, explosiones con daño en área, regeneración de vida, protección al aparecer, enemigos marcados en el minimapa cuando disparan, killfeed, marcador, chat.
- El **servidor tiene la autoridad**: valida movimiento, cadencia, línea de visión de cada impacto, munición de explosivos, capturas y tickets.
- Gráficos low-poly con 3 niveles de calidad. En "Baja" corre en celulares modestos.

## Requisitos
- **Node.js 18 o superior**

## Jugar en tu PC / red local
```bash
npm install
npm start
```
Abre `http://localhost:3000`.

**Desde el celular, conectado al mismo WiFi:** busca la IP local de tu PC (`ipconfig` en Windows, `ip a` en Linux/Mac) y abre `http://192.168.X.X:3000` en el navegador del celular. Ponlo en horizontal.

## Configuración (variables de entorno)
| Variable | Por defecto | Qué hace |
|---|---|---|
| `PORT` | 3000 | Puerto HTTP/WebSocket |
| `BOTS` | 8 | Bots por equipo (se quita uno por cada humano de ese equipo). `0` = sin bots |
| `BOT_SKILL` | 0.8 | Puntería de los bots (0.3 fácil … 1.2 difícil) |
| `MAX_PLAYERS` | 32 | Máximo de jugadores humanos |

Ejemplo: `BOTS=10 BOT_SKILL=1 npm start` (en Windows PowerShell: `$env:BOTS=10; npm start`).

## Ponerlo en internet (servidor)
El juego es **un solo proceso Node** que sirve la página y el WebSocket por el mismo puerto, así que cualquier hosting que acepte Node con WebSockets sirve.

### Opción A: VPS (Ubuntu)
```bash
# en el servidor
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
git clone <tu-repo> linea-de-fuego && cd linea-de-fuego   # o sube la carpeta por SFTP
npm install --omit=dev
sudo npm i -g pm2
pm2 start server/index.js --name ldf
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
docker build -t linea-de-fuego .
docker run -d -p 3000:3000 -e BOTS=8 --restart unless-stopped linea-de-fuego
```

### Opción C: hosting tipo PaaS (Render, Railway, Fly.io…)
Crea un "Web Service" de Node con build `npm install` y start `npm start`. El servidor ya lee `PORT` de la plataforma.

`/status` devuelve en JSON cuántos jugadores hay, los tickets y las banderas.

## Controles
**PC:** WASD moverse · ratón apuntar · clic izquierdo disparar · clic derecho apuntar con mira · Shift correr · C agacharse · Espacio saltar (en el jeep es el claxon) · R recargar · Q, rueda, 1 o 2 cambiar de arma · 3 o F lanzacohetes (ingeniero) · F usar el equipo de clase · G granada · E subir o bajar del vehículo · X cambiar de asiento · Tab marcador · Enter chat · Esc pausa.

**Celular:** joystick a la izquierda (aparece donde toques; empújalo al máximo hacia arriba para correr) · desliza en la mitad derecha para mirar · el botón de disparo grande también sirve para mirar mientras disparas · botones de mira, recargar, saltar, agacharse, granada, equipo, cambiar arma, subir/bajar y asiento. Arriba a la derecha están el marcador y la pausa.

## Estructura del código
```
server/index.js    Servidor HTTP y WebSocket
server/game.js     Lógica de la partida (autoritativa): banderas, tickets, daño, vehículos, proyectiles
server/bots.js     Inteligencia de los bots
shared/            Código común a cliente y servidor
  constants.js     Velocidades, tickets, tiempos
  weapons.js       Armas, accesorios, clases, vehículos, proyectiles  ← aquí se ajusta el balance
  world.js         Terreno, mapa procedural, colisiones y raycasts
public/            Cliente (Three.js)
  js/main.js       Bucle del juego, red, movimiento, disparo, vehículos
  js/render.js     Escena, mundo 3D, efectos, arma en primera persona
  js/models.js     Modelos low-poly de soldados, armas y vehículos
  js/hud.js        HUD, minimapa, marcador y menú de despliegue
  js/input.js      Teclado, ratón y controles táctiles
  js/audio.js      Sonidos sintetizados
```

### Añadir un arma
1. Agrégala en `shared/weapons.js`, dentro de `WEAPONS` (copia una parecida y cambia los valores).
2. Ponla en la lista `primaries` de una clase en `CLASSES`.
3. Elige un `model` de los que ya existen (`ar`, `carbine`, `smg`, `lmg`, `shotgun`, `dmr`, `sniper`, `pistol`, `revolver`) o crea uno nuevo en `public/js/models.js`, dentro de `makeGun`.

### Cambiar el mapa
El mapa se genera con una semilla (`MAP_SEED` en `shared/constants.js`) y las posiciones de `FLAGS` y `BASES` en `shared/world.js`. Si cambias la semilla, sale otro reparto de edificios, rocas y árboles.

## Ideas para siguientes versiones
Helicópteros, escuadras con aparición sobre un compañero, más mapas y modos (Conquista, Asalto), destrucción de edificios, progresión y desbloqueos, salas y selección de servidor, compensación de lag en los impactos.


## Contribuir
Este proyecto es **público y abierto**: cualquiera puede mejorarlo. Lee [CONTRIBUTING.md](CONTRIBUTING.md), haz un fork y abre un Pull Request. Licencia [MIT](LICENSE).
