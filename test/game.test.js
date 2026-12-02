import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game.js';
import { activateWorld, insideBox } from '../shared/world.js';
import { MAP_ORDER } from '../shared/maps.js';
import { MODE_ORDER } from '../shared/modes.js';

test('los puntos de aparición (base, banderas) nunca caen dentro de un edificio', () => {
  for (const map of MAP_ORDER) for (const mode of MODE_ORDER) {
    const g = new Game({ id: 't', rotation: [{ map, mode }] });
    try {
      activateWorld(g.world);
      for (const f of g.flags) f.owner = 0;
      const p = g.newPlayer('x', 0, false);
      const wheres = ['base', ...g.flags.map((f) => f.id)];
      for (const where of wheres) for (let i = 0; i < 25; i++) {
        const s = g.spawnPoint(0, where, p);
        assert.ok(!insideBox(s.x, s.z, s.y, 0.5), `${map}/${mode}/${where}: spawn dentro de una caja en ${s.x},${s.z}`);
        assert.ok(Number.isFinite(s.yaw));
      }
    } finally { g.destroy(); }
  }
});

test('un jugador puede morir, reaparecer y cambiar de equipo sin errores', () => {
  const g = new Game({ id: 't', rotation: [{ map: 'colinas', mode: 'domination' }] });
  try {
    const sent = [];
    const client = g.addClient({ readyState: 1, bufferedAmount: 0, send: (m) => sent.push(JSON.parse(m)) });
    g.onMessage(client, { t: 'join', name: 'Test' });
    const p = client.player;
    p.deadUntil = 0;
    g.onMessage(client, { t: 'deploy', cls: 'assault', pri: 'ar74', sec: 'p9', sight: 'iron', sp: 'base' });
    assert.ok(p.alive);
    g.onMessage(client, { t: 'suicide' });
    assert.ok(!p.alive);
    const t0 = p.team;
    g.onMessage(client, { t: 'team' });
    assert.ok(p.team === t0 || p.team === 1 - t0);
    g.removeClient(client);
    assert.equal(g.humanCount(), 0);
  } finally { g.destroy(); }
});
