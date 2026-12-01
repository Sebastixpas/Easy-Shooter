// Modos de juego. Cada modo elige una variante de mapa (layout) y fija reglas.
//  - tickets: puntos de cada equipo (en TDM equivalen a "bajas restantes")
//  - flags:   si el modo usa banderas
//  - vehicles: 'none' | 'light' | 'heavy'
//  - capSpeed: multiplicador de la velocidad de captura
//  - bots / maxHumans: valores por defecto de una sala

export const MODES = {
  conquest_small: {
    id: 'conquest_small', name: 'Conquista pequeña', layout: 'small', tickets: 300, flags: true,
    vehicles: 'light', capSpeed: 1, bots: 8, maxHumans: 24,
    desc: 'Controla 3 banderas. Quien tenga la mayoría desangra los tickets del rival.',
  },
  conquest_large: {
    id: 'conquest_large', name: 'Conquista grande', layout: 'large', tickets: 500, flags: true,
    vehicles: 'heavy', capSpeed: 1, bots: 14, maxHumans: 32,
    desc: 'Mapa enorme con 5 banderas y muchos vehículos. Guerra total.',
  },
  domination: {
    id: 'domination', name: 'Dominación', layout: 'dom', tickets: 200, flags: true,
    vehicles: 'none', capSpeed: 1.7, bots: 8, maxHumans: 20,
    desc: 'Infantería pura en una zona compacta: 3 banderas que se capturan rápido.',
  },
  tdm: {
    id: 'tdm', name: 'Combate por equipos', layout: 'tdm', tickets: 75, flags: false,
    vehicles: 'none', capSpeed: 1, bots: 6, maxHumans: 16,
    desc: 'Sin banderas: el primer equipo en llegar a 75 bajas gana. Zona reducida del mapa.',
  },
};

export const MODE_ORDER = ['conquest_small', 'conquest_large', 'domination', 'tdm'];
export function getMode(id) { return MODES[id] || null; }
