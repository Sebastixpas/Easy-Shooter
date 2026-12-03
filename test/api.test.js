import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { openDb, recordMatch } from '../server/db/index.js';
import { createApi } from '../server/api.js';

let server, base, db;
const SERVERS = [{ name: 'Local', players: 3 }];

before(async () => {
  db = openDb(':memory:');
  const api = createApi({ db, getServers: () => SERVERS });
  server = http.createServer((req, res) => {
    const p = req.url.split('?')[0];
    if (!api.handle(req, res, p)) { res.writeHead(404); res.end('no'); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); server.closeAllConnections?.(); });

async function call(method, path, { body, token, raw } = {}) {
  const headers = {};
  if (body !== undefined || raw !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(base + path, { method, headers, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined) });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* vacío */ }
  return { status: res.status, json, headers: res.headers, text };
}

test('health, 404 y rutas fuera de /api', async () => {
  const h = await call('GET', '/api/health');
  assert.equal(h.status, 200); assert.equal(h.json.ok, true);
  assert.equal((await call('GET', '/api/nada')).status, 404);
  assert.equal((await call('DELETE', '/api/health')).status, 405);
  assert.equal((await call('GET', '/otra')).text, 'no');
});

test('CORS y preflight OPTIONS', async () => {
  const o = await call('OPTIONS', '/api/login');
  assert.equal(o.status, 204);
  assert.equal(o.headers.get('access-control-allow-origin'), '*');
  assert.match(o.headers.get('access-control-allow-headers'), /Authorization/);
  const g = await call('GET', '/api/health');
  assert.equal(g.headers.get('access-control-allow-origin'), '*');
});

test('registro, me, login, logout', async () => {
  const bad = await call('POST', '/api/register', { body: { username: 'x', password: 'abcdef', email: 'x@x.com' } });
  assert.equal(bad.status, 400); assert.match(bad.json.error, /usuario/i);

  const reg = await call('POST', '/api/register', { body: { username: 'Jugador1', password: 'secreto', email: 'j1@correo.com' } });
  assert.equal(reg.status, 201);
  assert.match(reg.json.token, /^[0-9a-f]{64}$/);
  assert.equal(reg.json.account.username, 'Jugador1');
  assert.ok(!/pass_hash|salt/.test(reg.text));

  assert.equal((await call('POST', '/api/register', { body: { username: 'jugador1', password: 'secreto', email: 'otro@correo.com' } })).status, 409);

  assert.equal((await call('GET', '/api/me')).status, 401);
  assert.equal((await call('GET', '/api/me', { token: 'a'.repeat(64) })).status, 401);
  const me = await call('GET', '/api/me', { token: reg.json.token });
  assert.equal(me.status, 200);
  assert.equal(me.json.username, 'Jugador1');
  assert.equal(me.json.level, 1);
  assert.equal(me.json.rank, 'Recluta');
  assert.ok(!/pass_hash|"salt"/.test(me.text));

  assert.equal((await call('POST', '/api/login', { body: { username: 'Jugador1', password: 'mala-mala' } })).status, 401);
  const lg = await call('POST', '/api/login', { body: { username: 'jugador1', password: 'secreto', email: 'otro@correo.com' } });
  assert.equal(lg.status, 200);
  assert.equal((await call('GET', '/api/me', { token: lg.json.token })).status, 200);

  assert.equal((await call('POST', '/api/logout', { token: lg.json.token })).status, 200);
  assert.equal((await call('GET', '/api/me', { token: lg.json.token })).status, 401);
  assert.equal((await call('POST', '/api/logout')).status, 401);
  assert.equal((await call('GET', '/api/me', { token: reg.json.token })).status, 200);
});

test('JSON inválido y cuerpo mayor de 8 KB', async () => {
  const j = await call('POST', '/api/login', { raw: '{no es json' });
  assert.equal(j.status, 400); assert.match(j.json.error, /JSON/);
  const big = await call('POST', '/api/login', { body: { username: 'a', password: 'x'.repeat(9000) } });
  assert.equal(big.status, 413);
});

test('catálogo, desbloqueos y servidores', async () => {
  const c = await call('GET', '/api/catalog');
  assert.equal(c.status, 200);
  assert.equal(c.json.weapons.length, 12);
  assert.ok(c.json.vehicles.find((v) => v.id === 'tank').unlock_level === 3);
  assert.equal(c.json.classes.length, 4);

  const g = await call('GET', '/api/unlocks');
  assert.equal(g.json.guest, true);
  assert.ok(g.json.weapons.includes('ar74') && !g.json.weapons.includes('dmr14'));

  assert.deepEqual((await call('GET', '/api/servers')).json, SERVERS);
  const api2 = createApi({ db });
  const stub = { method: 'GET', url: '/api/servers', headers: {}, socket: {} };
  let out = '';
  api2.handle(stub, { headersSent: false, writeHead() {}, end(d) { out = d; } }, '/api/servers');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(out, '[]');
});

test('loadouts por HTTP: rechazo de bloqueados y guardado', async () => {
  const reg = await call('POST', '/api/register', { body: { username: 'Loadout1', password: 'secreto', email: 'lo@correo.com' } });
  const { token, account } = reg.json;
  assert.equal((await call('GET', '/api/loadouts')).status, 401);

  const lo = await call('GET', '/api/loadouts', { token });
  assert.equal(lo.status, 200);
  assert.equal(lo.json.recon.pri, 'sr338');

  const locked = await call('PUT', '/api/loadouts/assault', { token, body: { pri: 'ar416' } });
  assert.equal(locked.status, 403);
  assert.match(locked.json.error, /nivel 8/);

  assert.equal((await call('PUT', '/api/loadouts/zzz', { token, body: {} })).status, 404);
  assert.equal((await call('PUT', '/api/loadouts/assault', { body: {} })).status, 401);

  const ok = await call('PUT', '/api/loadouts/assault', { token, body: { loadout: { pri: 'ar74', sec: 'p9', sight: 'reddot', barrel: 'none', grip: 'none' } } });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.sight, 'reddot');
  assert.equal((await call('GET', '/api/loadouts', { token })).json.assault.sight, 'reddot');

  // subir de nivel desbloquea
  recordMatch(db, account.id, { kills: 10, score: 5000, win: true, seconds: 1800 });
  const un = await call('GET', '/api/unlocks', { token });
  assert.equal(un.json.guest, false);
  assert.ok(un.json.weapons.includes('ar416'));
  const ok2 = await call('PUT', '/api/loadouts/assault', { token, body: { pri: 'ar416' } });
  assert.equal(ok2.status, 200);
  const me = await call('GET', '/api/me', { token });
  assert.ok(me.json.level > 1 && me.json.matches === 1);
});

