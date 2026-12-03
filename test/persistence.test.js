import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { openDb, recordMatch } from '../server/db/index.js';
import { createApi } from '../server/api.js';

async function withApi(dbPath, run) {
  const db = openDb(dbPath);
  const api = createApi({ db });
  const server = http.createServer((req, res) => {
    if (!api.handle(req, res, new URL(req.url, 'http://localhost').pathname)) {
      res.writeHead(404).end();
    }
  });
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const base = `http://127.0.0.1:${server.address().port}`;
    return await run(db, async (route, { method = 'GET', body, token, status = 200 } = {}) => {
      const headers = {};
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (token) headers.Authorization = `Bearer ${token}`;
      const response = await fetch(base + route, { method, headers, body: JSON.stringify(body) });
      const json = await response.json();
      assert.equal(response.status, status, `${method} ${route}: ${json.error ?? ''}`);
      return json;
    });
  } finally {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    db.close();
  }
}

test('SQLite en disco conserva ajustes, progreso y dominio tras reiniciar la API', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'warpath-persistence-'));
  const dbPath = path.join(dir, 'warpath.db');
  const username = 'ReclutaQA';
  const password = 'persistence-test-only';
  try {
    const before = await withApi(dbPath, async (db, call) => {
      const { account, token } = await call('/api/register', {
        method: 'POST', status: 201, body: { username, email: 'persist@example.test', password },
      });
      const { settings } = await call('/api/settings', {
        method: 'PUT', token, body: { settings: { fov: 91, minimapZoom: 3, shadows: 'off', bindings: { forward: 'KeyI' } } },
      });
      assert.equal(settings.bindings.forward, 'KeyI');
      assert.deepEqual([settings.fov, settings.minimapZoom, settings.shadows], [91, 3, 'off']);
      recordMatch(db, account.id, {
        kills: 12, seconds: 120, score: 1200, weaponKills: { ar74: 12 },
        vehicleStats: { tank: { kills: 2, seconds: 120, damage: 400 } },
      });
      const profile = await call('/api/me', { token });
      const mastery = await call('/api/mastery', { token });
      assert.ok(profile.xp > 0);
      assert.equal(mastery.weapons.find(w => w.weaponId === 'ar74').level, 2);
      assert.ok(mastery.vehicles.find(v => v.vehicleId === 'tank').xp > 0);
      return { settings, mastery, xp: profile.xp };
    });

    await withApi(dbPath, async (_db, call) => {
      const { token } = await call('/api/login', { method: 'POST', body: { username, password } });
      assert.deepEqual((await call('/api/settings', { token })).settings, before.settings);
      assert.deepEqual(await call('/api/mastery', { token }), before.mastery);
      assert.equal((await call('/api/me', { token })).xp, before.xp);
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
