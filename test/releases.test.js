import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clientVersionPolicy, compareVersions, SUPPORTED_PLATFORMS } from '../server/client-version.js';

const desktop = JSON.parse(readFileSync(new URL('../desktop/package.json', import.meta.url), 'utf8'));
const gradle = readFileSync(new URL('../android-app/app/build.gradle', import.meta.url), 'utf8');

test('cada plataforma recibe su propio archivo con la misma versión', () => {
  const names = {};
  for (const p of SUPPORTED_PLATFORMS) {
    const r = clientVersionPolicy({}, p);
    assert.match(r.downloadUrl, /^https:\/\/github\.com\/Sebastixpas\/WARPATH\/releases\/download\/v\d+\.\d+\.\d+\//, p);
    assert.ok(r.downloadUrl.includes(`/v${r.latestVersion}/`), `${p}: la carpeta debe ser la de la versión anunciada`);
    names[p] = r.downloadUrl.split('/').pop();
  }
  assert.match(names['linux-x64'], /\.AppImage$/);
  assert.match(names['win32-x64'], /^WARPATH-Setup-.*\.exe$/);
  assert.match(names.android, /\.apk$/);
});

test('plataformas desconocidas o maliciosas no reciben enlace', () => {
  for (const p of ['darwin-arm64', '../../etc/passwd', '', 'linux-x64;rm -rf', 'LINUX-X64', ' linux-x64']) {
    assert.equal(clientVersionPolicy({}, p).downloadUrl, null, String(p));
  }
  // Sin plataforma indicada se asume Linux (compatibilidad con la AppImage 1.1.x, que no enviaba más datos).
  assert.ok(clientVersionPolicy({}).downloadUrl.endsWith('.AppImage'));
});

test('una versión no publicada no se anuncia con enlace (evita un enlace roto)', () => {
  const r = clientVersionPolicy({ LATEST_VERSION: '9.9.9', MIN_VERSION: '1.1.0' }, 'linux-x64');
  assert.equal(r.latestVersion, '9.9.9');
  assert.equal(r.downloadUrl, null);
});

test('manifiesto inconsistente (mínima > última) vuelve a valores seguros', () => {
  const r = clientVersionPolicy({ LATEST_VERSION: '1.0.0', MIN_VERSION: '2.0.0' }, 'android');
  assert.equal(compareVersions(r.latestVersion, r.minimumVersion) >= 0, true);
});

test('la versión publicada por el servidor no es menor que la del paquete de escritorio', () => {
  const r = clientVersionPolicy({}, 'linux-x64');
  assert.ok(compareVersions(r.latestVersion, desktop.version) >= 0,
    `el servidor anuncia ${r.latestVersion} pero el escritorio ya es ${desktop.version}: súbela en server/client-version.js`);
});

test('Android toma versionName/versionCode de desktop/package.json (una sola fuente de verdad)', () => {
  assert.match(gradle, /desktop\/package\.json/);
  assert.match(gradle, /versionCode computedVersionCode/);
  assert.match(gradle, /versionName pkg\.version/);
});

test('versionCode de Android: creciente, sin colisiones y dentro de 32 bits para toda versión aceptada', () => {
  const code = (v) => { const [a, b, c] = v.split('.').map(Number); return a * 1_000_000 + b * 1_000 + c; };
  const ordered = ['0.0.1', '1.3.1', '1.4.0', '1.4.1', '1.10.0', '1.999.999', '2.0.0', '2.0.1', '2146.999.999'];
  for (let i = 1; i < ordered.length; i++) {
    assert.equal(compareVersions(ordered[i], ordered[i - 1]), 1, `${ordered[i - 1]} < ${ordered[i]} para el servidor`);
    assert.ok(code(ordered[i]) > code(ordered[i - 1]), `${ordered[i - 1]} -> ${ordered[i]}`);
  }
  assert.ok(code('2146.999.999') <= 2_147_483_647, 'cabe en el int de 32 bits de Android');
  // Lo que el contrato rechaza es justo lo que desbordaría o colisionaría.
  for (const bad of ['2147.0.0', '2148.0.0', '9999.0.0', '1.1000.0', '1.0.1000', '01.2.3', '1.02.3', '1.2.3.4', '1.2', 'v1.2.3', '-1.0.0']) {
    assert.equal(compareVersions(bad, '1.0.0'), null, bad);
  }
});

test('el identificador de aplicación nunca cambia entre versiones (si cambiara, no habría actualización)', () => {
  assert.equal(desktop.build.appId, 'com.sebastixpas.warpath');
  assert.match(gradle, /applicationId 'dev\.sebastixpas\.easyshooter'/);
  assert.match(desktop.build.nsis.guid, /^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$/);
  assert.equal(desktop.build.nsis.perMachine, false, 'instalación por usuario: no exige permisos de administrador al actualizar');
});
