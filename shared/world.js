// Mundo compartido: terreno, mapas procedurales deterministas (5 mapas × 4 variantes), colisiones y raycasts.
//
// Un "mundo" se crea con createWorld(mapId, layout, vehiclePlan). Cliente y servidor generan
// exactamente lo mismo a partir de (mapId, layout). Las funciones de física/raycast usan el mundo
// ACTIVO (activateWorld): el servidor lo cambia antes de simular cada sala, el cliente solo tiene uno.
import { STEP, PL } from './constants.js';
import { getMapDef } from './maps.js';

// Mundo activo + vistas "vivas" (live bindings) de banderas y bases
let W = null;
export let FLAGS = [];
export let BASES = [];

// Plazas de vehículos por equipo, relativas a la base (dx, dz en dirección al centro = s)
const VEHICLE_PLANS = {
  none: [],
  std: [['tank', 14, 6], ['jeep', -12, 6], ['jeep', -19, 6]],
  heavy: [['tank', 14, 6], ['tank', 25, 6], ['jeep', -12, 6], ['jeep', -19, 6], ['jeep', -26, 6]],
};
const LAYOUT_SALT = { large: 1, small: 2, dom: 3, tdm: 4 };

export function rng(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

// ---------------------------------------------------------------- terreno
function rawHeight(x, z, T) {
  const f = T.freq;
  let h = 7 * Math.sin(x * 0.012 * f + 0.5) * Math.cos(z * 0.010 * f - 0.3)
    + 3.2 * Math.sin(x * 0.029 * f + 1.3) * Math.sin(z * 0.033 * f + 0.4)
    + 1.1 * Math.sin(x * 0.083 + z * 0.061)
    + 0.6 * Math.cos(x * 0.13 - z * 0.11);
  h *= T.scale;
  if (T.ridge) {
    const r = 1 - Math.abs(Math.sin(x * 0.021 * f + 1.7 + Math.sin(z * 0.013) * 1.5) * Math.cos(z * 0.017 * f + 0.6));
    h += T.ridge * r * r;
  }
  if (T.dune) h += T.dune * (0.5 + 0.5 * Math.sin(x * 0.045 + 2.2 * Math.sin(z * 0.017 + 0.4)));
  return h;
}

export function terrainHeight(x, z) {
  const T = W.T, flat = W.flat;
  let h = rawHeight(x, z, T);
  for (let i = 0; i < flat.length; i++) {
    const p = flat[i];
    const dx = x - p.x, dz = z - p.z, d2 = dx * dx + dz * dz;
    if (d2 < p.r1 * p.r1) {
      const d = Math.sqrt(d2);
      const f = smooth((d - p.r0) / (p.r1 - p.r0));
      h = p.h + (h - p.h) * f;
    }
  }
  const e = Math.max(Math.abs(x), Math.abs(z)) - (W.limit - 16);
  if (e > 0) h += e * e * T.edge;
  return h;
}

// ---------------------------------------------------------------- generación del mapa
function buildMap(w) {
  const def = w.def, L = def.layouts[w.layout], props = def.props, theme = def.theme;
  const R = rng(def.seed * 7 + (LAYOUT_SALT[w.layout] || 0) * 10007);
  const rr = (a, b) => a + R() * (b - a);
  const pick = (arr) => arr[Math.floor(R() * arr.length)];
  const limit = L.limit;
  const af = (limit / 188) * (limit / 188); // factor de área respecto al mapa clásico
  const N = (n) => Math.max(1, Math.round(n * af));
  const boxes = [], foot = [], clearZones = [], vehicleSpawns = [];
  const flags = L.flags, bases = L.bases;
  // Sin banderas (combate por equipos): "centros" de acción para colocar pueblos y cobertura
  const hubs = flags.length ? flags : [{ id: '', x: 0, z: 0, r: 14 }, { id: '', x: -46, z: 12, r: 10 }, { id: '', x: 46, z: -12, r: 10 }];

  const overlaps = (x0, x1, z0, z1, m) => {
    for (const f of foot) if (x0 - m < f.x1 && x1 + m > f.x0 && z0 - m < f.z1 && z1 + m > f.z0) return true;
    return false;
  };
  const inClear = (x, z, pad) => {
    for (const c of clearZones) if (Math.hypot(x - c.x, z - c.z) < c.r + pad) return true;
    return false;
  };
  const rectInClear = (x0, x1, z0, z1, pad) => {
    for (const c of clearZones) {
      const nx = clamp(c.x, x0, x1), nz = clamp(c.z, z0, z1);
      if (Math.hypot(nx - c.x, nz - c.z) < c.r + pad) return true;
    }
    return false;
  };
  function add(cx, cz, wd, d, h, c, k, sink = 0.6, reserve = true) {
    const x0 = cx - wd / 2, x1 = cx + wd / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    const hs = [terrainHeight(x0, z0), terrainHeight(x1, z0), terrainHeight(x0, z1), terrainHeight(x1, z1), terrainHeight(cx, cz)];
    const lo = Math.min(...hs), hi = Math.max(...hs);
    const b = { x0, x1, z0, z1, y0: lo - sink, y1: hi + h, c, k };
    boxes.push(b);
    if (reserve) foot.push({ x0, x1, z0, z1 });
    return b;
  }

  // ---- Bases + vehículos
  const plan = VEHICLE_PLANS[w.vehiclePlan] || [];
  for (let t = 0; t < 2; t++) {
    const B = bases[t];
    const s = t === 0 ? 1 : -1; // hacia el centro del mapa
    clearZones.push({ x: B.x, z: B.z, r: 36 });
    for (const [type, dx, dz] of plan) {
      const p = { x: B.x + dx * s, z: B.z + dz * s };
      vehicleSpawns.push({ type, team: t, x: p.x, z: p.z, yaw: B.yaw });
      foot.push({ x0: p.x - 4, x1: p.x + 4, z0: p.z - 5, z1: p.z + 5 });
    }
    add(B.x - 40, B.z - 4 * s, 16, 12, 8, 0x7d7f78, 'hangar');
    add(B.x + 40, B.z - 4 * s, 16, 12, 8, 0x7d7f78, 'hangar');
    add(B.x, B.z - 18 * s, 10, 6, 3.2, 0x8a8a80, 'bld');
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue;
      add(B.x + i * 9, B.z + 26 * s, 5, 1, 1.15, 0x9b8a62, 'sand');
    }
  }
  for (const F of hubs) clearZones.push({ x: F.x, z: F.z, r: F.r + 1 });

  const scatterCover = (F) => {
    let cv = 0;
    const want = props.cover || 10;
    for (let a = 0; a < 80 && cv < want; a++) {
      const ang = R() * Math.PI * 2, dist = rr(5, F.r + 4);
      const cx = F.x + Math.cos(ang) * dist, cz = F.z + Math.sin(ang) * dist;
      if (R() < 0.55) {
        const horiz = R() < 0.5;
        const wd = horiz ? 4 : 1, d = horiz ? 1 : 4;
        if (overlaps(cx - wd / 2, cx + wd / 2, cz - d / 2, cz + d / 2, 1.2)) continue;
        add(cx, cz, wd, d, 1.15, 0x9b8a62, 'sand', 0.3);
      } else {
        const sz = 1.3;
        if (overlaps(cx - sz / 2, cx + sz / 2, cz - sz / 2, cz + sz / 2, 1.2)) continue;
        const b = add(cx, cz, sz, sz, sz, 0x7a5f3a, 'crate', 0.2);
        if (R() < 0.4) boxes.push({ x0: b.x0 + 0.1, x1: b.x1 - 0.1, z0: b.z0 + 0.1, z1: b.z1 - 0.1, y0: b.y1, y1: b.y1 + 1.1, c: 0x6d5434, k: 'crate' });
      }
      cv++;
    }
  };

  // ---- Relleno según el estilo del mapa
  if (def.style === 'town') {
    for (const F of hubs) {
      let placed = 0;
      for (let a = 0; a < 120 && placed < (props.town || 7); a++) {
        const ang = R() * Math.PI * 2, dist = rr(18, 36);
        const wd = rr(6, 12), d = rr(6, 12);
        const h = R() < 0.35 ? rr(7, 10) : rr(3.5, 5.5);
        const cx = F.x + Math.cos(ang) * dist, cz = F.z + Math.sin(ang) * dist;
        const nx = clamp(F.x, cx - wd / 2, cx + wd / 2), nz = clamp(F.z, cz - d / 2, cz + d / 2);
        if (Math.hypot(nx - F.x, nz - F.z) < F.r + 4) continue;
        if (Math.abs(cx) > limit - 22 || Math.abs(cz) > limit - 22) continue;
        // no invadir las bases
        if (rectInClear(cx - wd / 2, cx + wd / 2, cz - d / 2, cz + d / 2, 2) && !inHubClear(cx, cz, hubs)) continue;
        if (overlaps(cx - wd / 2, cx + wd / 2, cz - d / 2, cz + d / 2, 4)) continue;
        add(cx, cz, wd, d, h, pick(props.bldColors), 'bld');
        placed++;
      }
      scatterCover(F);
    }
  } else if (def.style === 'urban') {
    const S = theme.block, H = theme.blockHalf;
    const span = Math.floor((limit - 24) / S);
    for (let i = -span; i <= span; i++) {
      for (let j = -span; j <= span; j++) {
        const cx = i * S, cz = j * S;
        if (Math.abs(cx) > limit - 26 || Math.abs(cz) > limit - 26) continue;
        const park = R() < 0.1;
        for (let lx = 0; lx < 2; lx++) {
          for (let lz = 0; lz < 2; lz++) {
            const ox = cx + (lx ? 0.5 : -0.5) * H + (lx ? 0.4 : -0.4);
            const oz = cz + (lz ? 0.5 : -0.5) * H + (lz ? 0.4 : -0.4);
            const wd = rr(7, H - 0.6), d = rr(7, H - 0.6);
            if (park && R() < 0.85) continue;
            if (R() < 0.12) continue;
            if (rectInClear(ox - wd / 2, ox + wd / 2, oz - d / 2, oz + d / 2, 3)) continue;
            if (overlaps(ox - wd / 2, ox + wd / 2, oz - d / 2, oz + d / 2, 1)) continue;
            const tall = R() < 0.22;
            const h = tall ? rr(20, 34) : R() < 0.5 ? rr(9, 16) : rr(5, 9);
            add(ox, oz, wd, d, h, pick(props.bldColors), 'bld', 0.6);
          }
        }
      }
    }
    // Coches abandonados en las calles
    const carCols = [0x7a2f2f, 0x2f4a7a, 0x8a8a84, 0x3a3a3c, 0xb8a040, 0x4a6a4a];
    let cars = 0;
    for (let a = 0; a < 600 && cars < N(props.cover * 2.2); a++) {
      const along = rr(-(limit - 30), limit - 30);
      const street = (Math.floor(rr(-span, span)) + 0.5) * S;
      const horiz = R() < 0.5;
      const lat = rr(-3.5, 3.5);
      const px = horiz ? along : street + lat, pz = horiz ? street + lat : along;
      const cw = horiz ? 4.4 : 2.0, cd = horiz ? 2.0 : 4.4;
      if (inClear(px, pz, 5)) continue;
      if (overlaps(px - cw / 2, px + cw / 2, pz - cd / 2, pz + cd / 2, 1.4)) continue;
      add(px, pz, cw, cd, 1.5, pick(carCols), 'car', 0.1);
      cars++;
    }
    for (const F of hubs) scatterCover(F);
  } else if (def.style === 'port') {
    let groups = 0;
    for (let a = 0; a < 900 && groups < N(26); a++) {
      const x = rr(-(limit - 26), limit - 26), z = rr(-(limit - 46), limit - 46);
      const horiz = R() < 0.5;
      const n = 2 + Math.floor(R() * 4);
      const len = R() < 0.7 ? 12 : 6, wdt = 2.6, gap = 0.5;
      const total = n * wdt + (n - 1) * gap;
      const bw = horiz ? len : total, bd = horiz ? total : len;
      if (rectInClear(x - bw / 2, x + bw / 2, z - bd / 2, z + bd / 2, 4)) continue;
      if (overlaps(x - bw / 2, x + bw / 2, z - bd / 2, z + bd / 2, 4.5)) continue;
      for (let i = 0; i < n; i++) {
        const off = -total / 2 + wdt / 2 + i * (wdt + gap);
        const px = horiz ? x : x + off, pz = horiz ? z + off : z;
        const cw = horiz ? len : wdt, cd = horiz ? wdt : len;
        const levels = R() < 0.45 ? 1 : R() < 0.7 ? 2 : 3;
        let b = add(px, pz, cw, cd, 2.6, pick(props.containerColors), 'container', 0.3);
        for (let lv = 1; lv < levels; lv++) {
          const nb = { x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1, y0: b.y1, y1: b.y1 + 2.6, c: pick(props.containerColors), k: 'container' };
          boxes.push(nb); b = nb;
        }
      }
      groups++;
    }
    let wh = 0;
    for (let a = 0; a < 300 && wh < N(5); a++) {
      const x = rr(-(limit - 40), limit - 40), z = rr(-(limit - 60), limit - 60);
      const horiz = R() < 0.5;
      const wd = horiz ? rr(26, 34) : rr(14, 18), d = horiz ? rr(14, 18) : rr(26, 34);
      if (rectInClear(x - wd / 2, x + wd / 2, z - d / 2, z + d / 2, 4)) continue;
      if (overlaps(x - wd / 2, x + wd / 2, z - d / 2, z + d / 2, 7)) continue;
      add(x, z, wd, d, rr(8, 11), pick(props.bldColors), 'hangar');
      wh++;
    }
    // Grúas pórtico: dos patas y una viga (se puede pasar por debajo)
    let cr = 0;
    for (let a = 0; a < 200 && cr < N(3); a++) {
      const x = rr(-(limit - 50), limit - 50), z = rr(-(limit - 70), limit - 70);
      const span = 20;
      if (rectInClear(x - span / 2 - 2, x + span / 2 + 2, z - 3, z + 3, 4)) continue;
      if (overlaps(x - span / 2 - 2, x + span / 2 + 2, z - 3, z + 3, 3)) continue;
      const l1 = add(x - span / 2, z, 1.8, 1.8, 24, 0xc2a23a, 'crane', 0.4);
      add(x + span / 2, z, 1.8, 1.8, 24, 0xc2a23a, 'crane', 0.4);
      boxes.push({ x0: x - span / 2 - 1, x1: x + span / 2 + 1, z0: z - 1.2, z1: z + 1.2, y0: l1.y1 - 3, y1: l1.y1, c: 0xc2a23a, k: 'crane' });
      cr++;
    }
    for (const F of hubs) scatterCover(F);
  }

  // ---- Muros en ruinas
  let walls = 0;
  for (let a = 0; a < 300 && walls < N(props.walls || 20); a++) {
    const x = rr(-(limit - 30), limit - 30), z = rr(-(limit - 50), limit - 50);
    if (inClear(x, z, 8)) continue;
    const len = rr(4, 11), horiz = R() < 0.5;
    const wd = horiz ? len : 0.7, d = horiz ? 0.7 : len;
    if (overlaps(x - wd / 2, x + wd / 2, z - d / 2, z + d / 2, 3)) continue;
    add(x, z, wd, d, rr(1.8, 3.2), props.wallColor, 'wall', 0.4);
    walls++;
  }
  // ---- Rocas
  let rocks = 0;
  for (let a = 0; a < 600 && rocks < N(props.rocks || 40); a++) {
    const x = rr(-(limit - 16), limit - 16), z = rr(-(limit - 16), limit - 16);
    if (inClear(x, z, 4)) continue;
    const wd = rr(1.4, 4.5), d = rr(1.4, 4.5);
    if (overlaps(x - wd / 2, x + wd / 2, z - d / 2, z + d / 2, 1.5)) continue;
    add(x, z, wd, d, rr(0.8, 3), pick(props.rockColors), 'rock', 0.4);
    rocks++;
  }
  // ---- Árboles (el tronco colisiona)
  let trees = 0;
  for (let a = 0; a < 1800 && trees < N(props.trees || 100); a++) {
    const x = rr(-(limit - 10), limit - 10), z = rr(-(limit - 10), limit - 10);
    if (inClear(x, z, 4)) continue;
    let near = false;
    for (const F of hubs) if (Math.hypot(x - F.x, z - F.z) < F.r + 6) near = true;
    if (near) continue;
    if (overlaps(x - 0.3, x + 0.3, z - 0.3, z + 0.3, 1.2)) continue;
    add(x, z, 0.6, 0.6, theme.treeShape === 'scrub' ? rr(2, 3.6) : rr(6, 11), theme.trunk, 'tree', 0.3);
    trees++;
  }
  return { boxes, vehicleSpawns };
}

