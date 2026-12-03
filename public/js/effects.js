// Efectos visuales de combate: partículas (2 draw calls), trazadores, impactos por material, explosiones,
// escombros/casquillos (InstancedMesh), humo/fuego, estelas de cohete y proyectiles. Todo con pools y límites.
import * as THREE from 'three';
import { terrainHeight } from '/shared/world.js';
import { scene, camera, renderer } from './render.js';
import { isTouch } from './input.js';

let quality = 'med';
let pSmoke = null, pGlow = null, debris = null, light = null;
const tracers = [], fireballs = [], rings = [], fires = [], scorches = [];
let scorchGeo = null, scorchMat = null, scorchHead = 0;
const projMeshes = new Map();
const tracerMats = new Map();
let tracerGeo = null, sphereGeo = null, ringGeo = null, projShellGeo = null;
const V = new THREE.Vector3(), Q = new THREE.Quaternion(), E3 = new THREE.Euler(), M4 = new THREE.Matrix4(), SC = new THREE.Vector3(), COL = new THREE.Color();
const rnd = (a, b) => a + Math.random() * (b - a);
// Niveles de partículas (topes de cada pool). 'low' = antiguo tope de calidad baja/táctil; 'med' y 'high' = antiguos de media/alta.
const CAPS = {
  low: { smoke: 220, glow: 160, debris: 40, tracers: 10 },
  med: { smoke: 520, glow: 360, debris: 90, tracers: 22 },
  high: { smoke: 900, glow: 600, debris: 140, tracers: 32 },
};
let particles = null;   // elección explícita ('low'|'med'|'high') de settings.particles; null = derivar de la calidad
// Nivel efectivo. Sin elección: low si calidad baja o táctil (como siempre). En táctil nunca se supera 'med' (CPU/GPU móvil).
const level = () => {
  const l = particles ?? (quality === 'low' || isTouch ? 'low' : quality === 'high' ? 'high' : 'med');
  return isTouch && l === 'high' ? 'med' : l;
};
const caps = () => CAPS[level()];
const lite = () => level() === 'low' || isTouch;   // menos chispas/escombros por evento

// ------------------------------------------------------------------ sistema de partículas (Points)
const VERT = `attribute float aSize; attribute vec4 aColor; uniform float uScale; varying vec4 vC;
void main(){ vC = aColor; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = clamp(aSize * uScale / max(0.1, -mv.z), 1.0, 360.0); gl_Position = projectionMatrix * mv; }`;
const FRAG = `varying vec4 vC;
void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.25, d); if (a < 0.01) discard; gl_FragColor = vec4(vC.rgb, vC.a * a); }`;

class PSys {
  constructor(max, additive) {
    this.max = max; this.n = 0;
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 4); this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.age = new Float32Array(max); this.life = new Float32Array(max);
    this.s0 = new Float32Array(max); this.s1 = new Float32Array(max); this.a0 = new Float32Array(max);
    this.grav = new Float32Array(max); this.drag = new Float32Array(max);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setDrawRange(0, 0);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 } }, vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.pts = new THREE.Points(this.geo, this.mat);
    this.pts.frustumCulled = false; this.pts.renderOrder = additive ? 7 : 6;
    scene.add(this.pts);
  }
  setMax(m) { this.max = Math.min(m, this.pos.length / 3); if (this.n > this.max) { this.n = this.max; this.geo.setDrawRange(0, this.n); } }
  add(x, y, z, vx, vy, vz, life, s0, s1, hex, a, grav = 0, drag = 0) {
    if (this.n >= this.max) return;
    const i = this.n++, k = i * 3, c = i * 4;
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z;
    this.vel[k] = vx; this.vel[k + 1] = vy; this.vel[k + 2] = vz;
    COL.setHex(hex);
    this.col[c] = COL.r; this.col[c + 1] = COL.g; this.col[c + 2] = COL.b; this.col[c + 3] = a;
    this.age[i] = 0; this.life[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.a0[i] = a; this.grav[i] = grav; this.drag[i] = drag;
    this.size[i] = s0;
  }
  update(dt, scale) {
    this.mat.uniforms.uScale.value = scale;
    for (let i = 0; i < this.n;) {
      this.age[i] += dt;
      const k = this.age[i] / this.life[i];
      if (k >= 1) { this.copy(this.n - 1, i); this.n--; continue; }
      const p = i * 3;
      const dr = 1 - Math.min(1, this.drag[i] * dt);
      this.vel[p] *= dr; this.vel[p + 2] *= dr; this.vel[p + 1] = this.vel[p + 1] * dr - this.grav[i] * dt;
      this.pos[p] += this.vel[p] * dt; this.pos[p + 1] += this.vel[p + 1] * dt; this.pos[p + 2] += this.vel[p + 2] * dt;
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * k;
      this.col[i * 4 + 3] = this.a0[i] * (k < 0.12 ? k / 0.12 : 1 - (k - 0.12) / 0.88) * (1 - k * 0.2);
      i++;
    }
    this.geo.setDrawRange(0, this.n);
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.aColor.needsUpdate = true; this.geo.attributes.aSize.needsUpdate = true;
  }
  copy(from, to) {
    if (from === to) return;
    for (let j = 0; j < 3; j++) { this.pos[to * 3 + j] = this.pos[from * 3 + j]; this.vel[to * 3 + j] = this.vel[from * 3 + j]; }
    for (let j = 0; j < 4; j++) this.col[to * 4 + j] = this.col[from * 4 + j];
    this.size[to] = this.size[from]; this.age[to] = this.age[from]; this.life[to] = this.life[from]; this.s0[to] = this.s0[from];
    this.s1[to] = this.s1[from]; this.a0[to] = this.a0[from]; this.grav[to] = this.grav[from]; this.drag[to] = this.drag[from];
  }
  clear() { this.n = 0; this.geo.setDrawRange(0, 0); }
  dispose() { scene.remove(this.pts); this.geo.dispose(); this.mat.dispose(); }
}

