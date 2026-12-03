// Servidor HTTP (web + API de cuentas) + WebSocket (partidas online en salas)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { openDb } from './db/index.js';
import { createApi } from './api.js';
import { RoomManager } from './rooms.js';
import { clientVersionPolicy, compareVersions } from './client-version.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// En la app de escritorio ws viaja en vendor/ (electron-builder descarta cualquier carpeta node_modules).
const vendoredWs = path.resolve(__dirname, '../vendor/ws/wrapper.mjs');
const { WebSocketServer } = await import(fs.existsSync(vendoredWs) ? pathToFileURL(vendoredWs).href : 'ws');
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT) || 3000;
// Variables opcionales: vacías o inválidas = valor por defecto (algunos hostings guardan "" en vez de borrarlas)
const envNum = (name) => {
  const v = process.env[name];
  if (v === undefined || String(v).trim() === '') return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};
const BOTS = envNum('BOTS');                 // por defecto: según el modo
const SKILL = envNum('BOT_SKILL') ?? 0.8;
const MAX_PLAYERS = envNum('MAX_PLAYERS') || undefined; // por defecto: según el modo

const STATIC = [
  ['/lib/', path.join(ROOT, 'node_modules/three/build')],
  ['/addons/', path.join(ROOT, 'node_modules/three/examples/jsm')],
  ['/shared/', path.join(ROOT, 'shared')],
  ['/', path.join(ROOT, 'public')],
];
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
};


// Crea el servidor HTTP + WebSocket. Sin opciones usa la base de datos real y las salas públicas.
// Modo local (opts.local): sin cuentas ni progreso, una sola sala configurable.
export function createWarpathServer(opts = {}) {
  const local = opts.local || null;
  const db = local ? null : openDb();
  const rooms = new RoomManager(local
    ? { db: null, botsPerTeam: local.botsPerTeam, botSkill: local.botSkill, maxHumans: local.maxHumans, configs: [local.room] }
    : { db, botsPerTeam: BOTS, botSkill: SKILL, maxHumans: MAX_PLAYERS });
  const api = createApi({ db: db || openDb(':memory:'), getServers: () => rooms.list() });

  const server = http.createServer((req, res) => {
    let url;
    try { url = decodeURIComponent(req.url.split('?')[0]); } catch { res.writeHead(400); return res.end(); }
    if (api.handle(req, res, url)) return;
    if (url === '/status') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ salas: rooms.list(), humanos: rooms.totalHumans() }));
    }
    if (url.endsWith('/')) url += 'index.html';   // / y /app/ sirven su index.html
    for (const [prefix, dir] of STATIC) {
      if (!url.startsWith(prefix)) continue;
      const file = path.normalize(path.join(dir, url.slice(prefix.length)));
      if (!file.startsWith(dir)) { res.writeHead(403); return res.end(); }
      fs.stat(file, (err, st) => {
        if (err || !st.isFile()) { res.writeHead(404); return res.end('No encontrado'); }
        res.writeHead(200, {
          'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
          'Content-Length': st.size,
          'Cache-Control': (prefix === '/lib/' || prefix === '/addons/') ? 'public, max-age=86400' : 'no-cache',
          ...(file.endsWith('.js') && path.basename(file) === 'sw.js' ? { 'Service-Worker-Allowed': '/app/' } : {}),
        });
        fs.createReadStream(file).pipe(res);
      });
      return;
    }
    res.writeHead(404); res.end();
  });

  const wss = new WebSocketServer({ server, maxPayload: 32 * 1024 });
  wss.on('connection', (ws, req) => {
    const query = new URL(req.url || '/', 'http://localhost').searchParams;
    const roomId = query.get('room');
    const clientVersion = query.get('clientVersion');
    if (clientVersion !== null || process.env.REQUIRE_CLIENT_VERSION === '1') {
      const comparison = compareVersions(clientVersion, clientVersionPolicy().minimumVersion);
      if (comparison === null || comparison < 0) {
        ws.on('error', () => {});
        return ws.close(4406, 'Actualización requerida');
      }
    }
    const game = (roomId && rooms.get(roomId)) || rooms.default();
    if (game.full()) {
      ws.send(JSON.stringify({ t: 'full' }));
      return ws.close();
    }
    const client = game.addClient(ws);
    ws.on('message', (data) => {
      let msg;
      try { msg = JSON.parse(data); } catch { return; }
      if (msg && typeof msg.t === 'string') {
        try { game.onMessage(client, msg); } catch (e) { console.error('Error procesando mensaje', msg.t, e); }
      }
    });
    ws.on('close', () => game.removeClient(client));
    ws.on('error', () => {});
  });


  return {
    server, wss, rooms, db,
    // Libera todo: temporizadores de las salas, conexiones abiertas, el puerto y la base de datos.
    close() {
      rooms.destroy();
      for (const c of wss.clients) c.terminate();
      wss.close();
      server.close();
      server.closeAllConnections?.();
      try { db?.close(); } catch { /* ya cerrada */ }
    },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const { server, db, rooms } = createWarpathServer();
  server.listen(PORT, () => {
    console.log(`\n  WARPATH — servidor listo`);
    console.log(`  Abre http://localhost:${PORT} (o la IP de este equipo en tu red)`);
    console.log(`  Salas: ${rooms.list().map((r) => r.id).join(', ')}`);
    console.log(`  Base de datos: ${process.env.DB_PATH || 'data/easy-shooter.db'}\n`);
  });

  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => { try { db.close(); } catch { /* ya cerrada */ } process.exit(0); });
  }

}