// ¿El punto está dentro de la zona libre de algún centro de acción (bandera)? Para pueblos alrededor de banderas.
function inHubClear(x, z, hubs) {
  for (const h of hubs) if (Math.hypot(x - h.x, z - h.z) < 42) return true;
  return false;
}

// ---------------------------------------------------------------- grid espacial
const CELL = 10, GOFF = 320, GN = 64;
let stamp = 1;
const cellIdx = (v) => clamp(Math.floor((v + GOFF) / CELL), 0, GN - 1);

// Crea un mundo completo. layout: 'large' | 'small' | 'dom' | 'tdm'. vehiclePlan: 'none' | 'std' | 'heavy'.
export function createWorld(mapId, layout = 'small', vehiclePlan = 'std') {
  const def = getMapDef(mapId);
  if (!def) throw new Error(`Mapa desconocido: ${mapId}`);
  const L = def.layouts[layout];
  if (!L) throw new Error(`Variante desconocida: ${layout}`);
  const w = {
    mapId, layout, vehiclePlan, def, theme: def.theme, style: def.style, limit: L.limit,
    T: def.terrain, flags: L.flags, bases: L.bases, boxes: [], vehicleSpawns: [], grid: null, flat: [],
  };
  const prev = W;
  W = w;
  try {
    for (const f of L.flags) w.flat.push({ x: f.x, z: f.z, r0: 22, r1: 44 });
    if (!L.flags.length) for (const f of [{ x: 0, z: 0 }, { x: -46, z: 12 }, { x: 46, z: -12 }]) w.flat.push({ x: f.x, z: f.z, r0: 18, r1: 38 });
    for (const b of L.bases) w.flat.push({ x: b.x, z: b.z, r0: 34, r1: 62 });
    for (const f of w.flat) f.h = rawHeight(f.x, f.z, w.T);
    const built = buildMap(w);
    w.boxes = built.boxes; w.vehicleSpawns = built.vehicleSpawns;
    w.grid = new Array(GN * GN);
    for (let i = 0; i < w.grid.length; i++) w.grid[i] = [];
    for (const b of w.boxes) {
      b._s = 0;
      for (let cx = cellIdx(b.x0); cx <= cellIdx(b.x1); cx++)
        for (let cz = cellIdx(b.z0); cz <= cellIdx(b.z1); cz++) w.grid[cz * GN + cx].push(b);
    }
  } finally {
    W = prev;
  }
  return w;
}

