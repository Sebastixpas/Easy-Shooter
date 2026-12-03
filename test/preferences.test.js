import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, DEFAULT_BINDINGS, BINDING_LABELS, PRESETS, OPTIONS, RANGES, normalizeSettings, validKey } from '../shared/preferences.js';

const NEW_KEYS = ['shadows', 'renderScale', 'aa', 'particles', 'drawDistance', 'brightness', 'minimapRotate', 'minimapZoom', 'hudScale', 'showFps'];

test('los valores por defecto son un punto fijo de normalizeSettings', () => {
  assert.deepEqual(normalizeSettings(DEFAULT_SETTINGS), { ...DEFAULT_SETTINGS, bindings: { ...DEFAULT_BINDINGS } });
  assert.deepEqual(normalizeSettings(undefined), normalizeSettings({}));
  for (const bad of [null, 5, 'x', [], true]) assert.deepEqual(normalizeSettings(bad), normalizeSettings({}));
});

test('claves nuevas con los defectos pedidos', () => {
  const d = DEFAULT_SETTINGS;
  assert.deepEqual([d.shadows, d.renderScale, d.aa, d.particles, d.drawDistance, d.brightness, d.minimapRotate, d.minimapZoom, d.hudScale, d.showFps],
    ['low', 1, false, 'med', 'mid', 1, true, 2, 1, false]);
  for (const k of NEW_KEYS) assert.ok(k in normalizeSettings({}), k);
});

test('valores fuera de rango se acotan', () => {
  const n = normalizeSettings({ renderScale: 9, brightness: -3, hudScale: 99, sens: 0, fov: 500 });
  assert.equal(n.renderScale, 1.5); assert.equal(n.brightness, 0.7); assert.equal(n.hudScale, 1.3);
  assert.equal(n.sens, 0.2); assert.equal(n.fov, 100);
  const m = normalizeSettings({ renderScale: 0.01, brightness: 50, hudScale: -1 });
  assert.equal(m.renderScale, 0.5); assert.equal(m.brightness, 1.3); assert.equal(m.hudScale, 0.8);
  assert.equal(normalizeSettings({ renderScale: 0.75 }).renderScale, 0.75);
  for (const k of Object.keys(RANGES)) assert.ok(RANGES[k][0] < RANGES[k][1]);
});

test('tipos inválidos vuelven al defecto', () => {
  const bad = { shadows: 'ultra', renderScale: '1.2', aa: 'yes', particles: 7, drawDistance: null, brightness: NaN, minimapRotate: 0, minimapZoom: 4, hudScale: Infinity, showFps: 'true', quality: 'ultra' };
  const n = normalizeSettings(bad);
  for (const k of [...NEW_KEYS, 'quality']) assert.equal(n[k], DEFAULT_SETTINGS[k], k);
  assert.equal(normalizeSettings({ minimapZoom: '3' }).minimapZoom, 2);
  assert.equal(normalizeSettings({ minimapZoom: 3 }).minimapZoom, 3);
  assert.equal(normalizeSettings({ minimapZoom: 2.5 }).minimapZoom, 2);
});

test('valores válidos enumerados y booleanos se conservan', () => {
  const n = normalizeSettings({ shadows: 'high', aa: true, particles: 'high', drawDistance: 'far', minimapRotate: false, minimapZoom: 1, showFps: true, quality: 'low' });
  assert.deepEqual([n.shadows, n.aa, n.particles, n.drawDistance, n.minimapRotate, n.minimapZoom, n.showFps, n.quality], ['high', true, 'high', 'far', false, 1, true, 'low']);
  for (const [k, list] of Object.entries(OPTIONS)) assert.ok(list.includes(DEFAULT_SETTINGS[k]), k);
});

