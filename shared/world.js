// Mundo compartido: terreno, mapa procedural determinista, colisiones y raycasts.
import { MAP_LIMIT, STEP, PL } from './constants.js';

export const FLAGS = [
  { id: 'A', x: -105, z: -12, r: 12 },
  { id: 'B', x: 0, z: 14, r: 14 },
  { id: 'C', x: 105, z: -6, r: 12 },
];
// yaw: dirección hacia donde mira el equipo al aparecer (adelante = (-sin, -cos))
export const BASES = [
  { x: 0, z: -165, yaw: Math.PI },
  { x: 0, z: 165, yaw: 0 },
];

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

function rawHeight(x, z) {
  return 7 * Math.sin(x * 0.012 + 0.5) * Math.cos(z * 0.010 - 0.3)
    + 3.2 * Math.sin(x * 0.029 + 1.3) * Math.sin(z * 0.033 + 0.4)
    + 1.1 * Math.sin(x * 0.083 + z * 0.061)
    + 0.6 * Math.cos(x * 0.13 - z * 0.11);
}

const FLAT = [
  ...FLAGS.map((f) => ({ x: f.x, z: f.z, r0: 22, r1: 44 })),
  ...BASES.map((b) => ({ x: b.x, z: b.z, r0: 34, r1: 62 })),
];
for (const f of FLAT) f.h = rawHeight(f.x, f.z);

export function terrainHeight(x, z) {
  let h = rawHeight(x, z);
  for (let i = 0; i < FLAT.length; i++) {
    const p = FLAT[i];
    const dx = x - p.x, dz = z - p.z, d2 = dx * dx + dz * dz;
    if (d2 < p.r1 * p.r1) {
      const d = Math.sqrt(d2);
      const f = smooth((d - p.r0) / (p.r1 - p.r0));
      h = p.h + (h - p.h) * f;
    }
  }
  const e = Math.max(Math.abs(x), Math.abs(z)) - 172;
  if (e > 0) h += e * e * 0.05;
  return h;
}

// ---------------------------------------------------------------- mapa
const BLD_COLORS = [0xcab79a, 0xb9a88c, 0x9c8f7c, 0xd6cbb5, 0x8d8273, 0xa89580];
const ROCK_COLORS = [0x7c7c78, 0x8b8a84, 0x6e6d68, 0x928d82];