export function activateWorld(w) { W = w; FLAGS = w.flags; BASES = w.bases; return w; }
export function initWorld(mapId, layout, vehiclePlan) { return activateWorld(createWorld(mapId, layout, vehiclePlan)); }
export function getMap() { return W; }
export function mapLimit() { return W.limit; }

function forBoxesNear(x, z, r, fn) {
  const s = ++stamp;
  const grid = W.grid;
  const x0 = cellIdx(x - r), x1 = cellIdx(x + r), z0 = cellIdx(z - r), z1 = cellIdx(z + r);
  for (let cz = z0; cz <= z1; cz++)
    for (let cx = x0; cx <= x1; cx++) {
      const list = grid[cz * GN + cx];
      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        if (b._s === s) continue;
        b._s = s;
        fn(b);
      }
    }
}

// ---------------------------------------------------------------- colisiones
// Empuja un círculo (jugador/vehículo) fuera de las cajas. s = {x,y,z}
export function collideCircle(s, r, h) {
  let hit = false;
  forBoxesNear(s.x, s.z, r + 0.1, (b) => {
    if (s.y + h <= b.y0 || s.y >= b.y1 - STEP) return;
    const cx = s.x < b.x0 ? b.x0 : s.x > b.x1 ? b.x1 : s.x;
    const cz = s.z < b.z0 ? b.z0 : s.z > b.z1 ? b.z1 : s.z;
    const dx = s.x - cx, dz = s.z - cz, d2 = dx * dx + dz * dz;
    if (d2 >= r * r) return;
    hit = true;
    if (d2 > 1e-9) {
      const d = Math.sqrt(d2), k = (r - d) / d;
      s.x += dx * k; s.z += dz * k;
    } else {
      const l = s.x - b.x0, rg = b.x1 - s.x, f = s.z - b.z0, bk = b.z1 - s.z;
      const m = Math.min(l, rg, f, bk);
      if (m === l) s.x = b.x0 - r; else if (m === rg) s.x = b.x1 + r;
      else if (m === f) s.z = b.z0 - r; else s.z = b.z1 + r;
    }
  });
  return hit;
}

