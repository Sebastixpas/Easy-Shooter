# Servidor: cuentas, base de datos y progresión

Capa de cuentas estilo Battlefield 4 sobre `node:sqlite` (integrado en Node ≥ 22.13, sin dependencias nativas).

| Archivo | Contenido |
|---|---|
| `shared/progression.js` | Curva de XP, rangos, tabla `UNLOCKS`, `matchXp`. Sin imports de node: sirve al cliente y al servidor. |
| `server/db/database.js` | `openDb(path)`, migraciones versionadas, `transaction()`. |
| `server/db/catalog.js` | Siembra (idempotente) y lectura del catálogo de armas, accesorios, vehículos y clases. |
| `server/db/auth.js` | Registro, login (scrypt), sesiones, límite de intentos. |
| `server/db/progression.js` | Perfil, desbloqueos, loadouts, `recordMatch`, clasificación. |
| `server/db/index.js` | Reexporta todo lo anterior. |
| `server/api.js` | `createApi({ db, getServers })` → `{ handle(req, res, urlPath) }`. |

## Variables de entorno

| Variable | Por defecto | Descripción |
|---|---|---|
| `DB_PATH` | `data/easy-shooter.db` | Ruta del archivo SQLite (se crea el directorio). `:memory:` para tests. En Docker: `/app/data/easy-shooter.db` (volumen `/app/data`). No cambies la ruta ni reemplaces el volumen durante el redespliegue de WARPATH. |
| `GUEST_UNLOCK_ALL` | _(vacío)_ | Con `1`, los invitados (sin cuenta) tienen todo desbloqueado. Si no, solo el kit inicial (nivel 1). |

## Redesplegar en Blitz

1. En el proyecto existente de Blitz, comprueba que el origen sea `Sebastixpas/WARPATH`, rama `main`. Si el cambio de nombre dejó una referencia antigua, actualiza el origen del proyecto existente en vez de crear otro.
2. Conserva el volumen de `/app/data` y la ruta `DB_PATH`. Lanza el redespliegue desde Blitz: el workflow de GitHub requiere un identificador de compilación emitido por Blitz, así que **subir a `main` no confirma un despliegue**.
3. Si el sitio está dormido, abre `https://sebastixpasdev.prod.page/` en el navegador antes de comprobarlo. Verifica que la portada diga **WARPATH**, que `/api/servers` responda y que `/api/client-version?platform=linux-x64` publique `latestVersion: "1.2.1"` y la URL de la AppImage. Si una variable de entorno sobrescribe la versión o la descarga, revisa `LINUX_LATEST_VERSION` y `LINUX_DOWNLOAD_URL`.
4. Mantén `LINUX_MIN_VERSION=1.1.0` mientras pruebas la AppImage nueva. Comprueba con una cuenta de prueba que se pueda iniciar sesión, entrar en una sala y recuperar los ajustes después de guardar. Subir la versión mínima es un paso aparte y no hace falta para publicar la descarga.

## Integración en el servidor

```js
import { openDb, getAccountByToken, getUnlocked, getLoadouts, recordMatch } from './db/index.js';
import { createApi } from './api.js';

const db = openDb();                                   // usa DB_PATH
const api = createApi({ db, getServers: () => [game.status()] });

const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  if (api.handle(req, res, url)) return;               // true = ruta /api/* ya respondida
  // …estáticos…
});
```

Funciones para la partida (todas síncronas; el primer argumento es `db`):

```js
getAccountByToken(db, token)  // -> { id, username, level, xp } | null
getUnlocked(db, accountId|null) // -> { level, weapons:Set, sights:Set, barrels:Set, grips:Set, vehicles:Set }
getLoadouts(db, accountId|null) // -> { assault:{cls,pri,sec,sight,barrel,grip}, engineer, support, recon }
recordMatch(db, accountId, { mapId, modeId, kills, deaths, score, headshots, win, seconds,
                             weaponKills:{ar74:3}, classSeconds:{assault:600} })
  // -> { xpGained, creditsGained, xp, level, prevLevel, levelUp, newUnlocks:[{kind,id,name}], rank, credits }
```