// ------------------------------------------------------------------ escombros y casquillos
class Debris {
  constructor(alloc, max) {
    this.alloc = alloc; this.max = max;
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0xffffff }), alloc);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false; this.mesh.castShadow = false;
    this.items = [];
    for (let i = 0; i < alloc; i++) { this.items.push({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, wx: 0, wy: 0, wz: 0, sx: 1, sy: 1, sz: 1, t: 0, life: 0, bounce: 0.35 }); this.mesh.setMatrixAt(i, M4.makeScale(0, 0, 0)); this.mesh.setColorAt(i, COL.setHex(0xffffff)); }
    scene.add(this.mesh);
    this.head = 0;
    this.mesh.count = max;
  }
  setMax(m) {
    m = Math.min(m, this.alloc);
    if (m < this.max) for (let i = m; i < this.max; i++) { this.items[i].on = false; this.mesh.setMatrixAt(i, M4.makeScale(0, 0, 0)); }
    this.max = m; this.mesh.count = m; if (this.head >= m) this.head = 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  add(x, y, z, vx, vy, vz, sx, sy, sz, hex, life = 1.4, bounce = 0.35) {
    let it = null;
    for (let k = 0; k < this.max; k++) { const j = (this.head + k) % this.max; if (!this.items[j].on) { it = this.items[j]; this.head = (j + 1) % this.max; this.last = j; break; } }
    if (!it) { it = this.items[this.head]; this.last = this.head; this.head = (this.head + 1) % this.max; }
    it.on = true; it.x = x; it.y = y; it.z = z; it.vx = vx; it.vy = vy; it.vz = vz;
    it.rx = Math.random() * 6; it.ry = Math.random() * 6; it.rz = Math.random() * 6;
    it.wx = rnd(-14, 14); it.wy = rnd(-14, 14); it.wz = rnd(-14, 14);
    it.sx = sx; it.sy = sy; it.sz = sz; it.t = 0; it.life = life; it.bounce = bounce;
    this.mesh.setColorAt(this.last, COL.setHex(hex));
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
  update(dt) {
    let any = false;
    for (let i = 0; i < this.max; i++) {
      const it = this.items[i];
      if (!it.on) continue;
      any = true;
      it.t += dt;
      it.vy -= 16 * dt;
      it.x += it.vx * dt; it.y += it.vy * dt; it.z += it.vz * dt;
      const gy = terrainHeight(it.x, it.z) + it.sy * 0.5;
      let still = false;
      if (it.y < gy) {
        it.y = gy;
        if (Math.abs(it.vy) > 1.2) it.vy = -it.vy * it.bounce; else { it.vy = 0; still = true; }
        it.vx *= 0.6; it.vz *= 0.6; it.wx *= 0.5; it.wy *= 0.5; it.wz *= 0.5;
      }
      if (still) { it.wx = it.wy = it.wz = 0; it.vx *= 0.8; it.vz *= 0.8; }
      it.rx += it.wx * dt; it.ry += it.wy * dt; it.rz += it.wz * dt;
      const fade = it.t > it.life - 0.35 ? Math.max(0, (it.life - it.t) / 0.35) : 1;
      if (it.t >= it.life) { it.on = false; this.mesh.setMatrixAt(i, M4.makeScale(0, 0, 0)); continue; }
      E3.set(it.rx, it.ry, it.rz); Q.setFromEuler(E3);
      V.set(it.x, it.y, it.z); SC.set(it.sx * fade, it.sy * fade, it.sz * fade);
      M4.compose(V, Q, SC); this.mesh.setMatrixAt(i, M4);
    }
    if (any || this.dirty) this.mesh.instanceMatrix.needsUpdate = true;
    this.dirty = any;
  }
  clear() { for (let i = 0; i < this.alloc; i++) { this.items[i].on = false; this.mesh.setMatrixAt(i, M4.makeScale(0, 0, 0)); } this.mesh.instanceMatrix.needsUpdate = true; }
  dispose() { scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh.dispose(); }
}

// ------------------------------------------------------------------ init
export function initEffects(q, settings) {
  disposeEffects();
  quality = q;
  if (settings && ['low', 'med', 'high'].includes(settings.particles)) particles = settings.particles;
  const c = caps(), H = CAPS.high;
  // Los buffers se reservan para el nivel 'high' y el nivel activo solo limita cuántos se usan: cambiar 'particles'
  // en caliente no reasigna memoria ni recrea geometrías (applyGraphics).
  pSmoke = new PSys(H.smoke, false); pSmoke.setMax(c.smoke);
  pGlow = new PSys(H.glow, true); pGlow.setMax(c.glow);
  debris = new Debris(H.debris, c.debris);
  tracerGeo = new THREE.BoxGeometry(0.04, 0.04, 1); tracerGeo.translate(0, 0, -0.5);
  sphereGeo = new THREE.IcosahedronGeometry(1, 1);
  ringGeo = new THREE.RingGeometry(0.8, 1, 32);
  for (let i = 0; i < H.tracers; i++) {
    const m = new THREE.Mesh(tracerGeo, tracerMat(0xffe0a0)); m.visible = false; m.frustumCulled = false; m.renderOrder = 8;
    scene.add(m); tracers.push({ m, on: false, o: [0, 0, 0], d: [0, 0, 1], len: 0, seg: 0, t: 0, speed: 0 });
  }
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    m.visible = false; m.renderOrder = 7; scene.add(m); fireballs.push({ m, on: false, t: 0, life: 0.5, size: 3 });
  }
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.visible = false; m.renderOrder = 6; scene.add(m); rings.push({ m, on: false, t: 0, life: 0.8, grow: 6, a: 0.8 });
  }
  scorchGeo = new THREE.CircleGeometry(1, 20); scorchGeo.rotateX(-Math.PI / 2);
  scorchMat = new THREE.MeshBasicMaterial({ color: 0x0c0b0a, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  for (let i = 0; i < 14; i++) { const m = new THREE.Mesh(scorchGeo, scorchMat); m.visible = false; m.renderOrder = 2; scene.add(m); scorches.push(m); }
  tracerLimit = c.tracers;
  syncLight();
}
let tracerLimit = 32;
// La luz puntual de los fogonazos solo existe con partículas > 'low' y fuera de táctil (cambiar el número de luces
// recompila los shaders una vez; por eso se hace solo al cambiar de nivel, no por evento).
function syncLight() {
  const want = level() !== 'low' && !isTouch;
  if (want && !light) {
    light = new THREE.PointLight(0xffaa55, 0, 40, 2);
    light.userData = { t: 0, dur: 0.1, peak: 0 };
    scene.add(light);
  } else if (!want && light) { scene.remove(light); light.dispose?.(); light = null; }
}
export function setEffectsQuality(q) { if (scene) { quality = q; applyCaps(); } }
function applyCaps() {
  if (!pSmoke) return;
  const c = caps();
  pSmoke.setMax(c.smoke); pGlow.setMax(c.glow); debris.setMax(c.debris);
  tracerLimit = c.tracers;
  for (let i = tracerLimit; i < tracers.length; i++) { tracers[i].on = false; tracers[i].m.visible = false; }
  syncLight();
}
// Aplica settings.particles ('low'|'med'|'high') EN CALIENTE. Reajusta los topes de los pools sin recrearlos.
// Ignora valores inválidos. En táctil 'high' se limita a 'med'. Devuelve el nivel efectivo.
export function applyGraphics(settings) {
  if (settings && typeof settings === 'object' && ['low', 'med', 'high'].includes(settings.particles)) particles = settings.particles;
  if (settings && typeof settings === 'object' && ['low', 'med', 'high'].includes(settings.quality)) quality = settings.quality;
  applyCaps();
  return level();
}
function tracerMat(color) {
  let m = tracerMats.get(color);
  if (!m) { m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }); tracerMats.set(color, m); }
  return m;
}
function disposeEffects() {
  for (const t of tracers) { scene.remove(t.m); }
  for (const f of fireballs) { scene.remove(f.m); f.m.material.dispose(); }
  for (const r of rings) { scene.remove(r.m); r.m.material.dispose(); }
  for (const m of scorches) scene.remove(m);
  scorches.length = 0; if (scorchGeo) { scorchGeo.dispose(); scorchGeo = null; } if (scorchMat) { scorchMat.dispose(); scorchMat = null; }
  tracers.length = 0; fireballs.length = 0; rings.length = 0; fires.length = 0;
  for (const m of tracerMats.values()) m.dispose();
  tracerMats.clear();
  if (tracerGeo) { tracerGeo.dispose(); tracerGeo = null; }
  if (sphereGeo) { sphereGeo.dispose(); sphereGeo = null; }
  if (ringGeo) { ringGeo.dispose(); ringGeo = null; }
  if (pSmoke) { pSmoke.dispose(); pSmoke = null; }
  if (pGlow) { pGlow.dispose(); pGlow = null; }
  if (debris) { debris.dispose(); debris = null; }
  if (light) { scene.remove(light); light.dispose?.(); light = null; }
  pruneProjectiles(new Set());
}

