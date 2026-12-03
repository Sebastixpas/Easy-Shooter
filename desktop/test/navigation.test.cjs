'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { appUrl, navigationAllowed, isExternalUrl, ORIGIN, LAUNCHER_URL } = require('../navigation.cjs');

 test('local navigation guards unlock menu and game together', () => {
  assert.equal(navigationAllowed(LAUNCHER_URL, false), true);
  for (const route of ['/', '/app/#/login', '/play.html?room=1']) {
    assert.equal(navigationAllowed(ORIGIN + route, false), false, route);
    assert.equal(navigationAllowed(ORIGIN + route, true), true, route);
  }
  assert.equal(navigationAllowed(ORIGIN + '/api/me', true), false);
});

test('navigation rejects spoofed hosts, protocols, ports, credentials and malformed URLs', () => {
  for (const url of ['https://sebastixpasdev.prod.page/', 'warpath://client.evil/', 'warpath://client:123/', 'warpath://user@client/', 'warpath:/client/', 'javascript:alert(1)', 'file:///tmp/x', 'not a url']) assert.equal(appUrl(url), null, url);
});

test('only explicit GitHub project link can open externally', () => {
  assert.equal(isExternalUrl('https://github.com/Sebastixpas/WARPATH'), true);
  for (const url of ['https://github.com/other/project', 'https://github.com.evil.test/Sebastixpas/WARPATH', 'https://github.com:444/Sebastixpas/WARPATH', 'mailto:a@example.com', 'https://evil@github.com/Sebastixpas/WARPATH']) assert.equal(isExternalUrl(url), false, url);
});
