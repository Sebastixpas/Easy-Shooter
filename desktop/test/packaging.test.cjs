'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const bundle = path.join(__dirname, '..', 'server-bundle');

test('el paquete del servidor local no contiene node_modules (electron-builder los descarta)', () => {
  assert.ok(fs.existsSync(path.join(bundle, 'server/index.js')));
  assert.ok(fs.existsSync(path.join(bundle, 'vendor/ws/wrapper.mjs')), 'ws debe viajar en vendor/');
  assert.equal(fs.existsSync(path.join(bundle, 'node_modules')), false);
  assert.equal(fs.existsSync(path.join(bundle, 'server/db/warpath.db')), false, 'sin bases de datos en el paquete');
});

test('el servidor empaquetado arranca en un directorio sin node_modules y sirve una partida local', () => {
  // Copia el paquete a un directorio temporal aislado: cualquier import que dependa de node_modules del proyecto fallaría.
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'warpath-pkg-'));
  try {
    fs.cpSync(bundle, path.join(tmp, 'server-bundle'), { recursive: true });
    const script = `
      const m = await import(${JSON.stringify('file://' + path.join(tmp, 'server-bundle/server/index.js'))});
      const l = await import(${JSON.stringify('file://' + path.join(tmp, 'server-bundle/server/local-match.js'))});
      const app = m.createWarpathServer({ local: l.toServerLocal({ map: 'puerto', mode: 'domination', botsPerTeam: 2 }) });
      await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
      const rooms = await (await fetch('http://127.0.0.1:' + app.server.address().port + '/api/servers')).json();
      console.log(JSON.stringify(rooms.map((x) => x.id)));
      app.close();
    `;
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: tmp, encoding: 'utf8', timeout: 20000, env: { ...process.env, NODE_PATH: '' } });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout.trim().split('\n').pop(), '["local"]');
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