// Limpia efectos y proyectiles (cambio de mapa)
export function clearEffects() {
  if (!pSmoke) return;
  pSmoke.clear(); pGlow.clear(); debris.clear();
  for (const t of tracers) { t.on = false; t.m.visible = false; }
  for (const f of fireballs) { f.on = false; f.m.visible = false; }
  for (const r of rings) { r.on = false; r.m.visible = false; }
  fires.length = 0;
  for (const m of scorches) m.visible = false;
  if (light) light.intensity = 0;
  pruneProjectiles(new Set());
}

// ------------------------------------------------------------------ luz puntual breve
export function flashLight(x, y, z, color, peak, dur, dist = 14) {
  if (!light) return;
  if (peak < light.userData.peak * Math.max(0, 1 - light.userData.t / light.userData.dur) && light.userData.t < light.userData.dur * 0.7) return;
  light.position.set(x, y, z); light.color.setHex(color); light.distance = dist;
  light.userData.t = 0; light.userData.dur = dur; light.userData.peak = peak;
}

// ------------------------------------------------------------------ trazadores
export function tracer(o, e, color = 0xffe0a0) {
  if (!tracers.length) return;
  const dx = e[0] - o[0], dy = e[1] - o[1], dz = e[2] - o[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 2) return;
  let t = null;
  for (let i = 0; i < tracerLimit; i++) if (!tracers[i].on) { t = tracers[i]; break; }
  if (!t) { t = tracers[0]; for (let i = 1; i < tracerLimit; i++) if (tracers[i].t > t.t) t = tracers[i]; }
  t.on = true; t.o[0] = o[0]; t.o[1] = o[1]; t.o[2] = o[2]; t.d[0] = dx / len; t.d[1] = dy / len; t.d[2] = dz / len; t.len = len; t.seg = Math.min(len, 11 + Math.random() * 4);
  t.t = 0; t.speed = 460 + Math.random() * 80;
  t.m.material = tracerMat(color); t.m.visible = true;
  t.m.position.set(o[0], o[1], o[2]);
  t.m.lookAt(e[0], e[1], e[2]);
}
function updateTracers(dt) {
  for (const t of tracers) {
    if (!t.on) continue;
    t.t += dt;
    const head = t.t * t.speed;
    if (head - t.seg > t.len) { t.on = false; t.m.visible = false; continue; }
    const start = Math.max(0, head - t.seg), end = Math.min(t.len, head);
    t.m.position.set(t.o[0] + t.d[0] * start, t.o[1] + t.d[1] * start, t.o[2] + t.d[2] * start);
    t.m.scale.set(1, 1, Math.max(0.05, end - start));
  }
}

