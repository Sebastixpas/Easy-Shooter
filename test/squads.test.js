import test from 'node:test';
import assert from 'node:assert/strict';
import { mkGame, join } from './helpers-game.js';
import { SQUAD } from '../shared/constants.js';

const team0 = (g, n) => Array.from({ length: n }, (_, i) => join(g, 'S' + i, 0));
const free = (c) => { c.p.rl = {}; };

test('escuadrón: crear, unirse (máx. 4), líder y reasignación', () => {
  const g = mkGame('domination');
  try {
    const c = team0(g, 5);
    c[0].msg({ t: 'squad_create' });
    assert.equal(c[0].p.squad, 1);
    for (let i = 1; i < 5; i++) { free(c[i]); c[i].msg({ t: 'squad_join', sq: 1 }); }
    assert.deepEqual(g.squads[0].get(1).members, [c[0].p.id, c[1].p.id, c[2].p.id, c[3].p.id]);
    assert.equal(c[4].p.squad, 0);
    assert.equal(c[4].last('squad_err').r, 'squad_full');
    // el líder sale → pasa al siguiente
    free(c[0]); c[0].msg({ t: 'squad_leave' });
    assert.equal(g.squads[0].get(1).members[0], c[1].p.id);
    assert.equal(c[0].p.squad, 0);
    // el hueco permite entrar al quinto
    free(c[4]); c[4].msg({ t: 'squad_join', sq: 1 });
    assert.equal(c[4].p.squad, 1);
    // desconexión del líder: se reasigna
    g.removeClient(c[1].client);
    assert.equal(g.squads[0].get(1).members[0], c[2].p.id);
    // un escuadrón vacío desaparece
    for (const i of [2, 3, 4]) { free(c[i]); c[i].msg({ t: 'squad_leave' }); }
    assert.equal(g.squads[0].size, 0);
    // la lista se difunde
    assert.ok(c[2].last('squads'));
  } finally { g.destroy(); }
});

test('escuadrón: no se une a escuadrones del otro equipo ni a inexistentes; bots no cuentan', () => {
  const g = mkGame('domination');
  try {
    const a = join(g, 'A', 0), b = join(g, 'B', 1);
    a.msg({ t: 'squad_create' });
    b.msg({ t: 'squad_join', sq: 1 });
    assert.equal(b.p.squad, 0);
    assert.equal(b.last('squad_err').r, 'bad_squad');
    const bot = g.newPlayer('bot', 0, true);
    g.onMessage({ player: bot }, { t: 'squad_join', sq: 1 });   // los mensajes de bots se ignoran
    assert.ok(!g.squads[0].get(1).members.includes(bot.id));
  } finally { g.destroy(); }
});

test('escuadrón: mensajes malformados y límite de frecuencia', () => {
  const g = mkGame('domination');
  try {
    const a = join(g, 'A', 0);
    for (const bad of [null, 5, 'x', [], {}, { t: 5 }, { t: 'squad_join' }, { t: 'squad_join', sq: 'a' }, { t: 'squad_join', sq: 1.5 },
      { t: 'squad_join', sq: -1 }, { t: 'squad_join', sq: 99 }, { t: 'squad_join', sq: {} }, { t: 'squad_mark', x: 'a', z: 1 },
      { t: 'squad_mark', x: NaN, z: 1 }, { t: 'ammo', type: {} }, { t: 'ammo', type: '__proto__' }, { t: 'aps', on: 'si' }, { t: 'smoke', extra: 1 }]) {
      assert.doesNotThrow(() => { free(a); g.onMessage(a.client, bad); });
    }
    assert.equal(a.p.squad, 0);
    // frecuencia: 10 creaciones/abandonos instantáneos → solo la primera se procesa
    free(a);
    a.msg({ t: 'squad_create' });
    a.msg({ t: 'squad_leave' });
    assert.equal(a.p.squad, 1, 'el leave inmediato se ignora por frecuencia');
    // campos desconocidos se ignoran
    free(a); a.msg({ t: 'squad_leave', evil: '<script>', sq: 7 });
    assert.equal(a.p.squad, 0);
  } finally { g.destroy(); }
});

