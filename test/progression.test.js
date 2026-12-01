import test from 'node:test';
import assert from 'node:assert/strict';
import { WEAPONS, SIGHTS, BARRELS, GRIPS, VEHICLES, CLASSES } from '../shared/weapons.js';
import {
  MAX_LEVEL, xpForLevel, levelFromXp, rankName, matchXp, UNLOCKS, isUnlocked, unlocksAtLevel,
  unlockedForLevel, restrictLoadout, loadoutProblems,
} from '../shared/progression.js';

test('curva de XP: monótona y consistente con levelFromXp', () => {
  assert.equal(xpForLevel(1), 0);
  for (let n = 2; n <= MAX_LEVEL; n++) {
    assert.ok(xpForLevel(n) > xpForLevel(n - 1));
    assert.equal(levelFromXp(xpForLevel(n)).level, n);
    assert.equal(levelFromXp(xpForLevel(n) - 1).level, n - 1);
  }
  const l = levelFromXp(xpForLevel(5) + 10);
  assert.equal(l.level, 5);
  assert.equal(l.xpIntoLevel, 10);
  assert.equal(l.xpToNext, xpForLevel(6) - xpForLevel(5) - 10);
  assert.deepEqual(levelFromXp(1e12), { level: MAX_LEVEL, xpIntoLevel: 0, xpToNext: 0 });
  assert.equal(levelFromXp(-5).level, 1);
});

test('rangos por tramos de nivel', () => {
  assert.equal(rankName(1), 'Recluta');
  assert.equal(rankName(3), 'Soldado');
  assert.equal(rankName(100), 'General');
  assert.ok(rankName(50));
});

test('matchXp: bonus de victoria, tope y mínimo de tiempo', () => {
  assert.equal(matchXp({ score: 1000, win: false, seconds: 600 }), 580);
  assert.equal(matchXp({ score: 1000, win: true, seconds: 600 }), 1080);
  assert.equal(matchXp({ score: 100, win: true, seconds: 5 }), 0);
  assert.ok(matchXp({ score: 1e9, win: true, seconds: 1e9 }) <= 4000);
});

test('UNLOCKS cubre todo el catálogo salvo vmg/rpg', () => {
  for (const id of Object.keys(WEAPONS)) {
    if (id === 'vmg' || id === 'rpg') assert.equal(UNLOCKS.weapons[id], undefined);
    else assert.ok(UNLOCKS.weapons[id].level >= 1, id);
  }
  for (const id of Object.keys(SIGHTS)) assert.ok(UNLOCKS.sights[id]);
  for (const id of Object.keys(BARRELS)) assert.ok(UNLOCKS.barrels[id]);
  for (const id of Object.keys(GRIPS)) assert.ok(UNLOCKS.grips[id]);
  for (const id of Object.keys(VEHICLES)) assert.ok(UNLOCKS.vehicles[id]);
  // cada clase tiene una primera arma gratis
  for (const c of Object.values(CLASSES)) assert.equal(UNLOCKS.weapons[c.primaries[0]].level, 1);
});

test('isUnlocked / unlocksAtLevel', () => {
  assert.equal(isUnlocked(1, 'weapon', 'ar74'), true);
  assert.equal(isUnlocked(1, 'weapon', 'ar416'), false);
  assert.equal(isUnlocked(8, 'weapon', 'ar416'), true);
  assert.equal(isUnlocked(1, 'weapon', 'rpg'), true);
  assert.equal(isUnlocked(1, 'class', 'recon'), true);
  assert.equal(isUnlocked(1, 'vehicle', 'tank'), false);
  assert.equal(isUnlocked(3, 'vehicle', 'tank'), true);
  assert.equal(isUnlocked(99, 'weapon', 'inventada'), false);
  const at8 = unlocksAtLevel(8).map((u) => `${u.kind}:${u.id}`);
  assert.ok(at8.includes('sight:holo') && at8.includes('weapon:ar416'));
  assert.equal(unlocksAtLevel(1).length > 5, true);
});

test('restrictLoadout sustituye lo bloqueado', () => {
  const u1 = unlockedForLevel(1);
  const lo = restrictLoadout(u1, { cls: 'assault', pri: 'ar416', sec: 'r44', sight: 'acog', barrel: 'suppressor', grip: 'laser' });
  assert.deepEqual(lo, { cls: 'assault', pri: 'ar74', sec: 'p9', sight: 'iron', barrel: 'none', grip: 'none' });
  assert.deepEqual(loadoutProblems(u1, lo), []);
  assert.equal(restrictLoadout(u1, { cls: 'nada' }), null);
  // el francotirador usa su mira 8x por defecto aunque no esté desbloqueada
  const rc = restrictLoadout(u1, { cls: 'recon' });
  assert.equal(rc.pri, 'sr338');
  assert.equal(rc.sight, 'x8');
});