test('clasificación', async () => {
  const r = await call('GET', '/api/leaderboard?by=kills&limit=5');
  assert.equal(r.status, 200);
  assert.equal(r.json.by, 'kills');
  assert.ok(Array.isArray(r.json.players) && r.json.players.length <= 5);
  assert.ok(r.json.players.every((p) => !('id' in p)));
  assert.equal((await call('GET', '/api/leaderboard?by=hack')).status, 400);
  assert.equal((await call('GET', '/api/leaderboard')).json.by, 'xp');
});

test('registro por correo: obligatorio, validado, único, y login con usuario o correo', async () => {
  assert.equal((await call('POST', '/api/register', { body: { username: 'SinCorreo', password: 'secreto' } })).status, 400);
  assert.equal((await call('POST', '/api/register', { body: { username: 'MalCorreo', password: 'secreto', email: 'no-es-correo' } })).status, 400);
  const ok = await call('POST', '/api/register', { body: { username: 'ConCorreo', password: 'secreto', email: 'Mi.Correo@Ejemplo.com' } });
  assert.equal(ok.status, 201);
  const dup = await call('POST', '/api/register', { body: { username: 'OtroNombre', password: 'secreto', email: 'mi.correo@ejemplo.com' } });
  assert.equal(dup.status, 409);
  assert.match(dup.json.error, /correo/);
  const byMail = await call('POST', '/api/login', { body: { username: 'MI.CORREO@ejemplo.com', password: 'secreto' } });
  assert.equal(byMail.status, 200);
  assert.equal(byMail.json.account.username, 'ConCorreo');
  const me = await call('GET', '/api/me', { token: byMail.json.token });
  assert.equal(me.json.email, 'mi.correo@ejemplo.com');
});

test('lista pública de jugadores: sin datos privados, búsqueda y perfil individual', async () => {
  const list = await call('GET', '/api/players?limit=50');
  assert.equal(list.status, 200);
  assert.ok(list.json.total >= 2);
  assert.ok(list.json.players.every((p) => p.username && !('email' in p) && !('pass_hash' in p)));
  const q = await call('GET', '/api/players?q=concor');
  assert.deepEqual(q.json.players.map((p) => p.username), ['ConCorreo']);
  assert.equal((await call('GET', '/api/players?by=hack')).status, 400);
  const one = await call('GET', '/api/players/ConCorreo');
  assert.equal(one.status, 200);
  assert.equal(one.json.username, 'ConCorreo');
  assert.ok(!('email' in one.json) && !('credits' in one.json));
  assert.equal((await call('GET', '/api/players/NoExiste')).status, 404);
});

test('ajustes privados por cuenta: inicio, validación y persistencia', async () => {
  const create = name => call('POST', '/api/register', {body:{username:name,email:`${name}@example.test`,password:'secreto123'}});
  const a = (await create('AjustesA')).json.token;
  const b = (await create('AjustesB')).json.token;
  assert.equal((await call('GET','/api/settings')).status,401);
  assert.deepEqual((await call('GET','/api/settings',{token:a})).json,{settings:null});
  assert.equal((await call('PUT','/api/settings',{token:a,body:{settings:[]}})).status,400);
  const saved = await call('PUT','/api/settings',{token:a,body:{settings:{fov:110, quality:'high', bindings:{forward:'KeyI'}, unwanted:'discard'}}});
  assert.equal(saved.status,200);
  assert.equal(saved.json.settings.fov,100);
  assert.equal(saved.json.settings.bindings.forward,'KeyI');
  assert.equal(saved.json.settings.unwanted,undefined);
  const login = await call('POST','/api/login',{body:{username:'AjustesA',password:'secreto123'}});
  assert.deepEqual((await call('GET','/api/settings',{token:login.json.token})).json,saved.json);
  assert.deepEqual((await call('GET','/api/settings',{token:b})).json,{settings:null});
});

test('política de versión es pública y no se cachea', async () => {
  const result = await call('GET','/api/client-version?platform=linux-x64');
  assert.equal(result.status,200);
  assert.match(result.json.latestVersion, /^\d+\.\d+\.\d+$/);
  assert.match(result.json.downloadUrl, /^https:\/\/github\.com\/Sebastixpas\/WARPATH\/releases\/download\/v\d+\.\d+\.\d+\//);
  assert.match(result.json.minimumVersion,/^\d+\.\d+\.\d+$/);
  assert.equal(result.headers.get('cache-control'),'no-store');
});