export function groundHeight(x, z, yRef, r = 0.25) {
  let g = terrainHeight(x, z);
  forBoxesNear(x, z, r, (b) => {
    if (b.y1 <= g || b.y1 > yRef + STEP) return;
    if (x + r > b.x0 && x - r < b.x1 && z + r > b.z0 && z - r < b.z1) g = b.y1;
  });
  return g;
}

// ¿Hay una caja ocupando ese punto (para validar apariciones)?
export function insideBox(x, z, y, r = 0.5) {
  let inside = false;
  forBoxesNear(x, z, r, (b) => {
    if (y + 1.7 <= b.y0 || y >= b.y1 - 0.05) return;
    if (x + r > b.x0 && x - r < b.x1 && z + r > b.z0 && z - r < b.z1) inside = true;
  });
  return inside;
}

// Movimiento de personaje con gravedad. s = {x,y,z,vy,onGround}
export function moveCharacter(s, vx, vz, dt, r, h) {
  const prevY = s.y;
  const dist = Math.hypot(vx, vz) * dt;
  const n = Math.min(8, Math.max(1, Math.ceil(dist / 0.25)));
  for (let i = 0; i < n; i++) {
    s.x += (vx * dt) / n; s.z += (vz * dt) / n;
    collideCircle(s, r, h);
  }
  s.x = clamp(s.x, -W.limit, W.limit);
  s.z = clamp(s.z, -W.limit, W.limit);
  s.vy -= PL.gravity * dt;
  if (s.vy < -40) s.vy = -40;
  s.y += s.vy * dt;
  if (s.vy > 0) {
    forBoxesNear(s.x, s.z, r, (b) => {
      if (prevY + h <= b.y0 + 0.02 && s.y + h > b.y0 && s.x + r > b.x0 && s.x - r < b.x1 && s.z + r > b.z0 && s.z - r < b.z1) {
        s.y = b.y0 - h; s.vy = 0;
      }
    });
  }
  const g = groundHeight(s.x, s.z, Math.max(prevY, s.y));
  if (s.y <= g) { s.y = g; s.vy = 0; s.onGround = true; }
  else if (s.onGround && s.vy <= 0 && s.y - g < 0.5) { s.y = g; s.vy = 0; }
  else s.onGround = false;
}

