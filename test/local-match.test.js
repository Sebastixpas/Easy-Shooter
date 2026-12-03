import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { normalizeLocalConfig, toServerLocal, BOT_LEVELS, describeLocalOptions, DEFAULT_LOCAL } from '../server/local-match.js';
import { createWarpathServer } from '../server/index.js';

test('configuración local: valores válidos se respetan', () => {
  const c = normalizeLocalConfig({ map: 'ciudad', mode: 'tdm', botLevel: 'experto', botsPerTeam: '4', maxHumans: 6, port: '4000' });
  assert.deepEqual(c, { map: 'ciudad', mode: 'tdm', botLevel: 'experto', botsPerTeam: 4, maxHumans: 6, port: 4000 });
});

test('configuración local: entradas inválidas caen a valores seguros', () => {
  for (const bad of [null, undefined, 5, 'x', [], { map: '__proto__', mode: '<script>', botLevel: 'dios', botsPerTeam: 999, maxHumans: 0, port: 80 },
    { botsPerTeam: -1, maxHumans: 1.5, port: 'abc' }, { botsPerTeam: {}, maxHumans: [], port: NaN }]) {
    const c = normalizeLocalConfig(bad);
    assert.equal(c.map, DEFAULT_LOCAL.map); assert.equal(c.mode, DEFAULT_LOCAL.mode); assert.equal(c.botLevel, DEFAULT_LOCAL.botLevel);
    assert.ok(Number.isInteger(c.botsPerTeam) && c.botsPerTeam >= 0 && c.botsPerTeam <= 20, JSON.stringify(bad));
    assert.ok(Number.isInteger(c.maxHumans) && c.maxHumans >= 1 && c.maxHumans <= 32);
    assert.ok(c.port >= 1024 && c.port <= 65535);
  }
  assert.equal(normalizeLocalConfig({ botsPerTeam: 0 }).botsPerTeam, 0, '0 bots es válido');
});

test('niveles de bots: la dificultad crece de fácil a experto', () => {
  const s = ['facil', 'normal', 'dificil', 'experto'].map((k) => BOT_LEVELS[k].skill);
  assert.deepEqual([...s].sort((a, b) => a - b), s);
  assert.equal(toServerLocal({ botLevel: 'facil' }).botSkill, BOT_LEVELS.facil.skill);
  assert.ok(describeLocalOptions().botLevels.length === 4);
});

async function joinLocal(port, name, token) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/?room=local`);
  const log = [];
  ws.on('message', (d) => log.push(JSON.parse(d)));
  await new Promise((r) => ws.on('open', r));
  ws.send(JSON.stringify({ t: 'join', name, ...(token ? { token } : {}) }));
  for (let i = 0; i < 50 && !log.find((m) => m.t === 'welcome'); i++) await new Promise((r) => setTimeout(r, 40));
  return { ws, log, welcome: log.find((m) => m.t === 'welcome') };
}

test('servidor local: sala única fija, sin cuentas, bots configurados, sin base de datos', async () => {
  const app = createWarpathServer({ local: toServerLocal({ map: 'ciudad', mode: 'tdm', botLevel: 'experto', botsPerTeam: 3, maxHumans: 4 }) });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const port = app.server.address().port;
  try {
    assert.equal(app.db, null, 'sin base de datos: nada que guardar');
    const rooms = await (await fetch(`http://127.0.0.1:${port}/api/servers`)).json();
    assert.deepEqual(rooms.map((r) => r.id), ['local']);
    const a = await joinLocal(port, 'LocalA');
    assert.equal(a.welcome.map.id, 'ciudad'); assert.equal(a.welcome.mode.id, 'tdm');
    assert.equal(a.welcome.account, null);
    assert.equal(a.welcome.unlocked, null, 'sin cuenta ni restricciones de nivel: no hay progreso que proteger');
    const fake = await joinLocal(port, 'Falso', 'a'.repeat(64));
    assert.equal(fake.welcome.account, null, 'un token cualquiera no crea cuenta');
    const game = app.rooms.get('local');
    await new Promise((r) => setTimeout(r, 1200));
    const bots = [...game.players.values()].filter((p) => p.bot);
    assert.ok(bots.length >= 4 && bots.length <= 6, `bots: ${bots.length}`);
    assert.equal(game.botSkill, BOT_LEVELS.experto.skill);
    // una sala inexistente cae a la única sala local (no hay rotación ni otras salas)
    const other = await joinLocal(port, 'Otra');
    assert.equal(other.welcome.room.id, 'local');
    for (const c of [a, fake, other]) c.ws.close();
  } finally { app.close(); }
});

test('servidor local: el mapa y el modo se mantienen al terminar la ronda (sin rotación)', async () => {
  const app = createWarpathServer({ local: toServerLocal({ map: 'puerto', mode: 'domination' }) });
  try {
    const game = app.rooms.get('local');
    assert.equal(game.rotation.length, 1);
    assert.equal(game.mapDef.id, 'puerto'); assert.equal(game.mode.id, 'domination');
  } finally { app.close(); }
});

test('servidor local: no toca la base de datos de producción ni crea archivos', async () => {
  const before = process.env.DB_PATH;
  process.env.DB_PATH = '/nonexistent-dir-should-never-be-created/warpath.db';
  const app = createWarpathServer({ local: toServerLocal({}) });
  try { assert.equal(app.db, null); } finally { app.close(); process.env.DB_PATH = before; if (before === undefined) delete process.env.DB_PATH; }
});