test('ajustes antiguos sin claves nuevas siguen siendo válidos', () => {
  const old = { sens: 1.4, fov: 90, vol: .5, quality: 'high', invert: true, adsToggle: true, sfx: .3, amb: .2, music: 0, bindings: { forward: 'KeyI', back: 'KeyK', left: 'KeyJ', right: 'KeyL' } };
  const n = normalizeSettings(old);
  assert.equal(n.sens, 1.4); assert.equal(n.fov, 90); assert.equal(n.quality, 'high'); assert.equal(n.invert, true); assert.equal(n.music, 0);
  for (const k of NEW_KEYS) assert.equal(n[k], DEFAULT_SETTINGS[k]);
  assert.equal(n.bindings.forward, 'KeyI'); assert.equal(n.bindings.minimapZoom, 'KeyM');
  assert.deepEqual(normalizeSettings(n), n);   // idempotente
  // un guardado antiguo ya con todas las teclas históricas conserva sus atajos aunque la tecla por defecto de una acción nueva ya esté en uso
  const legacy = { ...DEFAULT_BINDINGS }; delete legacy.minimapZoom; legacy.use = 'KeyM';
  const l = normalizeSettings({ bindings: legacy });
  assert.equal(l.bindings.use, 'KeyM');
  assert.notEqual(l.bindings.minimapZoom, 'KeyM');
  assert.ok(validKey(l.bindings.minimapZoom));
  assert.equal(new Set(Object.values(l.bindings)).size, Object.keys(l.bindings).length);
});

test('bindings: todas las acciones con etiqueta, teclas válidas y sin duplicados', () => {
  const actions = Object.keys(DEFAULT_BINDINGS);
  assert.deepEqual(Object.keys(BINDING_LABELS).sort(), [...actions].sort());
  for (const a of actions) { assert.ok(validKey(DEFAULT_BINDINGS[a]), a); assert.ok(BINDING_LABELS[a].length > 2); }
  assert.equal(new Set(Object.values(DEFAULT_BINDINGS)).size, actions.length);
  for (const a of ['forward', 'back', 'left', 'right', 'sprint', 'jump', 'crouch', 'reload', 'swap', 'primary', 'secondary', 'gadgetWeapon', 'gadget', 'grenade', 'use', 'seat', 'chat', 'thirdperson', 'scoreboard'])
    assert.ok(actions.includes(a), `acción histórica ${a}`);
});

test('bindings duplicados o inválidos se restablecen', () => {
  const dup = normalizeSettings({ bindings: { forward: 'KeyZ', back: 'KeyZ' } });
  assert.deepEqual(dup.bindings, { ...DEFAULT_BINDINGS });
  const inv = normalizeSettings({ bindings: { forward: 'F13', back: 5, left: 'KeyJ' } });
  assert.equal(inv.bindings.forward, 'KeyW'); assert.equal(inv.bindings.back, 'KeyS'); assert.equal(inv.bindings.left, 'KeyJ');
  // chocar con la tecla de una acción nueva no invalida las históricas
  const clash = normalizeSettings({ bindings: { forward: 'KeyM' } });
  assert.equal(clash.bindings.forward, 'KeyM');
  assert.notEqual(clash.bindings.minimapZoom, 'KeyM');
  assert.equal(new Set(Object.values(clash.bindings)).size, Object.keys(clash.bindings).length);
  for (const b of [null, [], 'x', 3]) assert.deepEqual(normalizeSettings({ bindings: b }).bindings, { ...DEFAULT_BINDINGS });
});

test('PRESETS: movil, equilibrado y maximo son válidos y solo tocan claves gráficas', () => {
  assert.deepEqual(Object.keys(PRESETS).sort(), ['equilibrado', 'maximo', 'movil']);
  const graphic = new Set(['quality', 'shadows', 'renderScale', 'aa', 'particles', 'drawDistance', 'brightness']);
  for (const [name, p] of Object.entries(PRESETS)) {
    const applied = normalizeSettings({ ...DEFAULT_SETTINGS, ...p });
    for (const [k, v] of Object.entries(p)) { assert.ok(graphic.has(k), `${name}.${k} no es gráfica`); assert.deepEqual(applied[k], v, `${name}.${k} cambia al normalizar`); }
    assert.ok(p.quality && p.shadows && p.particles && p.drawDistance, name);
  }
  assert.ok(PRESETS.movil.renderScale < PRESETS.maximo.renderScale || PRESETS.maximo.renderScale >= 1);
  assert.equal(PRESETS.movil.shadows, 'off'); assert.equal(PRESETS.maximo.shadows, 'high');
  assert.ok(Object.isFrozen(PRESETS) && Object.isFrozen(PRESETS.movil));
});

test('el resultado es JSON puro serializable y no comparte referencias con los defectos', () => {
  const n = normalizeSettings({});
  assert.deepEqual(JSON.parse(JSON.stringify(n)), n);
  n.bindings.forward = 'KeyP';
  assert.equal(DEFAULT_BINDINGS.forward, 'KeyW');
});
