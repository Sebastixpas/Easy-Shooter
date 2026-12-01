// Catálogo de mapas. Cada mapa tiene tema visual, forma del terreno, estilo de construcción
// y varias VARIANTES de tamaño ("layouts"): large (conquista grande), small (conquista pequeña),
// dom (dominación) y tdm (combate por equipos, zona reducida del mismo mapa).
//
// Este archivo es datos puros: lo usan el servidor (mundo y colisiones), el cliente (render)
// y la base de datos (catálogo de mapas).

const hex = (n) => n;

// Disposición por defecto de cada variante. Los mapas pueden sobreescribir banderas por variante.
// Las bases siempre están en el eje Z (equipo 0 al norte, equipo 1 al sur) mirando al centro.
function layoutBase(limit, flags, r = 12) {
  const bz = limit - 23;
  return {
    limit,
    bases: [{ x: 0, z: -bz, yaw: Math.PI }, { x: 0, z: bz, yaw: 0 }],
    flags: flags.map(([x, z, rr], i) => ({ id: 'ABCDEFG'[i], x, z, r: rr || r })),
  };
}

const DEFAULT_FLAGS = {
  large: [[-190, -20], [-95, 35], [0, -12, 14], [95, 30], [190, -18]],
  small: [[-105, -12], [0, 14, 14], [105, -6]],
  dom: [[-52, -6], [0, 8, 11], [52, -4]],
  tdm: [],
};
const DEFAULT_LIMIT = { large: 270, small: 188, dom: 128, tdm: 108 };

function makeLayouts(over = {}) {
  const out = {};
  for (const k of ['large', 'small', 'dom', 'tdm']) {
    const o = over[k] || {};
    out[k] = layoutBase(o.limit || DEFAULT_LIMIT[k], o.flags || DEFAULT_FLAGS[k], o.r || 12);
  }
  return out;
}