`restrictLoadout(unlocked, loadout)` (en `shared/progression.js`) convierte cualquier loadout recibido por WebSocket en uno válido **y** permitido para ese jugador (lo bloqueado se sustituye por lo básico).

## Esquema

Migraciones en `server/db/database.js` (`schema_version`). Se activan `WAL` (si el archivo no es `:memory:`) y `foreign_keys`.

- `accounts(id, username UNIQUE NOCASE, email UNIQUE NOCASE (puede ser NULL en cuentas antiguas), pass_hash, salt, created_at, last_login)`
- `sessions(token_hash PK, account_id, created_at, expires_at)` — solo se guarda el SHA-256 del token.
- `profiles(account_id PK, xp, level, kills, deaths, headshots, matches, wins, score, play_seconds, credits)`
- `class_stats(account_id, class_id, xp, kills, deaths, seconds)` PK (account_id, class_id)
- `weapon_stats(account_id, weapon_id, kills, headshots, shots, hits, seconds)` PK (account_id, weapon_id)
- `unlocks(account_id, kind, item_id, unlocked_at)` PK (account_id, kind, item_id) — registro histórico (kit inicial al registrarse + lo ganado por nivel). La fuente de verdad de lo permitido es el **nivel** del perfil.
- `loadouts(account_id, class_id, pri, sec, sight, barrel, grip)` PK (account_id, class_id)
- `match_history(id, account_id, map_id, mode_id, kills, deaths, score, xp_gained, win, ended_at)`
- Catálogo (se re-siembra en cada arranque desde `shared/weapons.js` + `shared/progression.js`; **no editar a mano**):
  `catalog_weapons(id, name, type, unlock_level, class_bound, stats JSON)`,
  `catalog_attachments(kind sight|barrel|grip, id, name, unlock_level, stats JSON)`,
  `catalog_vehicles(id, name, unlock_level, stats JSON)`,
  `catalog_classes(id, name, unlock_level, stats JSON)`.

## Progresión

- Niveles 1–100. XP acumulado para alcanzar el nivel `n`: `300·(n-1) + 20·(n-1)(n-2)` (nivel 100 ≈ 223 740 XP).
- XP por partida: `0,5·score` (tope 5000 de score) + `8 XP/min` (tope 30 min) + `500` si gana; mínimo 30 s jugados; tope 4000 XP. Créditos: `xp/10 + kills (máx. 100) + 50 si gana`.
- Rangos: Recluta (1), Soldado (3), Cabo (6), Sargento (10), Sargento Primero (15), Subteniente (20), Teniente (27), Capitán (35), Mayor (45), Teniente Coronel (55), Coronel (65), General de Brigada (80), General de División (90), General (100).
- Desbloqueos (nivel):
  - Armas: ar74 1, cb5 1, lmg249 1, sr338 1, p9 1, smg9 5, ar416 8, r44 10, sg12 12, dmr14 15. `rpg` y `vmg` van ligadas a la clase/vehículo (siempre disponibles).
  - Miras: iron 1, reddot 1, holo 8, acog 14, x8 25. La mira por defecto de cada arma (la primera de su lista) siempre se puede usar: el SR-338 siempre trae la 8x.
  - Cañones: none 1, comp 3, suppressor 18, heavy 30.
  - Empuñaduras: none 1, vertical 6, angled 22, laser 40.
  - Vehículos: jeep 1, tank 3 (de pasajero se puede subir siempre).
  - Las 4 clases están siempre disponibles.

## Seguridad

- Usuario `[A-Za-z0-9_]{3,16}` (único sin distinguir mayúsculas); contraseña 6–72 caracteres.
- Contraseñas: `crypto.scrypt` (N=16384, r=8, p=1) con sal aleatoria de 16 bytes y `timingSafeEqual`. Nunca se devuelven hashes ni sales.
- Token de sesión: 32 bytes aleatorios en hex; en la DB solo su SHA-256; caduca a los 30 días; las caducadas se limpian cada hora.
- Login: máx. 8 fallos / 5 min por IP+usuario (en memoria) → `429` con `Retry-After`.
- Si el servidor va detrás de un proxy inverso, la IP es la del proxy (no se usa `X-Forwarded-For` porque es falsificable).

