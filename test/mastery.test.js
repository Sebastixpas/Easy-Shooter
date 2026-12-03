import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  openDb, register, recordMatch, getUnlocked, getMastery, saveLoadout, getLoadouts, AppError,
} from '../server/db/index.js';
import { createApi } from '../server/api.js';
import {
  weaponMasteryLevel, MASTERY_POINTS, MASTERY_MAX, masteryRewardsFor, masteryItems, unlockedForLevel,
  loadoutProblems, restrictLoadout, vehicleMasteryLevel, vehicleXp, attachmentAllowed,
} from '../shared/progression.js';
import { mkGame, join } from './helpers-game.js';

test('maestría de arma: niveles 1-10 por bajas + headshots', () => {
  assert.equal(weaponMasteryLevel({ kills: 0, headshots: 0 }), 1);
  assert.equal(weaponMasteryLevel({ kills: 9, headshots: 0 }), 1);
  assert.equal(weaponMasteryLevel({ kills: 8, headshots: 2 }), 2);
  assert.equal(weaponMasteryLevel({ kills: MASTERY_POINTS[9], headshots: 0 }), MASTERY_MAX);
  assert.equal(weaponMasteryLevel({ kills: 1e6, headshots: 1e6 }), MASTERY_MAX);
  assert.equal(weaponMasteryLevel({}), 1);
  assert.equal(vehicleMasteryLevel(0), 1);
  assert.equal(vehicleMasteryLevel(1e9), MASTERY_MAX);
  assert.equal(vehicleXp({ kills: 2, seconds: 60, damage: 100 }), 80 + 4 + 2);
});

test('accesorios por maestría: sin pago, solo juego; respeta lo que cada arma admite', () => {
  const ar = masteryRewardsFor('ar74');
  assert.ok(ar.some((r) => r.kind === 'sight' && r.id === 'holo'));
  assert.ok(!masteryRewardsFor('p9').length, 'las pistolas no admiten accesorios');
  assert.ok(!masteryRewardsFor('rpg').length);
  assert.ok(!masteryRewardsFor('smg9').some((r) => r.id === 'acog'), 'smg9 no tiene ACOG');
  const u1 = unlockedForLevel(1);
  assert.equal(attachmentAllowed(u1, 'ar74', 'barrel', 'suppressor'), false);
  u1.mastery = { ar74: 7 };
  assert.equal(attachmentAllowed(u1, 'ar74', 'barrel', 'suppressor'), true);
  assert.equal(attachmentAllowed(u1, 'ar416', 'barrel', 'suppressor'), false, 'la maestría es por arma');
  assert.deepEqual(masteryItems('ar74', 3).barrels, ['comp']);
  // loadoutProblems / restrictLoadout lo respetan
  const lo = { cls: 'assault', pri: 'ar74', sec: 'p9', sight: 'iron', barrel: 'suppressor', grip: 'none' };
  assert.equal(loadoutProblems(u1, lo).length, 0);
  assert.equal(restrictLoadout(u1, lo).barrel, 'suppressor');
  u1.mastery = { ar74: 2 };
  assert.match(loadoutProblems(u1, lo)[0].message, /maestría 7 del AR-74/);
  assert.equal(restrictLoadout(u1, lo).barrel, 'none');
});

const fresh = () => openDb(':memory:');

test('migración 5: vehicle_stats y registro por partida; weapon_stats acumula', async () => {
  const db = fresh();
  assert.equal(db.prepare('SELECT MAX(version) v FROM schema_version').get().v, 5);
  const { account } = await register(db, 'maestro', 'abcdef', { email: 'm@x.com' });
  recordMatch(db, account.id, {
    kills: 12, deaths: 1, score: 1200, seconds: 300, win: true, weaponKills: { ar74: 12 },
    weaponStats: { ar74: { headshots: 3, shots: 100, hits: 40, seconds: 200 } },
    vehicleStats: { tank: { kills: 3, seconds: 120, damage: 900 }, zeppelin: { kills: 99 } },
  });
  const m = getMastery(db, account.id);
  const ar = m.weapons.find((w) => w.weaponId === 'ar74');
  assert.equal(ar.kills, 12); assert.equal(ar.headshots, 3); assert.equal(ar.accuracy, 0.4);
  assert.equal(ar.level, 2); assert.equal(ar.nextAt, MASTERY_POINTS[2]);
  assert.ok(ar.unlocks.length && ar.unlocks.find((u) => u.id === 'vertical').unlocked);
  const tk = m.vehicles.find((v) => v.vehicleId === 'tank');
  assert.deepEqual([tk.kills, tk.seconds, tk.damage], [3, 120, 900]);
  assert.equal(tk.xp, vehicleXp({ kills: 3, seconds: 120, damage: 900 }));
  assert.ok(!m.vehicles.some((v) => v.vehicleId === 'zeppelin'));
  assert.equal(m.vehicles.length, 2);
  // el XP lo calcula el servidor: el cliente no puede inyectarlo
  recordMatch(db, account.id, { vehicleStats: { jeep: { kills: 0, seconds: 0, damage: 0, xp: 99999 } } });
  assert.equal(getMastery(db, account.id).vehicles.find((v) => v.vehicleId === 'jeep').xp, 0);
  // segunda partida acumula y avisa del nivel de maestría
  const r = recordMatch(db, account.id, { kills: 20, seconds: 100, weaponKills: { ar74: 20 } });
  assert.equal(getMastery(db, account.id).weapons.find((w) => w.weaponId === 'ar74').kills, 32);
  assert.equal(r.masteryUps[0].weaponId, 'ar74');
  assert.ok(r.masteryUps[0].to > r.masteryUps[0].from);
});

