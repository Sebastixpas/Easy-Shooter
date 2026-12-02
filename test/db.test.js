import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  openDb, register, login, logout, cleanExpiredSessions, LoginLimiter, getAccountByToken, getProfile, getUnlocked,
  getLoadouts, saveLoadout, recordMatch, getLeaderboard, getCatalog, seedCatalog, AppError,
} from '../server/db/index.js';
import { xpForLevel } from '../shared/progression.js';

const fresh = () => openDb(':memory:');
const rejects = (p, status, re) => assert.rejects(p, (e) => e instanceof AppError && e.status === status && (!re || re.test(e.message)));

test('migraciones y catálogo sembrado (idempotente)', () => {
  const db = fresh();
  assert.equal(db.prepare('SELECT MAX(version) v FROM schema_version').get().v, 4);
  const c = getCatalog(db);
  assert.equal(c.weapons.length, 12);
  assert.equal(c.vehicles.length, 2);
  assert.equal(c.classes.length, 4);
  assert.ok(c.attachments.some((a) => a.kind === 'sight' && a.id === 'acog' && a.unlock_level === 14));
  assert.equal(c.weapons.find((w) => w.id === 'ar74').stats.rpm, 650);
  seedCatalog(db);
  assert.equal(getCatalog(db).weapons.length, 12);
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
});

test('registro, login y logout', async () => {
  const db = fresh();
  const reg = await register(db, 'Pedro_1', 'secreto1');
  assert.match(reg.token, /^[0-9a-f]{64}$/);
  assert.equal(reg.account.username, 'Pedro_1');
  // el token se guarda solo como hash
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sessions WHERE token_hash = ?').get(reg.token).n, 0);
  assert.equal(db.prepare('SELECT token_hash h FROM sessions').get().h, crypto.createHash('sha256').update(reg.token).digest('hex'));
  assert.equal(getAccountByToken(db, reg.token).username, 'Pedro_1');
  // nombre duplicado (sin distinguir mayúsculas)
  await rejects(register(db, 'pedro_1', 'otraclave'), 409);

  const l = await login(db, 'PEDRO_1', 'secreto1');
  assert.notEqual(l.token, reg.token);
  assert.equal(getAccountByToken(db, l.token).id, reg.account.id);

  assert.equal(logout(db, l.token), true);
  assert.equal(getAccountByToken(db, l.token), null);
  assert.equal(logout(db, l.token), false);
  assert.ok(getAccountByToken(db, reg.token));
});

test('contraseña incorrecta y usuario inexistente se rechazan igual', async () => {
  const db = fresh();
  await register(db, 'ana', 'abcdef');
  await rejects(login(db, 'ana', 'incorrecta'), 401, /incorrectos/);
  await rejects(login(db, 'nadie', 'abcdef'), 401, /incorrectos/);
  await rejects(login(db, 'ana', ''), 400);
});

test('validación de usuario y contraseña', async () => {
  const db = fresh();
  for (const u of ['ab', 'a'.repeat(17), 'con espacio', 'ñandú', 'x;--', '', null, 12]) await rejects(register(db, u, 'abcdef'), 400);
  for (const p of ['12345', 'a'.repeat(73), '', null]) await rejects(register(db, 'valido', p), 400);
  await register(db, 'Ok_3', 'a'.repeat(72));
  await register(db, 'a'.repeat(16), 'abcdef');
});

test('sesiones caducadas se rechazan y se limpian', async () => {
  const db = fresh();
  const reg = await register(db, 'tiempo', 'abcdef');
  const future = Date.now() + 31 * 24 * 3600 * 1000;
  assert.equal(getAccountByToken(db, reg.token, future), null);
  const reg2 = await register(db, 'tiempo2', 'abcdef');
  assert.equal(cleanExpiredSessions(db, future), 1);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sessions').get().n, 0);
  assert.ok(reg2);
  assert.equal(getAccountByToken(db, 'zz'), null);
  assert.equal(getAccountByToken(db, undefined), null);
});