test('marcador del líder: solo líder, solo su escuadrón, caduca y 1 activo', () => {
  const g = mkGame('domination');
  try {
    const [a, b, c] = team0(g, 3);
    const out = join(g, 'O', 0);
    a.msg({ t: 'squad_create' });
    free(b); b.msg({ t: 'squad_join', sq: 1 });
    b.msg({ t: 'squad_mark', x: 5, z: 5 });
    assert.ok(!a.last('squad_mark'), 'un miembro sin liderazgo no marca');
    assert.equal(b.last('squad_err').r, 'not_leader');
    free(a); a.msg({ t: 'squad_mark', x: 10, z: 20 });
    assert.equal(a.last('squad_mark').x, 10);
    assert.equal(b.last('squad_mark').z, 20);
    assert.equal(b.last('squad_mark').ttl, SQUAD.markTtl);
    assert.ok(!c.last('squad_mark') && !out.last('squad_mark'));
    // fuera del mapa
    free(a); a.msg({ t: 'squad_mark', x: 99999, z: 0 });
    assert.equal(g.squads[0].get(1).mark.x, 10);
    // un único marcador activo: el nuevo reemplaza
    free(a); a.msg({ t: 'squad_mark', x: 1, z: 2 });
    assert.deepEqual([g.squads[0].get(1).mark.x, g.squads[0].get(1).mark.z], [1, 2]);
    // un recién llegado recibe el marcador vigente
    free(c); c.msg({ t: 'squad_join', sq: 1 });
    assert.equal(c.last('squad_mark').x, 1);
    // caducidad
    g.squads[0].get(1).mark.until = 0;
    g.updateSquadMarks(1e9);
    assert.equal(g.squads[0].get(1).mark, null);
    assert.equal(a.last('squad_mark').clear, 1);
  } finally { g.destroy(); }
});

test('aparecer en compañero: vivo, sin enemigos a <25 m y sin vehículo en movimiento', () => {
  const g = mkGame('conquest_small');
  try {
    const a = join(g, 'A', 0), b = join(g, 'B', 0), e = join(g, 'E', 1);
    a.msg({ t: 'squad_create' }); free(b); b.msg({ t: 'squad_join', sq: 1 });
    const dep = (c, sp) => { c.p.deadUntil = 0; c.msg({ t: 'deploy', cls: 'assault', pri: 'ar74', sec: 'p9', sight: 'iron', sp }); };
    // el compañero está muerto → cae a la base
    dep(b, 'squad');
    assert.ok(b.p.alive);
    assert.equal(b.last('squad_err').r, 'spawn_blocked');
    // A vivo en un punto, sin enemigos
    dep(a, 'base');
    a.p.x = 30; a.p.z = 30; a.p.y = 0;
    e.p.alive = true; e.p.x = 120; e.p.z = 120;
    b.p.alive = false; b.sent.length = 0;
    dep(b, 'squad');
    assert.equal(b.last('spawn').at, a.p.id);
    assert.ok(Math.hypot(b.p.x - 30, b.p.z - 30) <= 5, 'aparece junto al compañero');
    // enemigo a 10 m → bloqueado
    e.p.x = 38; e.p.z = 30;
    b.p.alive = false; b.sent.length = 0;
    dep(b, 'squad');
    assert.equal(b.last('squad_err').r, 'spawn_blocked');
    assert.ok(!b.last('spawn').at);
    // exactamente fuera de 25 m → permitido
    e.p.x = 30 + 26; e.p.z = 30;
    b.p.alive = false; dep(b, 'squad');
    assert.equal(b.last('spawn').at, a.p.id);
    // compañero en vehículo en movimiento → bloqueado; parado → permitido
    const v = g.vehicles.find((x) => x.team === 0);
    v.seats[0] = a.p.id; a.p.vehicle = { id: v.id, seat: 0 }; v.speed = 8; a.p.x = v.x; a.p.z = v.z;
    e.p.x = 500; e.p.z = 500;
    b.p.alive = false; b.sent.length = 0; dep(b, 'squad');
    assert.equal(b.last('squad_err').r, 'spawn_blocked');
    v.speed = 0; b.p.alive = false; b.sent.length = 0; dep(b, 'squad');
    assert.equal(b.last('spawn').at, a.p.id);
    // sin escuadrón no se puede usar 'squad'
    const lone = join(g, 'L', 0);
    dep(lone, 'squad');
    assert.equal(lone.last('squad_err').r, 'spawn_blocked');
  } finally { g.destroy(); }
});

test('bonificación de XP del 10 % cerca de compañeros, con tope', () => {
  const g = mkGame('domination');
  try {
    const a = join(g, 'A', 0), b = join(g, 'B', 0);
    a.p.alive = b.p.alive = true; a.p.x = b.p.x = 0; a.p.z = 0; b.p.z = 10;
    assert.equal(g.addScore(a.p, 100), 0, 'sin escuadrón: sin bonus');
    a.msg({ t: 'squad_create' }); free(b); b.msg({ t: 'squad_join', sq: 1 });
    a.p.score = 0;
    assert.equal(g.addScore(a.p, 100), 10);
    assert.equal(a.p.score, 110);
    b.p.z = 100;   // lejos
    assert.equal(g.addScore(a.p, 100), 0);
    b.p.z = 10; b.p.alive = false;   // muerto
    assert.equal(g.addScore(a.p, 100), 0);
    b.p.alive = true;
    a.p.squadBonus = SQUAD.bonusCapPerMatch - 3;
    assert.equal(g.addScore(a.p, 200), 3, 'tope por partida');
    assert.equal(g.addScore(a.p, 200), 0);
    const bot = g.newPlayer('bot', 0, true);
    assert.equal(g.addScore(bot, 100), 0);
  } finally { g.destroy(); }
});