// ---------------------------------------------------------------- raycasts
function slab(ox, oy, oz, ix, iy, iz, x0, y0, z0, x1, y1, z1) {
  let t1 = (x0 - ox) * ix, t2 = (x1 - ox) * ix;
  let tmin = Math.min(t1, t2), tmax = Math.max(t1, t2);
  t1 = (y0 - oy) * iy; t2 = (y1 - oy) * iy;
  tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
  t1 = (z0 - oz) * iz; t2 = (z1 - oz) * iz;
  tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
  if (tmax < Math.max(tmin, 0)) return Infinity;
  return tmin > 0 ? tmin : 0;
}
const inv = (v) => 1 / (Math.abs(v) < 1e-9 ? (v < 0 ? -1e-9 : 1e-9) : v);

// Distancia al primer obstáculo (cajas + terreno). d normalizado.
export function raycast(ox, oy, oz, dx, dy, dz, maxT, step = 1) {
  let best = maxT;
  const ix = inv(dx), iy = inv(dy), iz = inv(dz);
  const boxes = W.boxes;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const t = slab(ox, oy, oz, ix, iy, iz, b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
    if (t < best) best = t;
  }
  let prev = 0;
  for (let t = step; ; t += step) {
    const tt = Math.min(t, best);
    if (oy + dy * tt < terrainHeight(ox + dx * tt, oz + dz * tt)) {
      let a = prev, b = tt;
      for (let i = 0; i < 7; i++) {
        const m = (a + b) / 2;
        if (oy + dy * m < terrainHeight(ox + dx * m, oz + dz * m)) b = m; else a = m;
      }
      return Math.min(best, b);
    }
    prev = tt;
    if (tt >= best) break;
  }
  return best;
}