## API HTTP

JSON, cuerpo máx. 8 KB, CORS abierto (`Access-Control-Allow-Origin: *`; cabeceras `Authorization, Content-Type`). Autenticación: `Authorization: Bearer <token>`. Errores: `{"error": "mensaje en español"}` con el código HTTP adecuado (400, 401, 403, 404, 405, 409, 413, 429, 500).

| Método y ruta | Auth | Descripción |
|---|---|---|
| `POST /api/register` | — | `{username, email, password}` → 201 `{token, account}` (el correo es obligatorio y único) |
| `POST /api/login` | — | `{username, password}` → `{token, account}`; `username` puede ser el usuario **o el correo** |
| `POST /api/logout` | sí | Invalida el token actual |
| `GET /api/players?q=&by=xp\|kills\|score\|wins&limit=&offset=` | — | **Público**: todos los perfiles registrados (paginado, búsqueda por nombre). Nunca incluye correo |
| `GET /api/players/:username` | — | Perfil público de un jugador (stats, clases, armas, últimas partidas, posición) |
| `GET /api/me` | sí | Perfil completo (incluye `email`): nivel, rango, XP al siguiente, stats, clases, armas, últimas partidas |
| `GET /api/catalog` | — | `{weapons, attachments, vehicles, classes}` con `unlock_level` y stats |
| `GET /api/unlocks` | opcional | Desbloqueos de la sesión (`guest:true` si no hay sesión) |
| `GET /api/loadouts` | sí | Loadout de las 4 clases |
| `PUT /api/loadouts/:classId` | sí | Guarda el loadout (`403` si usa objetos bloqueados, `400` si es inválido) |
| `GET /api/leaderboard?by=xp\|kills\|score&limit=20` | — | Clasificación (máx. 100) |
| `GET /api/servers` | — | Lista de servidores (`[]` si no hay `getServers`) |
| `GET /api/health` | — | `{ok: true, time}` |

```bash
BASE=http://localhost:3000

# Registro (guarda el token)
TOKEN=$(curl -s -X POST $BASE/api/register -H 'Content-Type: application/json' \
  -d '{"username":"Pedro_1","email":"pedro@correo.com","password":"secreto"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')

# Login
curl -s -X POST $BASE/api/login -H 'Content-Type: application/json' \
  -d '{"username":"Pedro_1","password":"secreto"}'

# Perfil
curl -s $BASE/api/me -H "Authorization: Bearer $TOKEN"

# Catálogo y desbloqueos
curl -s $BASE/api/catalog
curl -s $BASE/api/unlocks -H "Authorization: Bearer $TOKEN"

# Loadouts
curl -s $BASE/api/loadouts -H "Authorization: Bearer $TOKEN"
curl -s -X PUT $BASE/api/loadouts/assault -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"pri":"ar74","sec":"p9","sight":"reddot","barrel":"none","grip":"none"}'

# Clasificación, servidores, salud
curl -s "$BASE/api/leaderboard?by=kills&limit=10"
curl -s $BASE/api/servers
curl -s $BASE/api/health

# Cerrar sesión
curl -s -X POST $BASE/api/logout -H "Authorization: Bearer $TOKEN"
```

## Tests

`npm test` (usa `node --test`, DB `:memory:`; el aviso `ExperimentalWarning: SQLite` es normal en Node 22).

## Escuadrones, maestría y tanque (mensajes WS y endpoints nuevos)

Todo es autoritativo en el servidor: el cliente solo envía intención. Los mensajes con forma inválida se ignoran en silencio (o devuelven un `*_err`), los campos desconocidos se ignoran y las acciones tienen límite de frecuencia por jugador (en el servidor, no se puede evitar desde el cliente). Los mensajes de bots nunca cuentan.

