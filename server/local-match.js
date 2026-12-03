// Partida local de WARPATH: sin cuentas ni progreso, una sola sala que configura quien la crea.
import { MAPS, MAP_ORDER } from '../shared/maps.js';
import { MODES, MODE_ORDER } from '../shared/modes.js';

// Niveles de bots: skill escala reacción y puntería (ver server/bots.js).
export const BOT_LEVELS = Object.freeze({
  facil:   { name: 'Fácil',   skill: 0.4 },
  normal:  { name: 'Normal',  skill: 0.8 },
  dificil: { name: 'Difícil', skill: 1.0 },
  experto: { name: 'Experto', skill: 1.3 },
});
export const DEFAULT_LOCAL = Object.freeze({ map: 'colinas', mode: 'conquest_small', botLevel: 'normal', botsPerTeam: null, maxHumans: null, port: 3000 });

const pick = (v, allowed, fallback) => (allowed.includes(v) ? v : fallback);
const intIn = (v, min, max, fallback) => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
};

// Valida cualquier entrada (UI, línea de órdenes, JSON) y devuelve siempre una configuración segura.
export function normalizeLocalConfig(input = {}) {
  const src = input && typeof input === 'object' ? input : {};
  const mode = pick(src.mode, MODE_ORDER, DEFAULT_LOCAL.mode);
  const map = pick(src.map, MAP_ORDER, DEFAULT_LOCAL.map);
  const botLevel = pick(src.botLevel, Object.keys(BOT_LEVELS), DEFAULT_LOCAL.botLevel);
  const m = MODES[mode];
  return {
    map, mode, botLevel,
    botsPerTeam: src.botsPerTeam === null || src.botsPerTeam === undefined || src.botsPerTeam === '' ? m.bots : intIn(src.botsPerTeam, 0, 20, m.bots),
    maxHumans: src.maxHumans === null || src.maxHumans === undefined || src.maxHumans === '' ? m.maxHumans : intIn(src.maxHumans, 1, 32, m.maxHumans),
    port: intIn(src.port, 1024, 65535, DEFAULT_LOCAL.port),
  };
}

// Convierte la configuración en lo que espera createWarpathServer({ local }).
// Una sola sala fija (sin rotación): el mapa y el modo elegidos se mantienen al terminar la ronda.
export function toServerLocal(cfg) {
  const c = normalizeLocalConfig(cfg);
  return {
    botsPerTeam: c.botsPerTeam,
    botSkill: BOT_LEVELS[c.botLevel].skill,
    maxHumans: c.maxHumans,
    room: { id: 'local', name: `Local · ${MAPS[c.map].name} · ${MODES[c.mode].name}`, modes: [c.mode], maps: [c.map] },
  };
}

// Lo que la interfaz necesita para dibujar el formulario (sin duplicar listas en el cliente).
export function describeLocalOptions() {
  return {
    maps: MAP_ORDER.map((id) => ({ id, name: MAPS[id].name })),
    modes: MODE_ORDER.map((id) => ({ id, name: MODES[id].name, bots: MODES[id].bots, maxHumans: MODES[id].maxHumans, desc: MODES[id].desc })),
    botLevels: Object.entries(BOT_LEVELS).map(([id, v]) => ({ id, name: v.name })),
    defaults: normalizeLocalConfig({}),
  };
}