function raySphere(ox, oy, oz, dx, dy, dz, cx, cy, cz, r) {
  const lx = ox - cx, ly = oy - cy, lz = oz - cz;
  const b = lx * dx + ly * dy + lz * dz;
  const c = lx * lx + ly * ly + lz * lz - r * r;
  const disc = b * b - c;
  if (disc < 0) return Infinity;
  const t = -b - Math.sqrt(disc);
  return t >= 0 ? t : Infinity;
}

// Hitbox de soldado: caja de cuerpo + esfera de cabeza
export function rayPlayer(ox, oy, oz, dx, dy, dz, px, py, pz, crouch) {
  const H = crouch ? PL.crouchHeight : PL.height;
  const th = raySphere(ox, oy, oz, dx, dy, dz, px, py + H - 0.2, pz, 0.24);
  const tb = slab(ox, oy, oz, inv(dx), inv(dy), inv(dz), px - 0.33, py, pz - 0.33, px + 0.33, py + H - 0.42, pz + 0.33);
  if (th === Infinity && tb === Infinity) return null;
  return th <= tb ? { t: th, head: true } : { t: tb, head: false };
}

// Caja orientada de vehículo (solo yaw). v = {x,y,z,yaw}, def = VEHICLES[type]
export function rayVehicle(ox, oy, oz, dx, dy, dz, v, def) {
  const c = Math.cos(v.yaw), s = Math.sin(v.yaw);
  const rx = ox - v.x, ry = oy - (v.y + def.hy), rz = oz - v.z;
  const lx = rx * c - rz * s, lz = rx * s + rz * c;
  const ldx = dx * c - dz * s, ldz = dx * s + dz * c;
  return slab(lx, ry, lz, inv(ldx), inv(dy), inv(ldz), -def.hx, -def.hy, -def.hz, def.hx, def.hy, def.hz);
}

export function dirFromAngles(yaw, pitch) {
  const cp = Math.cos(pitch);
  return [-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp];
}