export const MAPS = {
  colinas: {
    id: 'colinas', name: 'Colinas del Valle', style: 'town', seed: 20261201,
    desc: 'Valles verdes con pueblos de piedra y mucha cobertura. El mapa clásico: equilibrado para infantería y vehículos.',
    terrain: { scale: 1, freq: 1, ridge: 0, dune: 0, edge: 0.05 },
    theme: {
      sky: hex(0xaec3d6), fog: hex(0xaec3d6), fogNear: 40, fogFar: 300,
      hemiSky: hex(0xdfeeff), hemiGround: hex(0x6a5a40), hemi: 1.35, sun: hex(0xfff0d8), sunI: 2.2, sunPos: [80, 140, 50],
      grassA: hex(0x6f8a48), grassB: hex(0x87974f), dirt: hex(0x9c8a64), rock: hex(0x857d70), snow: hex(0xe8ecef),
      rockLine: 14, snowLine: 42, leaf: hex(0x3f6b34), trunk: hex(0x5a4330), treeShape: 'cone',
    },
    props: { town: 7, cover: 10, walls: 28, rocks: 70, trees: 190, bldColors: [0xcab79a, 0xb9a88c, 0x9c8f7c, 0xd6cbb5, 0x8d8273, 0xa89580], rockColors: [0x7c7c78, 0x8b8a84, 0x6e6d68, 0x928d82], wallColor: 0x9d968a },
    layouts: makeLayouts(),
  },

  dunas: {
    id: 'dunas', name: 'Dunas de Sirocco', style: 'town', seed: 77123,
    desc: 'Desierto abierto con dunas, aldeas de adobe y poca vegetación. Largas líneas de tiro: ideal para francotiradores y tanques.',
    terrain: { scale: 0.75, freq: 0.8, ridge: 0, dune: 5.5, edge: 0.04 },
    theme: {
      sky: hex(0xd8c6a0), fog: hex(0xd9c9a5), fogNear: 60, fogFar: 340,
      hemiSky: hex(0xfff2d0), hemiGround: hex(0x9a7a50), hemi: 1.5, sun: hex(0xffe2b0), sunI: 2.6, sunPos: [120, 120, 20],
      grassA: hex(0xd2b27a), grassB: hex(0xdcc08a), dirt: hex(0xb8956a), rock: hex(0x9b7e5e), snow: hex(0xf0e4c8),
      rockLine: 22, snowLine: 999, leaf: hex(0x7d8a45), trunk: hex(0x6b5233), treeShape: 'scrub',
    },
    props: { town: 6, cover: 9, walls: 34, rocks: 100, trees: 45, bldColors: [0xd9c29a, 0xcdb48a, 0xe0cba3, 0xc4a77c, 0xbf9f72], rockColors: [0x9b7a55, 0xa98a63, 0x8a6c48], wallColor: 0xbfa77c },
    layouts: makeLayouts({
      small: { flags: [[-100, -25], [4, 20, 14], [102, -15]] },
      large: { flags: [[-195, -35], [-100, 30], [-5, -20, 14], [100, 38], [195, -25]] },
    }),
  },

  nieve: {
    id: 'nieve', name: 'Paso Nevado', style: 'town', seed: 4408731,
    desc: 'Montañas nevadas con pinos y cabañas. El terreno irregular obliga a combates cercanos y emboscadas.',
    terrain: { scale: 1.9, freq: 1.1, ridge: 9, dune: 0, edge: 0.06 },
    theme: {
      sky: hex(0xc9d6e2), fog: hex(0xdbe5ee), fogNear: 25, fogFar: 230,
      hemiSky: hex(0xe9f2ff), hemiGround: hex(0x7d8794), hemi: 1.6, sun: hex(0xf3f6ff), sunI: 1.9, sunPos: [60, 110, 80],
      grassA: hex(0xe3ebf0), grassB: hex(0xcfdae2), dirt: hex(0x9aa0a4), rock: hex(0x6f7478), snow: hex(0xffffff),
      rockLine: 20, snowLine: 8, leaf: hex(0x2c4f3a), trunk: hex(0x4a3828), treeShape: 'cone',
    },
    props: { town: 5, cover: 9, walls: 22, rocks: 90, trees: 260, bldColors: [0x8a6a4a, 0x7a5c40, 0x9c7a56, 0x6f5238, 0xa88a66], rockColors: [0x6e7377, 0x7f8589, 0x5f6468], wallColor: 0x8d8f8f },
    layouts: makeLayouts({
      small: { flags: [[-100, 10], [0, -20, 14], [100, 14]] },
      large: { flags: [[-185, 15], [-95, -30], [0, 20, 14], [95, -28], [185, 12]] },
    }),
  },

  ciudad: {
    id: 'ciudad', name: 'Distrito Cero', style: 'urban', seed: 903311,
    desc: 'Una ciudad en ruinas: calles, rascacielos y combates calle por calle. Los vehículos mandan en las avenidas.',
    terrain: { scale: 0.12, freq: 1, ridge: 0, dune: 0, edge: 0.05 },
    theme: {
      sky: hex(0x9fb1c2), fog: hex(0xa9b6c2), fogNear: 30, fogFar: 260,
      hemiSky: hex(0xd6e4f2), hemiGround: hex(0x55545a), hemi: 1.4, sun: hex(0xfff1dc), sunI: 2.0, sunPos: [70, 130, 90],
      grassA: hex(0x8d8f8a), grassB: hex(0x9a9c96), dirt: hex(0x77746e), rock: hex(0x77746e), snow: hex(0xe8ecef),
      rockLine: 999, snowLine: 999, leaf: hex(0x4b6b3a), trunk: hex(0x4a3b2c), treeShape: 'cone',
      asphalt: hex(0x4a4b4e), block: 36, blockHalf: 12,
    },
    props: { cover: 14, rocks: 12, trees: 24, bldColors: [0x9a9ea4, 0xb4b0a8, 0x8c9096, 0xa7a29a, 0x7f858c, 0xc0b8a8], rockColors: [0x77746e, 0x888781], wallColor: 0x9a968c },
    layouts: makeLayouts({
      small: { limit: 170, flags: [[-80, 0], [0, 0, 14], [80, 0]] },
      large: { limit: 280, flags: [[-180, -36], [-90, 36], [0, 0, 14], [90, -36], [180, 36]] },
      dom: { limit: 128, flags: [[-54, 0], [0, 0, 11], [54, 0]] },
    }),
  },

  puerto: {
    id: 'puerto', name: 'Puerto Industrial', style: 'port', seed: 515151,
    desc: 'Muelles con contenedores apilados, almacenes y grúas. Laberintos de acero con muchos flancos.',
    terrain: { scale: 0.18, freq: 1, ridge: 0, dune: 0, edge: 0.05 },
    theme: {
      sky: hex(0xe6b98a), fog: hex(0xdcb48c), fogNear: 40, fogFar: 280,
      hemiSky: hex(0xffe6c8), hemiGround: hex(0x6a5848), hemi: 1.4, sun: hex(0xffc98a), sunI: 2.4, sunPos: [-120, 70, 60],
      grassA: hex(0x8a8883), grassB: hex(0x96948e), dirt: hex(0x6f6d68), rock: hex(0x6f6d68), snow: hex(0xe8ecef),
      rockLine: 999, snowLine: 999, leaf: hex(0x5a6a3c), trunk: hex(0x4a3b2c), treeShape: 'cone',
      concrete: true,
    },
    props: { cover: 12, rocks: 6, trees: 8, bldColors: [0x7d8288, 0x8a8f94, 0x6e747a], rockColors: [0x77746e], wallColor: 0x8d8c88,
      containerColors: [0xb5483a, 0x3a6ea5, 0xd2a03a, 0x4f8a4f, 0x8a8f94, 0xc26a2b, 0x5b4a8a] },
    layouts: makeLayouts({
      small: { flags: [[-100, 0], [0, -22, 14], [100, 14]] },
      large: { flags: [[-190, 10], [-95, -35], [0, 12, 14], [95, -35], [190, 8]] },
    }),
  },
};

export const MAP_ORDER = ['colinas', 'dunas', 'nieve', 'ciudad', 'puerto'];
export function getMapDef(id) { return MAPS[id] || null; }
