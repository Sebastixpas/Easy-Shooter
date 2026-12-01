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
| `DB_PATH` | `data/easy-shooter.db` | Ruta del archivo SQLite (se crea el directorio). `:memory:` para tests. En Docker: `/app/data/easy-shooter.db` (volumen `/app/data`). |
| `GUEST_UNLOCK_ALL` | _(vacío)_ | Con `1`, los invitados (sin cuenta) tienen todo desbloqueado. Si no, solo el kit inicial (nivel 1). |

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