function buildMap(seed) {
  const R = rng(seed);
  const rr = (a, b) => a + R() * (b - a);
  const pick = (arr) => arr[Math.floor(R() * arr.length)];
  const boxes = [];
  const foot = [];
  const clearZones = [];
  const vehicleSpawns = [];

  const overlaps = (x0, x1, z0, z1, m) => {
    for (const f of foot) if (x0 - m < f.x1 && x1 + m > f.x0 && z0 - m < f.z1 && z1 + m > f.z0) return true;
    return false;
  };
  const inClear = (x, z, pad) => {
    for (const c of clearZones) if (Math.hypot(x - c.x, z - c.z) < c.r + pad) return true;
    return false;
  };
  function add(cx, cz, w, d, h, c, k, sink = 0.6, reserve = true) {
    const x0 = cx - w / 2, x1 = cx + w / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    const hs = [terrainHeight(x0, z0), terrainHeight(x1, z0), terrainHeight(x0, z1), terrainHeight(x1, z1), terrainHeight(cx, cz)];
    const lo = Math.min(...hs), hi = Math.max(...hs);
    const b = { x0, x1, z0, z1, y0: lo - sink, y1: hi + h, c, k };
    boxes.push(b);
    if (reserve) foot.push({ x0, x1, z0, z1 });
    return b;
  }

  // Bases
  for (let t = 0; t < 2; t++) {
    const B = BASES[t];
    const s = t === 0 ? 1 : -1; // hacia el centro del mapa
    clearZones.push({ x: B.x, z: B.z, r: 36 });
    const pads = [
      { type: 'tank', x: B.x + 14 * s, z: B.z + 6 * s },
      { type: 'jeep', x: B.x - 12 * s, z: B.z + 6 * s },
      { type: 'jeep', x: B.x - 19 * s, z: B.z + 6 * s },
    ];
    for (const p of pads) {
      vehicleSpawns.push({ type: p.type, team: t, x: p.x, z: p.z, yaw: B.yaw });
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

  for (const F of FLAGS) clearZones.push({ x: F.x, z: F.z, r: F.r + 1 });

  // Pueblos alrededor de cada bandera
  for (const F of FLAGS) {
    let placed = 0;
    for (let a = 0; a < 120 && placed < 7; a++) {
      const ang = R() * Math.PI * 2, dist = rr(18, 36);
      const w = rr(6, 12), d = rr(6, 12);
      const h = R() < 0.35 ? rr(7, 10) : rr(3.5, 5.5);
      const cx = F.x + Math.cos(ang) * dist, cz = F.z + Math.sin(ang) * dist;
      const nx = clamp(F.x, cx - w / 2, cx + w / 2), nz = clamp(F.z, cz - d / 2, cz + d / 2);
      if (Math.hypot(nx - F.x, nz - F.z) < F.r + 4) continue;
      if (overlaps(cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2, 4)) continue;
      add(cx, cz, w, d, h, pick(BLD_COLORS), 'bld');
      placed++;
    }
    // Cobertura cerca de la bandera
    let cv = 0;
    for (let a = 0; a < 80 && cv < 10; a++) {
      const ang = R() * Math.PI * 2, dist = rr(5, F.r + 4);
      const cx = F.x + Math.cos(ang) * dist, cz = F.z + Math.sin(ang) * dist;
      if (R() < 0.55) {
        const horiz = R() < 0.5;
        const w = horiz ? 4 : 1, d = horiz ? 1 : 4;
        if (overlaps(cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2, 1.2)) continue;
        add(cx, cz, w, d, 1.15, 0x9b8a62, 'sand', 0.3);
      } else {
        const s = 1.3;
        if (overlaps(cx - s / 2, cx + s / 2, cz - s / 2, cz + s / 2, 1.2)) continue;
        const b = add(cx, cz, s, s, s, 0x7a5f3a, 'crate', 0.2);
        if (R() < 0.4) boxes.push({ x0: b.x0 + 0.1, x1: b.x1 - 0.1, z0: b.z0 + 0.1, z1: b.z1 - 0.1, y0: b.y1, y1: b.y1 + 1.1, c: 0x6d5434, k: 'crate' });
      }
      cv++;
    }
  }

  // Muros en ruinas
  let walls = 0;
  for (let a = 0; a < 200 && walls < 28; a++) {
    const x = rr(-150, 150), z = rr(-115, 115);
    if (inClear(x, z, 8)) continue;
    const len = rr(4, 11), horiz = R() < 0.5;
    const w = horiz ? len : 0.7, d = horiz ? 0.7 : len;
    if (overlaps(x - w / 2, x + w / 2, z - d / 2, z + d / 2, 3)) continue;
    add(x, z, w, d, rr(1.8, 3.2), 0x9d968a, 'wall', 0.4);
    walls++;
  }

  // Rocas
  let rocks = 0;
  for (let a = 0; a < 400 && rocks < 70; a++) {
    const x = rr(-172, 172), z = rr(-172, 172);
    if (inClear(x, z, 4)) continue;
    const w = rr(1.4, 4.5), d = rr(1.4, 4.5);
    if (overlaps(x - w / 2, x + w / 2, z - d / 2, z + d / 2, 1.5)) continue;
    add(x, z, w, d, rr(0.8, 3), pick(ROCK_COLORS), 'rock', 0.4);
    rocks++;
  }

  // Árboles (el tronco colisiona)
  let trees = 0;
  for (let a = 0; a < 900 && trees < 190; a++) {
    const x = rr(-178, 178), z = rr(-178, 178);
    if (inClear(x, z, 4)) continue;
    let nearFlag = false;
    for (const F of FLAGS) if (Math.hypot(x - F.x, z - F.z) < F.r + 6) nearFlag = true;
    if (nearFlag) continue;
    if (overlaps(x - 0.3, x + 0.3, z - 0.3, z + 0.3, 1.2)) continue;
    add(x, z, 0.6, 0.6, rr(6, 11), 0x5a4330, 'tree', 0.3);
    trees++;
  }

  return { boxes, vehicleSpawns, flags: FLAGS, bases: BASES };
}

// ---------------------------------------------------------------- grid espacial
let MAP = null;
let GRID = null;
const CELL = 10, GOFF = 240, GN = 48;
let stamp = 1;

const cellIdx = (v) => clamp(Math.floor((v + GOFF) / CELL), 0, GN - 1);

export function initWorld(seed) {
  MAP = buildMap(seed);
  GRID = new Array(GN * GN);
  for (let i = 0; i < GRID.length; i++) GRID[i] = [];
  for (const b of MAP.boxes) {
    b._s = 0;
    for (let cx = cellIdx(b.x0); cx <= cellIdx(b.x1); cx++)
      for (let cz = cellIdx(b.z0); cz <= cellIdx(b.z1); cz++) GRID[cz * GN + cx].push(b);
  }
  return MAP;
}
export function getMap() { return MAP; }

function forBoxesNear(x, z, r, fn) {
  const s = ++stamp;
  const x0 = cellIdx(x - r), x1 = cellIdx(x + r), z0 = cellIdx(z - r), z1 = cellIdx(z + r);
  for (let cz = z0; cz <= z1; cz++)
    for (let cx = x0; cx <= x1; cx++) {
      const list = GRID[cz * GN + cx];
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
  s.x = clamp(s.x, -MAP_LIMIT, MAP_LIMIT);
  s.z = clamp(s.z, -MAP_LIMIT, MAP_LIMIT);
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
  const boxes = MAP.boxes;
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