test('saveLoadout: accesorio por maestría solo con maestría; sin ella 403', async () => {
  const db = fresh();
  const { account } = await register(db, 'equipa', 'abcdef', { email: 'e@x.com' });
  assert.throws(() => saveLoadout(db, account.id, 'assault', { pri: 'ar74', barrel: 'suppressor' }), (e) => e instanceof AppError && e.status === 403);
  recordMatch(db, account.id, { kills: 250, seconds: 100, weaponKills: { ar74: 250 } });   // maestría 7+
  assert.ok(getUnlocked(db, account.id).mastery.ar74 >= 7);
  assert.equal(saveLoadout(db, account.id, 'assault', { pri: 'ar74', barrel: 'suppressor' }).barrel, 'suppressor');
  // en otra arma sigue bloqueado
  assert.throws(() => saveLoadout(db, account.id, 'support', { pri: 'lmg249', barrel: 'suppressor' }), (e) => e.status === 403);
  assert.equal(getLoadouts(db, account.id).assault.barrel, 'suppressor');
});

test('Game: acumula tiros/aciertos/headshots y los guarda al terminar la partida (despliegue ya restringe loadout)', async () => {
  const db = fresh();
  const { account, token } = await register(db, 'tirador', 'abcdef', { email: 't@x.com' });
  const g = mkGame('tdm', { db });
  try {
    const a = join(g, 'x', 0);
    // join con token real
    const sent = []; const ws = { readyState: 1, bufferedAmount: 0, send: (m) => sent.push(JSON.parse(m)) };
    const c = g.addClient(ws);
    g.onMessage(c, { t: 'join', token });
    const p = c.player; p.team = 0; p.deadUntil = 0;
    g.onMessage(c, { t: 'deploy', cls: 'assault', pri: 'ar74', sec: 'p9', sight: 'iron', barrel: 'suppressor', sp: 'base' });
    assert.equal(p.loadout.barrel, 'none', 'loadout sin desbloqueo se sustituye en el despliegue');
    const foe = join(g, 'foe', 1); foe.p.alive = true; foe.p.hp = 1000; foe.p.x = p.x + 5; foe.p.z = p.z; foe.p.y = p.y; foe.p.protUntil = 0;
    g.onMessage(c, { t: 'shot', w: 'ar74', o: [p.x, p.y + 1.5, p.z], en: [[p.x + 5, p.y + 1, p.z]], hits: [{ i: foe.p.id, h: 0 }] });
    assert.equal(p.wstats.ar74.shots, 1); assert.equal(p.wstats.ar74.hits, 1);
    foe.p.hp = 1; p.lastShot = {};
    g.onMessage(c, { t: 'shot', w: 'ar74', o: [p.x, p.y + 1.5, p.z], hits: [{ i: foe.p.id, h: 1 }] });
    assert.equal(p.weaponKills.ar74, 1); assert.equal(p.wstats.ar74.headshots, 1);
    p.rs -= 100;
    g.endRound(0);
    const w = getMastery(db, account.id).weapons.find((x) => x.weaponId === 'ar74');
    assert.equal(w.kills, 1); assert.equal(w.headshots, 1); assert.equal(w.shots, 2); assert.equal(w.hits, 2);
    assert.ok(sent.find((m) => m.t === 'result').mastery);
  } finally { g.destroy(); }
});

let server, base;
before(async () => {
  const db = fresh();
  globalThis.__mdb = db;
  const api = createApi({ db });
  server = http.createServer((req, res) => { if (!api.handle(req, res, req.url.split('?')[0])) { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); server.closeAllConnections?.(); });

test('GET /api/mastery: requiere Bearer y devuelve armas y vehículos', async () => {
  assert.equal((await fetch(`${base}/api/mastery`)).status, 401);
  const reg = await (await fetch(`${base}/api/register`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: 'api_m', password: 'abcdef', email: 'api@m.com' }) })).json();
  recordMatch(globalThis.__mdb, reg.account.id, { kills: 5, seconds: 60, weaponKills: { sr338: 5 }, vehicleStats: { jeep: { kills: 1, seconds: 40, damage: 100 } } });
  const res = await fetch(`${base}/api/mastery`, { headers: { Authorization: `Bearer ${reg.token}` } });
  assert.equal(res.status, 200);
  const j = await res.json();
  const sr = j.weapons.find((w) => w.weaponId === 'sr338');
  assert.equal(sr.kills, 5);
  for (const k of ['weaponId', 'kills', 'headshots', 'accuracy', 'level', 'nextAt', 'unlocks']) assert.ok(k in sr, k);
  assert.ok(j.vehicles.find((v) => v.vehicleId === 'jeep').xp > 0);
  assert.equal((await fetch(`${base}/api/mastery`, { method: 'POST' })).status, 405);
  // rutas existentes siguen igual
  assert.equal((await fetch(`${base}/api/health`)).status, 200);
});
