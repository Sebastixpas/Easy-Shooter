// Servidor HTTP (archivos del juego) + WebSocket (partida online)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Game } from './game.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT) || 3000;
const BOTS = process.env.BOTS !== undefined ? Number(process.env.BOTS) : 8;
const SKILL = process.env.BOT_SKILL !== undefined ? Number(process.env.BOT_SKILL) : 0.8;
const MAX_PLAYERS = Number(process.env.MAX_PLAYERS) || 32;

const STATIC = [
  ['/lib/', path.join(ROOT, 'node_modules/three/build')],
  ['/shared/', path.join(ROOT, 'shared')],
  ['/', path.join(ROOT, 'public')],
];
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

const game = new Game({ botsPerTeam: BOTS, botSkill: SKILL });

const server = http.createServer((req, res) => {
  let url;
  try { url = decodeURIComponent(req.url.split('?')[0]); } catch { res.writeHead(400); return res.end(); }
  if (url === '/status') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(game.status()));
  }
  if (url === '/') url = '/index.html';
  for (const [prefix, dir] of STATIC) {
    if (!url.startsWith(prefix)) continue;
    const file = path.normalize(path.join(dir, url.slice(prefix.length)));
    if (!file.startsWith(dir)) { res.writeHead(403); return res.end(); }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404); return res.end('No encontrado'); }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
        'Content-Length': st.size,
        'Cache-Control': prefix === '/lib/' ? 'public, max-age=86400' : 'no-cache',
      });
      fs.createReadStream(file).pipe(res);
    });
    return;
  }
  res.writeHead(404); res.end();
});

const wss = new WebSocketServer({ server, maxPayload: 32 * 1024 });
wss.on('connection', (ws) => {
  if (game.humanCount() >= MAX_PLAYERS) {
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

server.listen(PORT, () => {
  console.log(`\n  LÍNEA DE FUEGO — servidor listo`);
  console.log(`  Abre http://localhost:${PORT} (o la IP de este equipo en tu red)`);
  console.log(`  Bots por equipo: ${BOTS} · Dificultad: ${SKILL}\n`);
});
