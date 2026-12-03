// Utilidades de test: cliente WS simulado para Game
import { Game } from '../server/game.js';

export function mkGame(mode = 'conquest_small', opts = {}) {
  return new Game({ id: 't', rotation: [{ map: 'colinas', mode }], botsPerTeam: 0, ...opts });
}
export function join(g, name = 'J', team = null) {
  const sent = [];
  const ws = { readyState: 1, bufferedAmount: 0, send: (m) => sent.push(JSON.parse(m)) };
  const client = g.addClient(ws);
  g.onMessage(client, { t: 'join', name });
  const p = client.player;
  if (team !== null && p.team !== team) { p.team = team; }
  p.deadUntil = 0;
  return { client, p, sent, msg: (m) => g.onMessage(client, m), last: (t) => [...sent].reverse().find((x) => x.t === t) };
}
export const unlimit = (p) => { p.rl = {}; };