> Ojo: `p.sq` en `spawn`/`veh`/`exitv`/`corr`/`st` es el **número de secuencia de posición** (anti-latencia), no el escuadrón. El escuadrón va en campos nuevos (`squad`).

### Cliente → servidor

| Mensaje | Campos | Reglas |
|---|---|---|
| `squad_create` | — | Crea un escuadrón en tu equipo y te une como líder. Máx. 8 por equipo. Error si ya estás en uno. |
| `squad_join` | `sq` (entero 1–8) | Te une al escuadrón `sq` **de tu equipo** (máx. 4 miembros). Si estabas en otro, lo abandonas. |
| `squad_leave` | — | Sales. Si eras líder, el siguiente miembro pasa a serlo; sin miembros el escuadrón desaparece. |
| `squad_mark` | `x`, `z` (números finitos dentro del mapa) o `clear:true` | Solo el líder. Un único marcador activo (el nuevo reemplaza al anterior), caduca a los 30 s. Se retransmite solo a su escuadrón. |
| `deploy` con `sp:'squad'` (o `'sq:<idJugador>'`) | resto igual que `deploy` | Aparece junto a un compañero vivo del escuadrón, no en vehículo en movimiento (> 1,5 m/s) y sin enemigos vivos a < 25 m. Si no es posible: aparece en base y recibe `squad_err {r:'spawn_blocked'}`. |
| `ammo` | `type`: `'he'` \| `'ap'` | Solo el conductor del tanque. Cambia de munición (bloquea el cañón 1,5 s). Rechazado si no quedan proyectiles de ese tipo (`tank_err {r:'no_rounds'}`). |
| `aps` | `on` (bool, opcional; sin él alterna) | Activa/desactiva la protección activa. Cualquier ocupante del tanque. |
| `smoke` | — | Lanza humo defensivo (cooldown 20 s, 3 cargas por vida del tanque). Cualquier ocupante. |

Límites de frecuencia: `squad_*` 1 acción/0,5 s; `squad_mark` 1/s; `ammo`, `aps`, `smoke` 1/0,4 s. `proj {k:'shell'}` sigue igual (el servidor usa la munición activa del tanque, por defecto HE → un cliente antiguo funciona sin cambios).

### Servidor → cliente

| Mensaje | Campos |
|---|---|
| `squads` | `{team, l:[{n, name, leader, m:[idsJugador]}]}` — lista completa de escuadrones del equipo; se envía a todo el equipo en cada cambio y al unirse. El líder es `leader` (= `m[0]`). |
| `squad_mark` | `{sq, x, z, by, ttl}` (marcador nuevo, `ttl` s restantes) o `{sq, clear:1}` (borrado/caducado). Solo a miembros del escuadrón. |
| `squad_err` | `{r}`: `in_squad`, `no_free_squad`, `bad_squad`, `squad_full`, `not_leader`, `spawn_blocked`. |
| `spawn` | igual que antes; si apareciste en un compañero añade `at:<idJugador>`. |
| `roster` | cada fila añade un 9.º elemento: `squad` (0 = sin escuadrón). Antes: `[id,name,team,bot,kills,deaths,score,cls]`. |
| `pts` | igual; si hubo bonificación de escuadrón añade `sb` (puntos extra ya incluidos en `n`). |
| `tank` | `{id, ammo, rounds:{he,ap}, aps:{on,ready,charges}, smoke:{ready,charges}}` — estado del tanque para sus ocupantes (al cambiar de munición, disparar, APS o humo). |
| `tank_err` | `{r:'no_rounds'\|'cooldown'\|'no_charges', what?, ammo?, ready?}` |
| `s` (snapshot) | `you` mantiene sus 6 primeros elementos; **solo dentro de un tanque** añade `[6]=munición activa, [7]=[he,ap] proyectiles, [8]=cooldown APS (s), [9]=cargas APS (negativo si está apagado), [10]=cooldown humo (s), [11]=cargas humo`. |
| `result` | añade `mastery:[{weaponId,name,from,to,unlocks:[{level,kind,id,name}]}]` (subidas de maestría de la partida) y `unlocked.mastery` ({arma: nivel}). |
| `ev` `fire` | añade `a:'he'\|'ap'` si es un disparo de cañón. |
| `ev` `ex` | añade `a:'ap'` en explosiones de sabot (sin área). |
| `ev` `aps` | `{e:'aps', v:idVehículo, k:'rpg'\|'shell', p:[x,y,z]}` — un proyectil fue interceptado. |
| `ev` `smk` | `{e:'smk', id, v:idVehículo, p:[x,y,z], r:radio, d:segundos}` — nube de humo. |

