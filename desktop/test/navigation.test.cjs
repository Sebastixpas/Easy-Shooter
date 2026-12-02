'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { isAppUrl, isExternalUrl } = require('../navigation.cjs');

test('same HTTPS origin supports app, login and game routes', () => {
  for (const url of ['https://sebastixpasdev.prod.page/app/#/login', 'https://sebastixpasdev.prod.page/play.html?room=1', 'https://sebastixpasdev.prod.page/']) assert.equal(isAppUrl(url), true, url);
});

test('navigation rejects spoofed hosts, protocols, ports, credentials and malformed URLs', () => {
  for (const url of ['http://sebastixpasdev.prod.page/', 'https://sebastixpasdev.prod.page.evil.test/', 'https://sebastixpasdev.prod.page:444/', 'https://evil@sebastixpasdev.prod.page/', 'javascript:alert(1)', 'file:///tmp/x', 'not a url']) assert.equal(isAppUrl(url), false, url);
});

test('only explicit GitHub project link can open externally', () => {
  assert.equal(isExternalUrl('https://github.com/Sebastixpas/Easy-Shooter'), true);
  for (const url of ['https://github.com/other/project', 'https://github.com.evil.test/Sebastixpas/Easy-Shooter', 'https://github.com:444/Sebastixpas/Easy-Shooter', 'mailto:a@example.com', 'https://evil@github.com/Sebastixpas/Easy-Shooter']) assert.equal(isExternalUrl(url), false, url);
});
