'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { parseLocalTarget, navigationAllowed } = require('../navigation.cjs');
const { makeProtocolHandler } = require('../local-protocol.cjs');
const { lanAddresses } = require('../local-server.cjs');

test('destinos de red: solo este equipo y redes privadas, con puerto >= 1024', () => {
  for (const ok of ['127.0.0.1:3000', 'localhost:3000', '192.168.1.20:3000', 'ws://10.0.0.5:4000', 'http://172.16.0.9:3000/', '172.31.255.1:65535']) {
    assert.ok(parseLocalTarget(ok), ok);
  }
  assert.equal(parseLocalTarget('localhost:3000').host, '127.0.0.1');
  for (const bad of ['8.8.8.8:3000', 'example.com:3000', '192.168.1.20', '192.168.1.20:80', '192.168.1.20:70000', '172.32.0.1:3000',
    '172.15.0.1:3000', '192.168.1.300:3000', '0192.168.1.2:3000', '::1:3000', 'javascript:alert(1)', '192.168.1.20:3000/x',
    '', null, undefined, 42, '192.168.1.20:3000@evil.com', 'http://user@192.168.1.20:3000', '1.1.1.1:3000', '100.64.0.1:3000', '169.254.1.1:3000']) {
    assert.equal(parseLocalTarget(bad), null, String(bad));
  }
});

test('navegación: la partida local solo abre el juego, nunca el menú online', () => {
  assert.equal(navigationAllowed('warpath://client/play.html', false, false), false);
  assert.equal(navigationAllowed('warpath://client/play.html', false, true), true);
  assert.equal(navigationAllowed('warpath://client/app/', false, true), false, 'sin versión verificada no hay menú online');
  assert.equal(navigationAllowed('warpath://client/launcher/local.html', false, false), true);
  assert.equal(navigationAllowed('https://sebastixpasdev.prod.page/', false, true), false);
  assert.equal(navigationAllowed('warpath://client/api/me', false, true), false);
});

test('direcciones de red: solo privadas, sin virtuales ni enlace-local', () => {
  const r = lanAddresses({ eth0: [{ family: 'IPv4', address: '192.168.1.20', internal: false }], lo: [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
    docker0: [{ family: 'IPv4', address: '172.17.0.1', internal: false }], wifi: [{ family: 'IPv4', address: '169.254.3.4', internal: false }, { family: 'IPv4', address: '10.0.0.7', internal: false }],
    pub: [{ family: 'IPv4', address: '8.8.8.8', internal: false }], v6: [{ family: 'IPv6', address: 'fe80::1', internal: false }] });
  assert.deepEqual(r.map((a) => a.address), ['192.168.1.20', '10.0.0.7']);
});

const root = path.join(__dirname, '..', 'bundle');
const json = () => async () => new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
const target = parseLocalTarget('192.168.1.20:3000');

test('protocolo: en partida local sirve el juego pero no la API de cuentas ni el menú online', async () => {
  const h = makeProtocolHandler({ root, isUnlocked: () => false, isLocalPlay: () => target, fetcher: json() });
  assert.equal((await h(new Request('warpath://client/play.html'))).status, 200);
  assert.equal((await h(new Request('warpath://client/js/main.js'))).status, 200);
  assert.equal((await h(new Request('warpath://client/shared/weapons.js'))).status, 200);
  assert.equal((await h(new Request('warpath://client/api/me'))).status, 403, 'sin API de cuentas');
  assert.equal((await h(new Request('warpath://client/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' }))).status, 403);
  assert.equal((await h(new Request('warpath://client/app/'))).status, 403, 'sin menú online');
  assert.equal((await h(new Request('warpath://client/app/app.js'))).status, 403);
});

test('protocolo: sin partida local ni versión verificada nada se sirve salvo el lanzador', async () => {
  const h = makeProtocolHandler({ root, isUnlocked: () => false, isLocalPlay: () => null, fetcher: json() });
  assert.equal((await h(new Request('warpath://client/play.html'))).status, 403);
  assert.equal((await h(new Request('warpath://client/js/main.js'))).status, 403);
  assert.equal((await h(new Request('warpath://client/launcher/local.html'))).status, 200);
});

test('CSP del juego local: conecta solo al destino elegido, no a internet', async () => {
  const h = makeProtocolHandler({ root, isUnlocked: () => false, isLocalPlay: () => target, fetcher: json() });
  const csp = (await h(new Request('warpath://client/play.html'))).headers.get('Content-Security-Policy');
  assert.match(csp, /connect-src 'self' wss:\/\/sebastixpasdev\.prod\.page ws:\/\/192\.168\.1\.20:3000/);
  assert.doesNotMatch(csp, /ws:\/\/8\.8\.8\.8|\*|http:\/\/(?!192)/);
  const cfg = await (await h(new Request('warpath://client/desktop-config.js'))).text();
  assert.match(cfg, /localPlay: true/);
  const off = makeProtocolHandler({ root, isUnlocked: () => true, isLocalPlay: () => null, fetcher: json() });
  assert.doesNotMatch(await (await off(new Request('warpath://client/desktop-config.js'))).text(), /localPlay/);
});
