// Gestor de salas: cada sala es una partida independiente con su propio modo y rotación de mapas.
import { Game } from './game.js';
import { MAP_ORDER } from '../shared/maps.js';

// Salas por defecto. Cada una rota por los 5 mapas (la sala vacía no consume CPU).
export function defaultRoomConfigs() {
  return [
    { id: 'conquista', name: 'Conquista pequeña · Rotación', modes: ['conquest_small'] },
    { id: 'conquista-grande', name: 'Conquista grande · Rotación', modes: ['conquest_large'] },
    { id: 'dominacion', name: 'Dominación · Rotación', modes: ['domination'] },
    { id: 'tdm', name: 'Combate por equipos · Rotación', modes: ['tdm'] },
    { id: 'mix', name: 'Mixto · Todos los modos', modes: ['conquest_small', 'tdm', 'conquest_large', 'domination'] },
  ];
}

function buildRotation(cfg) {
  const rot = [];
  const maps = cfg.maps?.length ? cfg.maps : MAP_ORDER;
  if (cfg.modes.length === 1) for (const m of maps) rot.push({ map: m, mode: cfg.modes[0] });
  else maps.forEach((m, i) => rot.push({ map: m, mode: cfg.modes[i % cfg.modes.length] }));
  return rot;
}

export class RoomManager {
  constructor({ db, botsPerTeam, botSkill, maxHumans, configs } = {}) {
    this.rooms = new Map();
    for (const cfg of configs || defaultRoomConfigs()) {
      const g = new Game({
        id: cfg.id, name: cfg.name, db, rotation: buildRotation(cfg), botsPerTeam, botSkill, maxHumans,
        startIndex: 0,
      });
      this.rooms.set(cfg.id, g);
    }
    this.defaultId = [...this.rooms.keys()][0];
  }
  get(id) { return this.rooms.get(id) || null; }
  default() { return this.rooms.get(this.defaultId); }
  list() { return [...this.rooms.values()].map((g) => g.status()); }
  destroy() { for (const g of this.rooms.values()) g.destroy(); }
  totalHumans() { let n = 0; for (const g of this.rooms.values()) n += g.humanCount(); return n; }
}