// ------------------------------------------------------------------ fogonazo / casquillos
export function muzzleSmoke(p, big = 1) {
  if (!pSmoke) return;
  pSmoke.add(p.x, p.y, p.z, rnd(-0.2, 0.2), rnd(0.2, 0.6), rnd(-0.2, 0.2), rnd(0.35, 0.6), 0.05 * big, 0.28 * big, 0xcfcfcf, 0.28, 0, 2);
}
export function muzzleFlash(p, color = 0xffc070, power = 1) {
  if (pGlow) pGlow.add(p.x, p.y, p.z, 0, 0, 0, 0.06, 0.34 * power, 0.5 * power, 0xffd890, 0.9);
  flashLight(p.x, p.y, p.z, color, 38 * power, 0.075, 14);
}
export function casing(p, right, up, hex = 0xc9a24a, big = 1) {
  if (!debris) return;
  debris.add(p.x, p.y, p.z, right.x * rnd(1.8, 3) + up.x * 0.5, rnd(1.5, 3), right.z * rnd(1.8, 3) + up.z * 0.5, 0.022 * big, 0.022 * big, 0.065 * big, hex, 2.2, 0.45);
}

// ------------------------------------------------------------------ impactos por material
// surface: dirt grass sand snow concrete rock metal wood flesh crate
const DUST = { dirt: 0x8a7860, grass: 0x6f7a50, sand: 0xcdb383, snow: 0xf2f6fa, concrete: 0xa9a7a0, rock: 0x8b8982, wood: 0x8b6a45, crate: 0x8b6a45, metal: 0xaaaaaa, flesh: 0xb01818 };
export function impact(p, surface = 'dirt', dir = null, scale = 1) {
  if (!pSmoke) return;
  const x = p[0], y = p[1], z = p[2];
  // normal aproximada: contra la dirección del disparo
  const nx = dir ? -dir[0] : 0, ny = dir ? -dir[1] : 1, nz = dir ? -dir[2] : 0;
  const dust = DUST[surface] ?? DUST.dirt;
  const n = lite() ? 0.6 : 1;
  if (surface === 'flesh') {
    for (let i = 0; i < 3 * n + 1; i++) pSmoke.add(x, y, z, nx * 1.5 + rnd(-1.2, 1.2), rnd(-0.2, 1.4), nz * 1.5 + rnd(-1.2, 1.2), rnd(0.25, 0.5), 0.07, 0.2, 0xa51010, 0.75, 6, 1.5);
    for (let i = 0; i < 4 * n; i++) pSmoke.add(x, y, z, nx * 3 + rnd(-2, 2), rnd(0.5, 3), nz * 3 + rnd(-2, 2), rnd(0.3, 0.6), 0.05, 0.03, 0x701010, 0.9, 12, 0.5);
    return;
  }
  const dusty = surface !== 'metal';
  if (dusty) {
    const c = Math.ceil(3 * n * scale);
    for (let i = 0; i < c; i++) pSmoke.add(x + rnd(-0.05, 0.05), y, z + rnd(-0.05, 0.05), nx * 0.9 + rnd(-0.7, 0.7), ny * 0.8 + rnd(0.3, 1.1), nz * 0.9 + rnd(-0.7, 0.7), rnd(0.45, 0.85), 0.12 * scale, 0.5 * scale, dust, 0.5, -0.3, 2.6);
  }
  if (surface === 'metal' || surface === 'concrete' || surface === 'rock') {
    const c = Math.ceil((surface === 'metal' ? 7 : 3) * n * scale);
    for (let i = 0; i < c; i++) {
      const s = rnd(2.5, 7);
      pGlow.add(x, y, z, nx * s * 0.5 + rnd(-3, 3), ny * s * 0.5 + rnd(0.5, 3), nz * s * 0.5 + rnd(-3, 3), rnd(0.14, 0.32), 0.07, 0.015, surface === 'metal' ? 0xffe9a0 : 0xffc880, 1, 9, 0.5);
    }
    pGlow.add(x, y, z, 0, 0, 0, 0.06, 0.25 * scale, 0.1, 0xfff2c0, 0.8);
  }
  if (surface === 'wood' || surface === 'crate') {
    for (let i = 0; i < 3 * n; i++) debris?.add(x, y, z, nx * 2 + rnd(-2, 2), rnd(1, 3.5), nz * 2 + rnd(-2, 2), 0.03, 0.03, rnd(0.08, 0.16), 0x9a7442, 0.8, 0.3);
  } else if (surface === 'concrete' || surface === 'rock') {
    for (let i = 0; i < 2 * n; i++) debris?.add(x, y, z, nx * 2 + rnd(-2, 2), rnd(1, 3.5), nz * 2 + rnd(-2, 2), 0.04, 0.04, 0.04, dust, 0.9, 0.3);
  } else if (surface === 'dirt' || surface === 'grass' || surface === 'sand') {
    for (let i = 0; i < 2 * n; i++) debris?.add(x, y, z, rnd(-1.5, 1.5), rnd(1.5, 3.5), rnd(-1.5, 1.5), 0.035, 0.035, 0.035, dust, 0.7, 0.2);
  }
}
// Pequeña ráfaga de humo (vehículo dañado, fuego, etc.)
export function smokePuff(p, intensity = 1, dark = true) {
  if (!pSmoke) return;
  const c = dark ? 0x2a2a2a : 0x8a8a8a;
  pSmoke.add(p[0] + rnd(-0.4, 0.4), p[1], p[2] + rnd(-0.4, 0.4), rnd(-0.4, 0.4) + 0.7, rnd(1.6, 2.8) * intensity, rnd(-0.4, 0.4), rnd(1.6, 2.6), 0.5, 2.2 + intensity, c, 0.55, -0.1, 0.4);
}
export function flamePuff(p, scale = 1) {
  if (!pGlow) return;
  pGlow.add(p[0] + rnd(-0.5, 0.5) * scale, p[1], p[2] + rnd(-0.5, 0.5) * scale, rnd(-0.3, 0.3), rnd(1, 2.4), rnd(-0.3, 0.3), rnd(0.35, 0.65), 0.55 * scale, 0.1, rnd(0, 1) < 0.5 ? 0xff7a1a : 0xffb030, 0.8);
}
// Fuego sostenido (restos de vehículo): seconds de duración
export function addFire(p, seconds = 20, scale = 1) {
  fires.push({ p: [p[0], terrainHeight(p[0], p[2]) + 0.4, p[2]], until: performance.now() / 1000 + seconds, acc: 0, scale, seconds });
  if (fires.length > 6) fires.shift();
}
function updateFires(dt) {
  const now = performance.now() / 1000;
  const k = lite() ? 0.5 : 1;
  for (let i = fires.length - 1; i >= 0; i--) {
    const f = fires[i];
    if (now > f.until) { fires.splice(i, 1); continue; }
    const life = Math.min(1, (f.until - now) / Math.max(1, f.seconds * 0.5));
    f.acc += dt * 26 * k * life;
    while (f.acc >= 1) {
      f.acc -= 1;
      if (Math.random() < 0.55) flamePuff([f.p[0], f.p[1] + Math.random() * 0.8, f.p[2]], f.scale);
      else smokePuff([f.p[0], f.p[1] + 1.2, f.p[2]], 1 + f.scale * 0.5, true);
    }
    if (light && Math.random() < 0.2) flashLight(f.p[0], f.p[1] + 1.5, f.p[2], 0xff7020, 8 * life, 0.18, 14);
  }
}