test('límite de intentos de login por IP+usuario', async () => {
  const db = fresh();
  await register(db, 'bloq', 'abcdef');
  const limiter = new LoginLimiter({ max: 3, windowMs: 1000 });
  for (let i = 0; i < 3; i++) await rejects(login(db, 'bloq', 'mala!!', { ip: '1.1.1.1', limiter }), 401);
  await rejects(login(db, 'bloq', 'abcdef', { ip: '1.1.1.1', limiter }), 429);
  // otra IP no se ve afectada
  assert.ok((await login(db, 'bloq', 'abcdef', { ip: '2.2.2.2', limiter })).token);
  // pasada la ventana vuelve a funcionar
  assert.ok((await login(db, 'bloq', 'abcdef', { ip: '1.1.1.1', limiter, now: Date.now() + 2000 })).token);
});

test('desbloqueos por nivel e invitados', async (t) => {
  const db = fresh();
  const { account } = await register(db, 'nivel', 'abcdef');
  const u1 = getUnlocked(db, account.id);
  assert.equal(u1.level, 1);
  assert.ok(u1.weapons.has('ar74') && u1.weapons.has('rpg') && u1.weapons.has('vmg'));
  assert.ok(!u1.weapons.has('ar416') && !u1.vehicles.has('tank') && !u1.sights.has('holo'));
  db.prepare('UPDATE profiles SET level = 15 WHERE account_id = ?').run(account.id);
  const u15 = getUnlocked(db, account.id);
  assert.ok(u15.weapons.has('dmr14') && u15.sights.has('acog') && u15.vehicles.has('tank') && !u15.sights.has('x8'));

  const guest = getUnlocked(db, null);
  assert.equal(guest.level, 1);
  assert.ok(!guest.weapons.has('dmr14'));
  t.after(() => { delete process.env.GUEST_UNLOCK_ALL; });
  process.env.GUEST_UNLOCK_ALL = '1';
  const all = getUnlocked(db, null);
  assert.ok(all.weapons.has('dmr14') && all.sights.has('x8') && all.grips.has('laser') && all.vehicles.has('tank'));
});

test('recordMatch: XP, subida de nivel y nuevos desbloqueos', async () => {
  const db = fresh();
  const { account } = await register(db, 'soldado', 'abcdef');
  const r = recordMatch(db, account.id, {
    mapId: 'valle', modeId: 'conquista', kills: 20, deaths: 5, score: 5000, headshots: 4, win: true, seconds: 1800,
    weaponKills: { ar74: 15, p9: 5, inventada: 99 }, classSeconds: { assault: 1200, recon: 600 },
  });
  // 5000*0.5 + 30min*8 + 500 = 3240
  assert.equal(r.xpGained, 3240);
  assert.equal(r.prevLevel, 1);
  assert.ok(r.level >= 8 && r.levelUp);
  const keys = r.newUnlocks.map((u) => `${u.kind}:${u.id}`);
  assert.ok(keys.includes('weapon:smg9') && keys.includes('sight:holo') && keys.includes('weapon:ar416'));
  assert.ok(!keys.includes('weapon:dmr14'));
  assert.ok(r.newUnlocks.every((u) => u.name));
  assert.ok(r.creditsGained > 0);

  const p = getProfile(db, account.id);
  assert.equal(p.xp, 3240);
  assert.equal(p.kills, 20); assert.equal(p.deaths, 5); assert.equal(p.matches, 1); assert.equal(p.wins, 1);
  assert.equal(p.headshots, 4); assert.equal(p.play_seconds, 1800); assert.equal(p.credits, r.credits);
  assert.equal(p.level, r.level);
  assert.equal(p.rank, 'Cabo');
  assert.equal(p.weapons.find((w) => w.weapon_id === 'ar74').kills, 15);
  assert.ok(!p.weapons.find((w) => w.weapon_id === 'inventada'));
  assert.equal(p.classes.find((c) => c.class_id === 'assault').seconds, 1200);
  assert.equal(p.recent_matches.length, 1);
  assert.equal(p.xp_to_next + p.xp_into_level, xpForLevel(p.level + 1) - xpForLevel(p.level));
  assert.ok(!('pass_hash' in p) && !('salt' in p));

  // segunda partida sin subida de nivel
  const r2 = recordMatch(db, account.id, { kills: 1, score: 10, seconds: 60 });
  assert.equal(r2.levelUp, false);
  assert.deepEqual(r2.newUnlocks, []);
  assert.equal(getProfile(db, account.id).matches, 2);
  assert.ok(getUnlocked(db, account.id).weapons.has('smg9'));
});

