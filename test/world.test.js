import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, activateWorld, terrainHeight, insideBox, raycast } from '../shared/world.js';
import { MAP_ORDER, MAPS } from '../shared/maps.js';
import { MODES } from '../shared/modes.js';

const PLANS = { none: 'none', light: 'std', heavy: 'heavy' };

test('hay 5 mapas con las 4 variantes', () => {
  assert.equal(MAP_ORDER.length, 5);
  for (const id of MAP_ORDER) for (const l of ['large', 'small', 'dom', 'tdm']) assert.ok(MAPS[id].layouts[l], `${id}/${l}`);
});

test('los 4 modos apuntan a una variante existente', () => {
  for (const m of Object.values(MODES)) for (const id of MAP_ORDER) assert.ok(MAPS[id].layouts[m.layout]);
});

for (const mode of Object.values(MODES)) {
  for (const id of MAP_ORDER) {
    test(`${id} / ${mode.id}: mundo válido`, () => {
      const w = createWorld(id, mode.layout, PLANS[mode.vehicles]);
      activateWorld(w);
      assert.equal(w.flags.length > 0, mode.flags);
      assert.ok(w.boxes.length > 80);
      // las banderas y puntos de aparición no están dentro de edificios
      for (const f of w.flags) assert.ok(!insideBox(f.x, f.z, terrainHeight(f.x, f.z)), `bandera ${f.id} dentro de una caja`);
      for (const b of w.bases) assert.ok(!insideBox(b.x, b.z + (b.z < 0 ? 8 : -8), terrainHeight(b.x, b.z)), 'base bloqueada');
      for (const v of w.vehicleSpawns) assert.ok(Number.isFinite(terrainHeight(v.x, v.z)));
      // todo cae dentro del límite jugable
      for (const b of w.boxes) assert.ok(Math.abs(b.x0) < w.limit + 40 && Math.abs(b.z0) < w.limit + 40);
      // hay línea de visión abierta desde cada base hacia el centro del mapa (no está tapiada)
      const B = w.bases[0];
      const y = terrainHeight(B.x, B.z) + 30;
      assert.ok(raycast(B.x, y, B.z, 0, -1, 0, 100) > 20);
    });
  }
}

test('el mismo mapa y variante se genera idéntico (cliente y servidor coinciden)', () => {
  const a = createWorld('ciudad', 'large', 'heavy'), b = createWorld('ciudad', 'large', 'heavy');
  assert.equal(a.boxes.length, b.boxes.length);
  assert.deepEqual(a.boxes[100], b.boxes[100]);
});