### Reglas de tanque (`shared/weapons.js`: `TANK_AMMO`, `TANK_APS`, `TANK_SMOKE`)

- **HE** (por defecto): 24 proyectiles, 300 de daño directo a vehículos, área de 5,5 m, recarga 3,6 s. El APS puede interceptarla.
- **AP/sabot**: 10 proyectiles, 520 de daño directo a vehículos, **sin daño de área** (solo el objetivo impactado), más rápida, recarga 4,4 s. El APS no la intercepta.
- Munición limitada por vida del tanque (se repone al reaparecer, 25 s tras destruirse). Si se agota el tipo activo se pasa al otro; sin munición, `tank_err`.
- **APS**: intercepta un cohete (`rpg`) o proyectil HE enemigo que se acerca a < 16 m; cooldown 12 s, 4 cargas por vida; requiere tripulación y estar activado. No intercepta AP, granadas ni fuego de armas.
- **Humo**: nube de 9 m durante 14 s; desde más de 35 m los disparos (`shot`) y los bots no pueden alcanzar lo que hay dentro.

### Escuadrón: bonificación

+10 % de los puntos (→ XP) en cada acción puntuable (bajas, banderas, curas, destrucción de vehículos) si hay un compañero vivo a ≤ 35 m; tope de 500 puntos extra por partida.

### Maestría (`shared/progression.js`)

- Arma: nivel 1–10, puntos = bajas + bajas a la cabeza (`MASTERY_POINTS`: 0, 10, 25, 50, 90, 140, 210, 300, 420, 600). Sin pago: solo juego.
- Accesorios por maestría **de esa arma** (además del nivel global): vertical 2, comp 3, holo 4, acog 6, suppressor 7, angled 8, heavy 9, laser 10 (si el arma admite el accesorio). `saveLoadout`, `PUT /api/loadouts/:classId` y `deploy` los validan (403 / sustitución) con `getUnlocked(...).mastery`.
- Vehículo: XP por partida = 40·bajas + 2 por cada 30 s de uso real + 1 por cada 50 de daño (`vehicleXp`), niveles 1–10 (`VEHICLE_MASTERY_XP`). Tabla `vehicle_stats(account_id, vehicle_id, kills, seconds, damage, xp)` (migración 5). Se registra al terminar la partida o al salir; el tiempo solo cuenta si el vehículo se mueve o el ocupante dispara.
- Las estadísticas por arma (`kills`, `headshots`, `shots`, `hits`, `seconds`) se guardan en `weapon_stats` al finalizar la partida.

### `GET /api/mastery` (Bearer)

```json
{
  "weapons": [{ "weaponId": "ar74", "name": "AR-74", "kills": 12, "headshots": 3, "shots": 100, "hits": 40, "seconds": 200,
                "accuracy": 0.4, "points": 15, "level": 2, "maxLevel": 10, "nextAt": 25,
                "unlocks": [{ "level": 2, "kind": "grip", "id": "vertical", "name": "Empuñadura vertical", "unlocked": true }] }],
  "vehicles": [{ "vehicleId": "tank", "name": "Tanque", "kills": 3, "seconds": 120, "damage": 900, "xp": 236, "level": 1, "maxLevel": 10, "nextAt": 300 }]
}
```

`nextAt` = puntos (armas) o XP (vehículos) totales para el siguiente nivel (`null` al máximo).

### No implementado

Helicópteros, aviones y barcos: no hay modelos ni física en el cliente.