// Marca de quemadura persistente sobre el terreno (se recicla en anillo)
export function scorch(p, radius = 3) {
  if (!scorches.length) return;
  const m = scorches[scorchHead++ % scorches.length];
  m.position.set(p[0], terrainHeight(p[0], p[2]) + 0.06, p[2]);
  m.scale.setScalar(radius); m.rotation.y = Math.random() * 6; m.visible = true;
}

// ------------------------------------------------------------------ explosión
export function explosion(p, big = 1) {
  if (!pSmoke) return;
  const [x, y, z] = p;
  const k = lite() ? 0.55 : 1;
  const fb = fireballs.find((f) => !f.on) || fireballs[0];
  fb.on = true; fb.t = 0; fb.life = 0.5 + big * 0.12; fb.size = 3.2 * big; fb.m.position.set(x, y, z); fb.m.visible = true;
  // núcleo + chispas
  pGlow.add(x, y + 0.3, z, 0, 0, 0, 0.18, 2.2 * big, 5 * big, 0xfff0c0, 0.95);
  for (let i = 0; i < 18 * big * k; i++) {
    const a = Math.random() * 6.28, s = rnd(4, 15) * big, up = rnd(-0.1, 1);
    pGlow.add(x, y + 0.3, z, Math.cos(a) * s * (1 - up * 0.5), 3 + up * s * 0.8, Math.sin(a) * s * (1 - up * 0.5), rnd(0.35, 0.9), 0.14, 0.02, Math.random() < 0.5 ? 0xffc050 : 0xff7a20, 1, 14, 0.6);
  }
  for (let i = 0; i < 10 * big * k; i++) pGlow.add(x + rnd(-1, 1) * big, y + rnd(0, 1.2), z + rnd(-1, 1) * big, rnd(-2, 2), rnd(1, 4), rnd(-2, 2), rnd(0.35, 0.7), 1.1 * big, 2.6 * big, 0xff8a28, 0.7, -1, 1.5);
  // humo
  for (let i = 0; i < 16 * big * k; i++) {
    const a = Math.random() * 6.28, s = rnd(0.5, 4.5) * big;
    pSmoke.add(x + rnd(-1, 1), y + rnd(0, 1.5), z + rnd(-1, 1), Math.cos(a) * s, rnd(1.5, 5) * big, Math.sin(a) * s, rnd(2.2, 4.2), 1.4 * big, rnd(4, 7) * big, i % 3 ? 0x474540 : 0x24221f, 0.62, -0.2, 0.7);
  }
  // onda de polvo en el suelo
  const gy = terrainHeight(x, z);
  for (let i = 0; i < 14 * big * k; i++) {
    const a = (i / (14 * big * k)) * 6.28 + rnd(-0.2, 0.2);
    pSmoke.add(x, gy + 0.3, z, Math.cos(a) * rnd(7, 11) * big, rnd(0, 0.6), Math.sin(a) * rnd(7, 11) * big, rnd(0.8, 1.4), 0.8 * big, 2.8 * big, 0xa89a80, 0.4, 0, 3);
  }
  // escombros
  for (let i = 0; i < 14 * big * k; i++) {
    const a = Math.random() * 6.28, s = rnd(3, 11) * big;
    debris.add(x, y + 0.3, z, Math.cos(a) * s, rnd(5, 13) * Math.sqrt(big), Math.sin(a) * s, rnd(0.08, 0.22), rnd(0.08, 0.22), rnd(0.08, 0.22), i % 2 ? 0x3a332a : 0x6a6458, 1.8, 0.4);
  }
  // anillo de choque
  ring(x, gy + 0.15, z, 0xffe0b0, 0.5, 0.45, 10 * big);
  scorch([x, y, z], 2.2 * big);
  flashLight(x, y + 1, z, 0xffa050, 700 * big, 0.45 + big * 0.1, 55 * Math.max(1, big));
}
function ring(x, y, z, color, a, life, grow) {
  const r = rings.find((q) => !q.on) || rings[0];
  r.on = true; r.t = 0; r.life = life; r.grow = grow; r.a = a;
  r.m.material.color.setHex(color); r.m.material.opacity = a;
  r.m.position.set(x, y, z); r.m.scale.setScalar(1); r.m.visible = true;
}
export function ringPulse(p, color) { ring(p[0], p[1] + 0.2, p[2], color, 0.8, 0.8, 6); }

