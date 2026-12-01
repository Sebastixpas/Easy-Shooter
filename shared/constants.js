// Constantes compartidas entre cliente y servidor
export const MAP_SEED = 20261201;
export const TICK_RATE = 30;      // simulación del servidor (Hz)
export const SNAP_RATE = 20;      // snapshots enviados (Hz)
export const MAP_LIMIT = 188;     // límite jugable (metros desde el centro)
export const STEP = 0.55;         // altura que se puede subir caminando

export const PL = {
  radius: 0.4,
  height: 1.8,
  crouchHeight: 1.25,
  eye: 1.62,
  crouchEye: 1.12,
  walk: 4.6,
  sprint: 7.2,
  crouchSpeed: 2.4,
  adsSpeed: 2.9,
  jump: 7.0,
  gravity: 22,
  maxHp: 100,
  regenDelay: 5,
  regenRate: 12,
};

export const TEAMS = [
  { name: 'EE.UU.', short: 'US', color: 0x3b82f6, css: '#4f8ff7' },
  { name: 'RUSIA', short: 'RU', color: 0xef4444, css: '#f05252' },
];

export const TICKETS = 300;
export const RESPAWN_TIME = 6;
export const SPAWN_PROTECT = 2.5;
export const ROUND_END_TIME = 15;