test('recordMatch es atómico (si falla, no queda nada)', async () => {
  const db = fresh();
  const { account } = await register(db, 'atomico', 'abcdef');
  assert.throws(() => recordMatch(db, 99999, { kills: 1, score: 1, seconds: 100 }), AppError);
  db.exec('DROP TABLE weapon_stats');
  assert.throws(() => recordMatch(db, account.id, { kills: 3, score: 100, seconds: 100, weaponKills: { ar74: 3 } }));
  const p = db.prepare('SELECT * FROM profiles WHERE account_id = ?').get(account.id);
  assert.equal(p.matches, 0); assert.equal(p.xp, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM match_history').get().n, 0);
});

test('saveLoadout rechaza objetos bloqueados y guarda los permitidos', async () => {
  const db = fresh();
  const { account } = await register(db, 'equipo', 'abcdef');
  const id = account.id;
  assert.equal(getLoadouts(db, id).assault.pri, 'ar74');
  assert.equal(Object.keys(getLoadouts(db, id)).length, 4);

  assert.throws(() => saveLoadout(db, id, 'assault', { pri: 'ar416' }), (e) => e.status === 403 && /AR-416.*nivel 8/.test(e.message));
  assert.throws(() => saveLoadout(db, id, 'assault', { sight: 'acog' }), (e) => e.status === 403 && /ACOG/.test(e.message));
  assert.throws(() => saveLoadout(db, id, 'assault', { barrel: 'suppressor' }), (e) => e.status === 403 && e.locked[0].kind === 'barrel');
  assert.throws(() => saveLoadout(db, id, 'assault', { sec: 'r44' }), (e) => e.status === 403);
  assert.throws(() => saveLoadout(db, id, 'assault', { pri: 'sr338' }), (e) => e.status === 400);   // arma de otra clase
  assert.throws(() => saveLoadout(db, id, 'nada', {}), (e) => e.status === 404);
  assert.throws(() => saveLoadout(db, id, 'assault', null), (e) => e.status === 400);

  const ok = saveLoadout(db, id, 'assault', { pri: 'ar74', sec: 'p9', sight: 'reddot', barrel: 'none', grip: 'none' });
  assert.deepEqual(ok, { cls: 'assault', pri: 'ar74', sec: 'p9', sight: 'reddot', barrel: 'none', grip: 'none' });
  assert.equal(getLoadouts(db, id).assault.sight, 'reddot');

  db.prepare('UPDATE profiles SET level = 30 WHERE account_id = ?').run(id);
  const hi = saveLoadout(db, id, 'assault', { pri: 'ar416', sec: 'r44', sight: 'acog', barrel: 'suppressor', grip: 'vertical' });
  assert.equal(hi.pri, 'ar416');
  assert.equal(getLoadouts(db, id).assault.barrel, 'suppressor');
  // si el nivel bajara, getLoadouts degrada a algo permitido
  db.prepare('UPDATE profiles SET level = 1 WHERE account_id = ?').run(id);
  assert.equal(getLoadouts(db, id).assault.pri, 'ar74');
});

test('clasificación', async () => {
  const db = fresh();
  const a = await register(db, 'alfa', 'abcdef');
  const b = await register(db, 'beta', 'abcdef');
  recordMatch(db, a.account.id, { kills: 5, score: 100, seconds: 100 });
  recordMatch(db, b.account.id, { kills: 2, score: 900, seconds: 100 });
  assert.equal(getLeaderboard(db, 'kills')[0].username, 'alfa');
  assert.equal(getLeaderboard(db, 'score')[0].username, 'beta');
  assert.equal(getLeaderboard(db, 'xp', 1).length, 1);
});