// ------------------------------------------------------------------ proyectiles visibles
export function syncProjectile(id, kind, x, y, z) {
  let m = projMeshes.get(id);
  if (!m) {
    const g = new THREE.Group();
    if (kind === 'gren') {
      g.add(new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), new THREE.MeshLambertMaterial({ color: 0x3f5030 })));
      const top = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, 0.04), new THREE.MeshBasicMaterial({ color: 0xc8c8c8 })); top.position.y = 0.08; g.add(top);
    } else {
      const bodyM = new THREE.MeshLambertMaterial({ color: kind === 'shell' ? 0xc0a060 : 0x5a5f3a });
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, kind === 'shell' ? 0.7 : 0.9, 8), bodyM);
      body.rotation.x = Math.PI / 2; g.add(body);
      const nose = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.25, 8), new THREE.MeshLambertMaterial({ color: kind === 'shell' ? 0x8a7a50 : 0x3c4228 }));
      nose.rotation.x = -Math.PI / 2; nose.position.z = -0.55; g.add(nose);
      if (kind === 'rpg') for (let i = 0; i < 4; i++) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.16, 0.14), bodyM); f.position.z = 0.4; f.rotation.z = i * Math.PI / 2; g.add(f); }
      const glow = new THREE.Mesh(new THREE.SphereGeometry(kind === 'rpg' ? 0.14 : 0.1, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffa040 }));
      glow.position.z = 0.5; g.add(glow);
    }
    g.userData.kind = kind; g.userData.last = new THREE.Vector3(x, y, z);
    scene.add(g); projMeshes.set(id, g); m = g;
  }
  const last = m.userData.last;
  if (m.userData.kind !== 'gren' && (x !== last.x || z !== last.z || y !== last.y)) m.lookAt(x + (x - last.x), y + (y - last.y), z + (z - last.z));
  else if (m.userData.kind === 'gren') m.rotation.x += 0.4;
  m.position.set(x, y, z);
  // estela a lo largo del trayecto
  if (pSmoke && m.userData.kind !== 'gren') {
    const dx = x - last.x, dy = y - last.y, dz = z - last.z, d = Math.hypot(dx, dy, dz);
    if (d > 0.01 && d < 20) {
      const n = Math.min(8, Math.ceil(d / 0.9));
      for (let i = 0; i < n; i++) {
        const t = (i + 1) / n, px = last.x + dx * t, py = last.y + dy * t, pz = last.z + dz * t;
        const rpg = m.userData.kind === 'rpg';
        pSmoke.add(px, py, pz, rnd(-0.3, 0.3), rnd(0.1, 0.5), rnd(-0.3, 0.3), rnd(0.8, 1.5), 0.15, rpg ? 0.9 : 0.7, 0xd8d8d8, 0.4, -0.05, 1);
        pGlow.add(px, py, pz, 0, 0, 0, 0.12, rpg ? 0.5 : 0.35, 0.05, 0xff9a30, 0.9);
      }
    }
    flashLight(x, y, z, 0xff8a30, 6, 0.1, 9);
  }
  last.set(x, y, z);
}
export function pruneProjectiles(alive) {
  for (const [id, m] of projMeshes) {
    if (alive.has(id)) continue;
    scene.remove(m);
    m.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
    projMeshes.delete(id);
  }
}

