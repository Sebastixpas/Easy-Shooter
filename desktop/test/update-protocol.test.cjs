'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { checkClientVersion, compareVersions, parseDownloadUrl } = require('../update.cjs');
const { makeProtocolHandler, apiAllowed, assetPath } = require('../local-protocol.cjs');

const json = (body, status = 200) => async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

test('version comparison is numeric and rejects malformed input', () => {
  assert.equal(compareVersions('1.10.0', '1.9.0'), 1);
  assert.equal(compareVersions('1.1.0', '1.1.0'), 0);
  assert.equal(compareVersions('1.0.9', '1.1.0'), -1);
  for (const bad of ['1.1', 'v1.1.0', '1.1.0-beta', '', null, undefined]) assert.equal(compareVersions(bad, '1.1.0'), null, String(bad));
});

test('updater: ready when installed >= minimum, even if newer exists', async () => {
  const r = await checkClientVersion('1.1.0', { fetcher: json({ minimumVersion: '1.1.0', latestVersion: '1.2.0', downloadUrl: null }) });
  assert.equal(r.state, 'ready');
});

test('updater: update required when installed < minimum', async () => {
  const r = await checkClientVersion('1.0.0', { fetcher: json({ minimumVersion: '1.1.0', latestVersion: '1.1.0', downloadUrl: 'https://example.com/a.AppImage' }) });
  assert.equal(r.state, 'update-required');
  assert.equal(r.downloadUrl, 'https://example.com/a.AppImage');
});

test('updater fails closed on offline, bad status, malformed or inconsistent manifest', async () => {
  const offline = async () => { throw new Error('offline'); };
  assert.equal((await checkClientVersion('9.9.9', { fetcher: offline })).state, 'unavailable');
  assert.equal((await checkClientVersion('9.9.9', { fetcher: json({}, 500) })).state, 'unavailable');
  assert.equal((await checkClientVersion('9.9.9', { fetcher: json({ minimumVersion: 'x', latestVersion: '1.0.0' }) })).state, 'unavailable');
  assert.equal((await checkClientVersion('9.9.9', { fetcher: json({ minimumVersion: '2.0.0', latestVersion: '1.0.0' }) })).state, 'unavailable');
});

test('download URL must be plain HTTPS without credentials', () => {
  assert.ok(parseDownloadUrl('https://github.com/x/y/releases/download/v1/a.AppImage'));
  for (const bad of ['http://x.com/a', 'javascript:alert(1)', 'file:///etc/passwd', 'https://u:p@x.com/a', 'https://x.com/a b', '', null, 'https://x.com\\evil']) assert.equal(parseDownloadUrl(bad), null, String(bad));
});

test('API allowlist covers only the account/game endpoints', () => {
  assert.equal(apiAllowed('GET', '/api/settings'), true);
  assert.equal(apiAllowed('PUT', '/api/settings'), true);
  assert.equal(apiAllowed('POST', '/api/login'), true);
  assert.equal(apiAllowed('DELETE', '/api/settings'), false);
  assert.equal(apiAllowed('GET', '/api/../etc/passwd'), false);
  assert.equal(apiAllowed('GET', '/api/players/%2e%2e'), false);
  assert.equal(apiAllowed('GET', '/admin'), false);
});

test('asset paths reject traversal and unlisted locations', () => {
  const root = path.join(__dirname, '..', 'bundle');
  assert.ok(assetPath(root, '/app/app.js'));
  assert.equal(assetPath(root, '/app/../../etc/passwd'), null);
  assert.equal(assetPath(root, '/%2e%2e/secret.js'), null);
  assert.equal(assetPath(root, '/csp-hashes.json'), null);
  assert.equal(assetPath(root, '/package.json'), null);
});

test('protocol serves nothing but the launcher until the version check unlocks it', async () => {
  const root = path.join(__dirname, '..', 'bundle');
  let unlocked = false;
  const handler = makeProtocolHandler({ root, isUnlocked: () => unlocked, fetcher: json({}) });
  assert.equal((await handler(new Request('warpath://client/launcher/'))).status, 200);
  assert.equal((await handler(new Request('warpath://client/app/'))).status, 403);
  assert.equal((await handler(new Request('warpath://client/api/me'))).status, 403);
  unlocked = true;
  assert.equal((await handler(new Request('warpath://client/app/'))).status, 200);
});

test('proxy does not relay non-JSON, cookies or oversized bodies', async () => {
  const root = path.join(__dirname, '..', 'bundle');
  const html = async () => new Response('<script>x</script>', { headers: { 'Content-Type': 'text/html', 'Set-Cookie': 'a=b' } });
  const h = makeProtocolHandler({ root, isUnlocked: () => true, fetcher: html });
  const bad = await h(new Request('warpath://client/api/me'));
  assert.equal(bad.status, 502);
  assert.equal(bad.headers.get('set-cookie'), null);
  const ok = makeProtocolHandler({ root, isUnlocked: () => true, fetcher: json({ ok: true }) });
  const big = await ok(new Request('warpath://client/api/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: 'x'.repeat(9000) }));
  assert.equal(big.status, 413);
});

test('origen del servidor: solo https sin ruta ni credenciales; el valor por defecto es el público', () => {
  const { resolveServerOrigin } = require('../navigation.cjs');
  assert.equal(resolveServerOrigin(undefined), 'https://sebastixpasdev.prod.page');
  assert.equal(resolveServerOrigin('https://x.up.railway.app/'), 'https://x.up.railway.app');
  for (const bad of ['http://x.com', 'https://u:p@x.com', 'https://x.com/ruta', 'https://x.com/?a=1', 'ftp://x', 'no es url']) assert.throws(() => resolveServerOrigin(bad), /WARPATH_SERVER/, bad);
});