// ------------------------------------------------------------------ actualización por frame
export function updateEffects(dt) {
  if (!pSmoke) return;
  dt = Math.min(dt, 0.05);
  let scale = 600;
  if (renderer && camera) {
    const h = renderer.domElement.height || 720;
    scale = h / (2 * Math.tan((camera.fov * Math.PI / 180) / 2));
  }
  pSmoke.update(dt, scale);
  pGlow.update(dt, scale);
  debris.update(dt);
  updateTracers(dt);
  updateFires(dt);
  for (const f of fireballs) {
    if (!f.on) continue;
    f.t += dt;
    const k = f.t / f.life;
    if (k >= 1) { f.on = false; f.m.visible = false; continue; }
    f.m.scale.setScalar(0.6 + f.size * Math.sqrt(k));
    f.m.material.opacity = (1 - k) * (1 - k);
    f.m.material.color.setHSL(0.1 - k * 0.08, 1, 0.62 - k * 0.3);
  }
  for (const r of rings) {
    if (!r.on) continue;
    r.t += dt;
    const k = r.t / r.life;
    if (k >= 1) { r.on = false; r.m.visible = false; continue; }
    r.m.scale.setScalar(1 + k * r.grow);
    r.m.material.opacity = r.a * (1 - k);
  }
  if (light) {
    const u = light.userData;
    u.t += dt;
    const k = u.t / u.dur;
    light.intensity = k >= 1 ? 0 : u.peak * (1 - k) * (1 - k);
  }
}
