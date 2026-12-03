// Escena 3D: terreno, edificios, banderas, efectos y arma en primera persona
import * as THREE from 'three';
import { terrainHeight } from '/shared/world.js';
import { makeGun, M, textSprite } from './models.js';
import { isTouch } from './input.js';
import { createPlacer, getProp, worldMaterial, worldAssetsLoaded, onWorldAssets } from './assets_world.js';

export let renderer, scene, camera, vmScene, vmCamera;
let sun, hemi, vmHemi, quality = 'med', curTheme = null, lastMap = null;
const sunOff = new THREE.Vector3(80, 140, 50);
let worldGroup = null;           // todo lo que construye buildWorld (se libera en destroyWorld)
const own = [];                  // geometrías/materiales/texturas propios del mundo (no los cacheados de models.js)
const flagObjs = [];
const tmpV = new THREE.Vector3();
const track = (o) => { own.push(o); return o; };

// ------------------------------------------------------------------ opciones gráficas
// Estado pedido por el usuario (null = "no elegido": se deriva de `quality` como antes de existir applyGraphics).
const gfx = { shadows: null, renderScale: 1, drawDistance: null, brightness: 1, particles: null, aa: null };
const SHADOW_LEVELS = { low: { size: 1024, half: 60 }, high: { size: 2048, half: 80 } };
const DRAW_MUL = { near: 0.7, mid: 1, far: 1.25 };
const PARTICLE_FRAC = { low: 0, med: 0.58, high: 1 };   // fracción de las partículas ambientales (nieve/polvo) visibles
let appliedShadowSize = 0, appliedShadowHalf = 0, appliedPixelRatio = 0, skyK = 1, aaAtCreation = false;
export let needsReload = false;  // true si 'aa' pedido difiere del contexto WebGL creado (el antialias solo se fija al crear el canvas)
export const graphicsNeedsReload = () => needsReload;

export function initRender(canvas, q, settings) {
  quality = q;
  // El antialias (MSAA) solo se puede elegir al crear el contexto WebGL. Si el llamador pasa los ajustes se respeta 'aa';
  // si no, se mantiene el comportamiento histórico (solo en calidad alta).
  aaAtCreation = settings && typeof settings.aa === 'boolean' ? settings.aa : q === 'high';
  renderer = new THREE.WebGLRenderer({ canvas, antialias: aaAtCreation, powerPreference: 'high-performance' });
  renderer.autoClear = false;
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0xaec3d6);
  scene.fog = new THREE.Fog(0xaec3d6, 40, q === 'low' ? 210 : 300);
  camera = new THREE.PerspectiveCamera(75, 1, 0.08, 700);
  camera.rotation.order = 'YXZ';
  hemi = new THREE.HemisphereLight(0xdfeeff, 0x6a5a40, 1.35);
  scene.add(hemi);
  sun = new THREE.DirectionalLight(0xfff0d8, 2.2);
  sun.position.set(80, 140, 50);
  scene.add(sun); scene.add(sun.target);
  vmScene = new THREE.Scene();
  vmCamera = new THREE.PerspectiveCamera(55, 1, 0.01, 10);
  vmHemi = new THREE.HemisphereLight(0xdfeeff, 0x6a5a40, 1.6);
  vmScene.add(vmHemi);
  const vl = new THREE.DirectionalLight(0xfff0d8, 1.6); vl.position.set(1, 2, 1); vmScene.add(vl);
  sun.shadow.bias = -0.0008;
  if (settings && typeof settings === 'object') readGraphics(settings);
  refreshGraphics();
  resize();
  window.addEventListener('resize', resize);
}

// Cielo, niebla y luces según el tema del mapa
export function applyTheme(t) {
  curTheme = t;
  scene.background = new THREE.Color(t.sky);
  scene.fog.color.set(t.fog ?? t.sky);
  hemi.color.set(t.hemiSky); hemi.groundColor.set(t.hemiGround); hemi.intensity = t.hemi;
  vmHemi.color.set(t.hemiSky); vmHemi.groundColor.set(t.hemiGround); vmHemi.intensity = t.hemi * 1.15;
  sun.color.set(t.sun); sun.intensity = t.sunI;
  sunOff.set(t.sunPos[0], t.sunPos[1], t.sunPos[2]);
  applyFog();
}
// Niebla y plano lejano. Sin 'drawDistance' elegido se conserva el comportamiento histórico (calidad baja = 75 %).
function applyFog() {
  if (!scene || !scene.fog) return;
  const t = curTheme;
  const mul = gfx.drawDistance ? DRAW_MUL[gfx.drawDistance] : (quality === 'low' ? 0.75 : 1);
  scene.fog.near = (t ? t.fogNear : 40) * (gfx.drawDistance === 'near' ? 0.8 : 1);
  scene.fog.far = (t ? t.fogFar : 300) * mul;
  // Más allá de la niebla todo es del color del horizonte: no se dibuja. El cielo (esfera de 520) se escala para caber.
  const far = Math.min(700, Math.max(520, scene.fog.far + 90));
  if (camera && camera.far !== far) { camera.far = far; camera.updateProjectionMatrix(); }
  skyK = Math.min(1, (far - 30) / 520);
}

const validEnum = (v, list) => list.includes(v);
// Lee los campos válidos de `settings` (los inválidos o ausentes conservan el valor actual).
function readGraphics(st) {
  if (validEnum(st.shadows, ['off', 'low', 'high'])) gfx.shadows = st.shadows;
  if (Number.isFinite(st.renderScale)) gfx.renderScale = Math.min(1.5, Math.max(0.5, st.renderScale));
  if (validEnum(st.drawDistance, ['near', 'mid', 'far'])) gfx.drawDistance = st.drawDistance;
  if (Number.isFinite(st.brightness)) gfx.brightness = Math.min(1.3, Math.max(0.7, st.brightness));
  if (validEnum(st.particles, ['low', 'med', 'high'])) gfx.particles = st.particles;
  if (typeof st.aa === 'boolean') gfx.aa = st.aa;
}

// Aplica los ajustes gráficos EN CALIENTE (sin recrear el renderer), salvo 'aa'.
//  - shadows, renderScale, drawDistance, brightness, particles(ambiente): inmediato.
//  - quality: si cambia, se reconstruye el mundo actual (densidad de hierba/ventanas/nubes/terreno/props GLB).
//  - aa: el MSAA se fija al crear el contexto WebGL; aquí solo se compara y se actualiza `needsReload`
//    (la UI debe avisar "se aplica al reiniciar"; initRender(canvas, q, settings) lo respeta en el siguiente arranque).
// Campos ausentes/ inválidos se ignoran. Devuelve { needsReload }.
export function applyGraphics(settings) {
  if (!renderer || !settings || typeof settings !== 'object') return { needsReload };
  readGraphics(settings);
  if (validEnum(settings.quality, ['low', 'med', 'high']) && settings.quality !== quality) { setQuality(settings.quality); return { needsReload }; }
  refreshGraphics();
  return { needsReload };
}

// Estado efectivo (diagnóstico / pruebas). Asigna un objeto: no usar por fotograma.
export function getGraphicsState() {
  return {
    quality, shadows: effectiveShadows(), renderScale: gfx.renderScale, pixelRatio: renderer ? renderer.getPixelRatio() : 0,
    drawDistance: gfx.drawDistance, fogFar: scene ? scene.fog.far : 0, cameraFar: camera ? camera.far : 0, brightness: gfx.brightness,
    aaRequested: gfx.aa, aaActive: aaAtCreation, needsReload,
  };
}

// La elección explícita (settings.shadows) manda; sin ella se deriva de la calidad como siempre (low→off, med→low, high→high).
function effectiveShadows() {
  return gfx.shadows ?? (quality === 'low' ? 'off' : quality === 'high' ? 'high' : 'low');
}
function refreshGraphics() {
  if (!renderer) return;
  // sombras
  const lvl = effectiveShadows(), on = lvl !== 'off';
  renderer.shadowMap.enabled = on;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  sun.castShadow = on;
  if (on) {
    const L = SHADOW_LEVELS[lvl];
    if (L.size !== appliedShadowSize || L.half !== appliedShadowHalf) {
      sun.shadow.mapSize.set(L.size, L.size);
      const c = sun.shadow.camera;
      c.left = -L.half; c.right = L.half; c.top = L.half; c.bottom = -L.half; c.near = 10; c.far = 320;
      c.updateProjectionMatrix();
      if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }   // se recrea con el nuevo tamaño
      appliedShadowSize = L.size; appliedShadowHalf = L.half;
    }
  } else if (sun.shadow.map) {   // libera la memoria del mapa de sombras mientras están apagadas
    sun.shadow.map.dispose(); sun.shadow.map = null; appliedShadowSize = 0; appliedShadowHalf = 0;
  }
  // brillo: LinearToneMapping multiplica por la exposición; con 1.0 se desactiva (cero coste y mismo aspecto de siempre)
  const b = Math.abs(gfx.brightness - 1) < 0.005 ? 1 : gfx.brightness;
  const tm = b === 1 ? THREE.NoToneMapping : THREE.LinearToneMapping;
  if (renderer.toneMapping !== tm) renderer.toneMapping = tm;   // cambia el programa de los materiales una vez (breve tirón)
  renderer.toneMappingExposure = b;
  // antialias
  needsReload = gfx.aa !== null && gfx.aa !== aaAtCreation;
  applyFog();
  resize();
}

export function setQuality(q) {
  const changed = q !== quality;
  quality = q;
  refreshGraphics();
  // La densidad de hierba, ventanas, nubes, resolución del terreno y modelos GLB se decide al construir el mundo:
  // reconstruirlo es la única forma honesta de aplicar el cambio en caliente.
  if (changed && lastMap && worldGroup) buildWorld(lastMap);
}

// Resolución interna: min(dpr, tope por calidad) * renderScale, con presupuesto de píxeles en móvil.
const DPR_CAP = { low: isTouch ? 1 : 0.85, med: 1.25, high: 2 };
const TOUCH_MAX_PIXELS = 1.7e6;
export function resize() {
  if (!renderer) return;
  const w = window.innerWidth, h = window.innerHeight;
  const dpr = window.devicePixelRatio || 1;
  let ratio = Math.min(dpr, DPR_CAP[quality] ?? 1.25) * gfx.renderScale;
  ratio = Math.min(ratio, isTouch ? 1.5 : 2.5);
  if (isTouch) ratio = Math.min(ratio, Math.sqrt(TOUCH_MAX_PIXELS / Math.max(1, w * h)));
  ratio = Math.max(0.35, ratio);
  if (Math.abs(ratio - appliedPixelRatio) > 0.001) { appliedPixelRatio = ratio; renderer.setPixelRatio(ratio); }
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  vmCamera.aspect = w / h; vmCamera.updateProjectionMatrix();
}

// ------------------------------------------------------------------ mundo
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth01 = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _c = new THREE.Color();
const _Y = new THREE.Vector3(0, 1, 0);
const Q_AXLE_Z = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2);   // cilindro con eje a lo largo de Z
const Q_AXLE_X = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);   // cilindro con eje a lo largo de X
const hash2 = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };

let ambient = null;              // {sky, sun, clouds:[], parts}
const baseFlags = [];            // banderas de base (solo animación)
let softTex = null;

function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function cloudTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 96;
  const g = c.getContext('2d');
  const blobs = [[70, 58, 44], [112, 46, 50], [156, 52, 48], [196, 60, 38], [132, 62, 46], [92, 64, 34]];
  for (const [x, y, r] of blobs) {
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,.85)'); gr.addColorStop(0.55, 'rgba(255,255,255,.4)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 96);
  }
  g.globalCompositeOperation = 'source-atop';
  const sh = g.createLinearGradient(0, 30, 0, 96);
  sh.addColorStop(0, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(120,135,160,.45)');
  g.fillStyle = sh; g.fillRect(0, 0, 256, 96);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Crea un InstancedMesh a partir de una lista [{x,y,z,sx,sy,sz,ry?,q?,c}]
function makeInst(geo, mat, list, shadow, parent) {
  if (!list.length) return null;
  const mesh = new THREE.InstancedMesh(geo, mat, list.length);
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    _p.set(it.x, it.y, it.z); _s.set(it.sx, it.sy, it.sz);
    if (it.q) _q.copy(it.q); else if (it.ry) _q.setFromAxisAngle(_Y, it.ry); else _q.identity();
    _m4.compose(_p, _q, _s);
    mesh.setMatrixAt(i, _m4);
    mesh.setColorAt(i, it.c && it.c.isColor ? _c.copy(it.c) : _c.setHex(it.c ?? 0xffffff));
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.castShadow = !!shadow; mesh.receiveShadow = true;
  (parent || worldGroup).add(mesh); track(mesh);
  return mesh;
}
const shade = (hex, m) => new THREE.Color(hex).multiplyScalar(m);

export function buildWorld(map) {
  if (worldGroup) destroyWorld();
  lastMap = map;
  worldGroup = new THREE.Group();
  scene.add(worldGroup);
  const theme = map.theme;
  if (!curTheme) applyTheme(theme);
  buildSky(theme, map);
  buildTerrain(map);
  buildProps(map);
  buildFlags(map);
  buildAmbient(theme, map);
}

// ---- cielo con degradado, sol y nubes
function buildSky(theme) {
  const hor = new THREE.Color(theme.fog ?? theme.sky), mid = new THREE.Color(theme.sky);
  const zen = mid.clone().lerp(new THREE.Color(0x3f6fb5), 0.5).multiplyScalar(0.92);
  const geo = track(new THREE.SphereGeometry(520, quality === 'low' ? 14 : 24, quality === 'low' ? 8 : 16));
  const pos = geo.attributes.position, cols = new Float32Array(pos.count * 3), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, pos.getY(i) / 520);
    const k = Math.pow(t, 0.7);
    if (k < 0.3) c.copy(hor).lerp(mid, smooth01(0, 0.3, k)); else c.copy(mid).lerp(zen, (k - 0.3) / 0.7);
    cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const mat = track(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  const sky = new THREE.Mesh(geo, mat);
  sky.renderOrder = -100; sky.frustumCulled = false;
  worldGroup.add(sky);

  softTex = track(glowTexture());
  const sunMat = track(new THREE.SpriteMaterial({ map: softTex, color: theme.sun, fog: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending, opacity: 0.9 }));
  const sun = new THREE.Sprite(sunMat); sun.scale.set(130, 130, 1); sun.renderOrder = -90; sun.frustumCulled = false;
  worldGroup.add(sun);

  const clouds = [];
  const n = quality === 'high' ? 22 : quality === 'med' ? 16 : 8;
  const cTex = track(cloudTexture());
  const tint = new THREE.Color(0xffffff).lerp(new THREE.Color(theme.sun), 0.3);
  const cMat = track(new THREE.SpriteMaterial({ map: cTex, color: tint, fog: false, depthWrite: false, transparent: true, opacity: 0.8 }));
  for (let i = 0; i < n; i++) {
    const sp = new THREE.Sprite(cMat);
    const w = 90 + hash2(i, 3) * 90;
    sp.scale.set(w, w * 0.36, 1);
    sp.renderOrder = -80; sp.frustumCulled = false;
    worldGroup.add(sp);
    // desplazamiento respecto a la cámara (así el plano lejano reducido por 'drawDistance' no los recorta)
    clouds.push({ sp, ox: (hash2(i, 7) - 0.5) * 900, oy: 85 + hash2(i, 11) * 70, oz: (hash2(i, 13) - 0.5) * 900, w, v: 1.2 + hash2(i, 17) * 2.2 });
  }
  ambient = { sky, sun, clouds, parts: null };
}

// ---- partículas ambientales (solo calidad media/alta)
function buildAmbient(theme, map) {
  const kind = map.mapId === 'nieve' ? 'snow' : map.mapId === 'dunas' ? 'dust' : null;
  if (!kind) return;
  const n = 650;   // máximo; cuántas se dibujan lo decide 'particles' / calidad (drawRange) sin reconstruir
  const W = 38, below = kind === 'snow' ? 2 : 1.8, above = kind === 'snow' ? 16 : 7;
  const pos = new Float32Array(n * 3), vel = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    pos[i * 3] = (Math.random() * 2 - 1) * W; pos[i * 3 + 1] = -below + Math.random() * (below + above); pos[i * 3 + 2] = (Math.random() * 2 - 1) * W;
    if (kind === 'snow') { vel[i * 3] = 0; vel[i * 3 + 1] = -(1.8 + Math.random() * 1.6); vel[i * 3 + 2] = 0; }
    else { vel[i * 3] = 4 + Math.random() * 4; vel[i * 3 + 1] = (Math.random() - 0.5) * 0.6; vel[i * 3 + 2] = 1 + Math.random() * 1.5; }
  }
  const geo = track(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = track(new THREE.PointsMaterial({
    map: softTex, color: kind === 'snow' ? 0xffffff : 0xe8cf9a, size: kind === 'snow' ? 0.32 : 0.55, sizeAttenuation: true,
    transparent: true, opacity: kind === 'snow' ? 0.9 : 0.35, depthWrite: false,
  }));
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false; pts.renderOrder = 5;
  worldGroup.add(pts);
  ambient.parts = { points: pts, pos, vel, n, W, below, above, kind, init: false, simN: 0 };
  geo.setDrawRange(0, 0);
}

export function updateAmbient(dt, t) {
  if (!ambient) return;
  const cam = camera.position;
  ambient.sky.position.copy(cam);
  ambient.sky.scale.setScalar(skyK);
  _p.copy(sunOff).normalize().multiplyScalar(470 * skyK).add(cam);
  ambient.sun.position.copy(_p);
  ambient.sun.scale.set(130 * skyK, 130 * skyK, 1);
  for (const c of ambient.clouds) {
    c.ox += c.v * dt;
    if (c.ox > 450) c.ox = -450;
    c.sp.position.set(cam.x + c.ox * skyK * 0.7, c.oy * skyK + cam.y * (1 - skyK), cam.z + c.oz * skyK * 0.7);
    c.sp.scale.set(c.w * skyK, c.w * 0.36 * skyK, 1);
  }
  const a = ambient.parts;
  if (!a) return;
  const frac = PARTICLE_FRAC[gfx.particles ?? (quality === 'low' ? 'low' : quality === 'high' ? 'high' : 'med')];
  const n = Math.round(a.n * frac);
  a.points.visible = n > 0;
  if (!a.points.visible) return;
  a.points.geometry.setDrawRange(0, n);
  const { pos, vel, W } = a;
  if (n > a.simN) {   // partículas que no se simulaban: se reparten alrededor de la cámara al activarse
    for (let i = a.simN; i < n; i++) { const k = i * 3; pos[k] = cam.x + (Math.random() * 2 - 1) * W; pos[k + 1] = cam.y - a.below + Math.random() * (a.below + a.above); pos[k + 2] = cam.z + (Math.random() * 2 - 1) * W; }
    a.simN = n;
  } else if (n < a.simN) a.simN = n;
  const lo = cam.y - a.below, span = a.below + a.above;
  const snow = a.kind === 'snow';
  for (let i = 0; i < n; i++) {
    const k = i * 3;
    let x = pos[k] + vel[k] * dt, y = pos[k + 1] + vel[k + 1] * dt, z = pos[k + 2] + vel[k + 2] * dt;
    if (snow) { x += Math.sin(t * 1.1 + i) * 0.5 * dt; z += Math.cos(t * 0.9 + i * 1.7) * 0.5 * dt; }
    else y += Math.sin(t * 0.8 + i) * 0.25 * dt;
    let d = x - cam.x; if (d > W) x -= 2 * W; else if (d < -W) x += 2 * W;
    d = z - cam.z; if (d > W) z -= 2 * W; else if (d < -W) z += 2 * W;
    if (y < lo) y += span; else if (y > lo + span) y -= span;
    pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
  }
  a.points.geometry.attributes.position.needsUpdate = true;
}

// ---- terreno (colores según tema y estilo)
// caminos de tierra: bases -> banderas más cercanas y entre banderas consecutivas
function buildPaths(map) {
  const segs = [];
  const fl = [...map.flags].sort((a, b) => a.x - b.x);
  const nearest = (p) => fl.reduce((best, f) => (!best || Math.hypot(f.x - p.x, f.z - p.z) < Math.hypot(best.x - p.x, best.z - p.z) ? f : best), null);
  for (let i = 0; i < fl.length - 1; i++) segs.push([fl[i].x, fl[i].z, fl[i + 1].x, fl[i + 1].z]);
  if (fl.length) for (const b of map.bases) { const f = nearest(b); segs.push([b.x, b.z, f.x, f.z]); }
  else segs.push([map.bases[0].x, map.bases[0].z, 0, 0], [0, 0, map.bases[1].x, map.bases[1].z]);
  return segs;
}
function pathDist(segs, x, z) {
  let best = 1e9;
  for (const s of segs) {
    const dx = s[2] - s[0], dz = s[3] - s[1], l2 = dx * dx + dz * dz || 1;
    const t = clamp01(((x - s[0]) * dx + (z - s[1]) * dz) / l2);
    const d = Math.hypot(x - (s[0] + dx * t), z - (s[1] + dz * t));
    if (d < best) best = d;
  }
  return best;
}
function buildTerrain(map) {
  const theme = map.theme, style = map.style, limit = map.limit, mapId = map.mapId;
  const size = 2 * limit + 60;
  const cap = quality === 'high' ? 220 : quality === 'med' ? 170 : 100;
  const cell = quality === 'high' ? 2.4 : quality === 'med' ? 2.8 : 3.8;
  const seg = Math.max(40, Math.min(cap, Math.round(size / cell)));
  const geo = track(new THREE.PlaneGeometry(size, size, seg, seg));
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const col = new THREE.Color();
  const grassA = new THREE.Color(theme.grassA), grassB = new THREE.Color(theme.grassB), dirt = new THREE.Color(theme.dirt);
  const rock = new THREE.Color(theme.rock), snow = new THREE.Color(theme.snow), asphalt = new THREE.Color(theme.asphalt ?? 0x4a4b4e);
  const curb = new THREE.Color(0xaaa9a2), lot = new THREE.Color(theme.grassA).multiplyScalar(0.9);
  const patch = new THREE.Color(theme.grassA).multiplyScalar(mapId === 'colinas' ? 0.72 : mapId === 'dunas' ? 0.9 : 0.93);
  const urban = style === 'urban', port = style === 'port';
  const S = theme.block || 36, H = theme.blockHalf || 12;
  const rockLine = theme.rockLine ?? 14, snowLine = theme.snowLine ?? 42;
  const paths = urban ? [] : buildPaths(map);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const y = terrainHeight(x, z);
    pos.setY(i, y);
    const n = (Math.sin(x * 0.21) * Math.cos(z * 0.17) + Math.sin(x * 0.05 + z * 0.07)) * 0.25 + 0.5;
    const n2 = (Math.sin(x * 0.53 + z * 0.31) * Math.sin(z * 0.47 - x * 0.19) + 1) * 0.5;        // grano fino
    const n3 = (Math.sin(x * 0.045 + 1.3) * Math.cos(z * 0.052 - 0.7) + Math.sin((x + z) * 0.021)) * 0.25 + 0.5;   // manchas grandes
    col.copy(grassA).lerp(grassB, clamp01(n));
    if (!urban && !port) {
      if (mapId === 'dunas') {
        const rip = 0.5 + 0.5 * Math.sin((x * 0.9 + Math.sin(z * 0.11) * 3) * 0.8 + z * 0.25);   // rizos de arena
        col.multiplyScalar(0.93 + 0.1 * rip);
        col.lerp(patch, smooth01(0.55, 0.9, n3) * 0.5);
      } else {
        col.lerp(patch, smooth01(0.5, 0.85, n3) * (mapId === 'colinas' ? 0.75 : 0.45));
        col.multiplyScalar(0.93 + 0.13 * n2);
      }
    } else col.multiplyScalar(0.96 + 0.08 * n2);
    if (urban) {
      const dx = Math.abs(x - Math.round(x / S) * S) - H, dz = Math.abs(z - Math.round(z / S) * S) - H;
      const st = Math.max(dx, dz);                      // > 0: calle (fuera de los lotes)
      const k = smooth01(-1.3, 1.3, st);
      const kb = smooth01(-3.4, -1.9, st) * (1 - k);    // acera
      col.lerp(lot, smooth01(-9, -4, st) * 0.45).lerp(curb, kb * 0.85).lerp(asphalt, k);
      if (st > -1.9 && st < -1.2) col.multiplyScalar(0.6);       // bordillo (junta oscura)
      if (k > 0.5) col.multiplyScalar(0.92 + 0.14 * ((Math.sin(x * 0.9) * Math.sin(z * 1.1) + 1) / 2));
    } else {
      const pd = pathDist(paths, x, z) + Math.sin(x * 0.31 + z * 0.17) * 0.9 + (n2 - 0.5) * 1.6;
      let nearF = 1e9;
      for (const f of map.flags) nearF = Math.min(nearF, Math.hypot(x - f.x, z - f.z) - f.r - 6);
      for (const b of map.bases) nearF = Math.min(nearF, Math.hypot(x - b.x, z - b.z) - 26);
      if (nearF < 8) col.lerp(dirt, Math.min(1, (8 - nearF) / 8) * (port ? 0.5 : 0.85));
      if (pd < 5 && !port) col.lerp(dirt, smooth01(5, 1.8, pd) * (mapId === 'nieve' ? 0.55 : 0.9)).multiplyScalar(1 - 0.06 * smooth01(2, 0.3, pd));
      if (port) {
        col.multiplyScalar(0.92 + 0.14 * ((Math.sin(x * 0.4 + z * 0.13) * Math.cos(z * 0.35) + 1) / 2));   // losas de concreto
        const jx = Math.abs(((x % 12) + 12) % 12 - 6), jz = Math.abs(((z % 12) + 12) % 12 - 6);
        if (jx > 5.8 || jz > 5.8) col.multiplyScalar(0.84);                                                    // juntas de las losas
        if (pd < 4) col.lerp(asphalt, smooth01(4, 1.5, pd) * 0.7);
        if (n3 > 0.78) col.lerp(new THREE.Color(0x3d3c3a), 0.35);                                              // manchas de aceite
      }
    }
    const rockW = clamp01((y - rockLine) / 10) * (0.7 + 0.6 * n), snowW = clamp01((y - snowLine) / 10);
    if (snowLine < rockLine) { if (snowW > 0) col.lerp(snow, snowW); if (rockW > 0) col.lerp(rock, Math.min(1, rockW) * 0.75); }
    else { if (rockW > 0) col.lerp(rock, Math.min(1, rockW)); if (snowW > 0) col.lerp(snow, snowW); }
    colors[i * 3] = col.r; colors[i * 3 + 1] = col.g; colors[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const terrain = new THREE.Mesh(geo, track(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true })));
  terrain.receiveShadow = true;
  worldGroup.add(terrain);
}

// ---- cajas del mapa: edificios, vehículos abandonados, contenedores, grúas, rocas, árboles
// Cada caja se dibuja con un modelo GLB (assets_world.js) escalado a la caja de colisión; si el GLB no está
// (o la calidad es 'low' para props menores) se usa el aspecto procedural de siempre (cajas instanciadas).
let propsGroup = null, propsOwn = null;
function rebuildProps(map, wg) {
  if (worldGroup !== wg || !propsGroup) return;
  worldGroup.remove(propsGroup);
  for (const o of propsOwn) { try { o.dispose(); } catch { /* ya liberado */ } }
  const dead = new Set(propsOwn);   // evita que `own` acumule referencias a objetos ya liberados
  for (let i = own.length - 1; i >= 0; i--) if (dead.has(own[i])) own.splice(i, 1);
  propsGroup = null; propsOwn = null;
  buildProps(map);
}
function buildProps(map) {
  const theme = map.theme, style = map.style;
  propsGroup = new THREE.Group(); propsOwn = [];
  worldGroup.add(propsGroup);
  const group = propsGroup;
  const tk = (o) => { propsOwn.push(o); return track(o); };
  const placer = worldAssetsLoaded() ? createPlacer(map, quality) : null;
  if (!placer) { const wg = worldGroup; onWorldAssets(() => { if (worldGroup === wg && !placer) rebuildProps(map, wg); }); }
  const boxGeo = tk(new THREE.BoxGeometry(1, 1, 1));
  const cylGeo = tk(new THREE.CylinderGeometry(1, 1, 1, 10));
  const matFlat = tk(new THREE.MeshLambertMaterial({ flatShading: true }));
  const solid = [], deco = [], wheels = [], rocks = [], trees = [];
  const item = (b, c) => ({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, z: (b.z0 + b.z1) / 2, sx: b.x1 - b.x0, sy: b.y1 - b.y0, sz: b.z1 - b.z0, c });
  const part = (list, cx, cy, cz, sx, sy, sz, c) => list.push({ x: cx, y: cy, z: cz, sx, sy, sz, c });
  const roofCol = style === 'urban' ? 0x4d4f52 : map.mapId === 'nieve' ? 0xeef2f5 : map.mapId === 'dunas' ? 0x9d8460 : 0x6b4f3f;
  const blds = [];
  const fnd = style === 'urban' ? 0x6a6b6c : map.mapId === 'dunas' ? 0x9b7a55 : 0x5f5d58;

  for (const b of map.boxes) {
    const w = b.x1 - b.x0, d = b.z1 - b.z0, h = b.y1 - b.y0, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    if (placer && placer.place(b)) {
      // cimiento oscuro bajo edificios (tapa huecos en pendientes)
      if (b.k === 'bld' || b.k === 'hangar') part(deco, cx, b.y0 - 0.5, cz, w - 0.15, 1.6, d - 0.15, fnd);
      continue;
    }
    switch (b.k) {
      case 'rock': rocks.push(b); break;
      case 'tree': trees.push(b); break;
      case 'car': {
        const horiz = w > d, L = horiz ? w : d, Wd = horiz ? d : w;
        const base = b.y0;
        const bodyTop = base + 1.05;
        const body = { ...item({ x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1, y0: base + 0.38, y1: bodyTop }, b.c) };
        solid.push(body);
        const cl = L * 0.5, cw = Wd * 0.88, ch = Math.max(0.3, b.y1 - bodyTop);
        const off = L * 0.04;
        part(solid, horiz ? cx - off : cx, bodyTop + ch / 2, horiz ? cz : cz - off, horiz ? cl : cw, ch, horiz ? cw : cl, 0x1d232b);
        part(solid, horiz ? cx - off : cx, b.y1 + 0.03, horiz ? cz : cz - off, horiz ? cl + 0.1 : cw + 0.1, 0.07, horiz ? cw + 0.1 : cl + 0.1, shade(b.c, 0.85));
        for (const sa of [-1, 1]) for (const sc of [-1, 1]) {
          const along = sa * L * 0.31, across = sc * (Wd / 2 - 0.02);
          wheels.push({ x: horiz ? cx + along : cx + across, y: base + 0.42, z: horiz ? cz + across : cz + along, sx: 0.34, sy: 0.26, sz: 0.34, q: horiz ? Q_AXLE_Z : Q_AXLE_X, c: 0x141414 });
        }
        break;
      }
      case 'container': {
        const horiz = w > d;
        solid.push(item(b, b.c));
        const dk = shade(b.c, 0.62), mid = shade(b.c, 0.8);
        part(deco, cx, b.y0 + 0.13, cz, w + 0.07, 0.24, d + 0.07, dk);
        part(deco, cx, b.y1 - 0.1, cz, w + 0.07, 0.2, d + 0.07, dk);
        for (const e of [-1, 1]) {
          if (horiz) {
            const ex = e < 0 ? b.x0 - 0.04 : b.x1 + 0.04;
            part(deco, ex, cy(b), cz, 0.1, h * 0.84, d * 0.84, mid);
            part(deco, ex + e * 0.02, cy(b), cz, 0.08, h * 0.84, 0.07, 0x2d2d2d);
          } else {
            const ez = e < 0 ? b.z0 - 0.04 : b.z1 + 0.04;
            part(deco, cx, cy(b), ez, w * 0.84, h * 0.84, 0.1, mid);
            part(deco, cx, cy(b), ez + e * 0.02, 0.07, h * 0.84, 0.08, 0x2d2d2d);
          }
        }
        break;
      }
      case 'crane': {
        solid.push(item(b, b.c));
        const dark = 0x34363a;
        if (w > 5 || d > 5) {
          part(deco, cx, b.y0 + 0.2, cz, w + 0.06, 0.4, d + 0.06, dark);
          part(deco, cx, b.y0 - 1.2, cz, 3.2, 2.4, 2.6, dark);
          part(deco, cx, b.y0 - 1.5, cz, 3.25, 0.7, 2.65, 0x9fb7c8);
        } else {
          part(deco, cx, b.y0 + 0.5, cz, w + 0.9, 1.0, d + 0.9, dark);
          for (let yy = b.y0 + 3; yy < b.y1 - 1; yy += 3.2) part(deco, cx, yy, cz, w + 0.14, 0.34, d + 0.14, dark);
        }
        break;
      }
      case 'bld': case 'hangar': {
        solid.push(item(b, b.c)); blds.push(b);
        break;
      }
      default: solid.push(item(b, b.c));
    }
  }
  function cy(b) { return (b.y0 + b.y1) / 2 + 0.05; }

  // fallback: techos, ventanas, puertas procedurales (solo edificios sin modelo GLB)
  const winPool = [];
  for (const b of blds) {
    const w = b.x1 - b.x0, d = b.z1 - b.z0, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    const hangar = b.k === 'hangar';
    part(deco, cx, b.y1 + 0.15, cz, w + 0.5, 0.3, d + 0.5, hangar ? 0x5d625c : roofCol);
    if (style === 'urban' && hash2(b.x0, b.z0) < 0.5) part(deco, cx + w * 0.15, b.y1 + 0.75, cz - d * 0.1, Math.min(2.4, w * 0.3), 0.9, Math.min(2.4, d * 0.3), 0x6a6d70);
    const ground = terrainHeight(cx, cz);
    const floors = Math.max(1, Math.floor((b.y1 - ground) / 3.1));
    const faces = [
      { axis: 'x', c: b.x0 - 0.04, len: d, o: b.z0 }, { axis: 'x', c: b.x1 + 0.04, len: d, o: b.z0 },
      { axis: 'z', c: b.z0 - 0.04, len: w, o: b.x0 }, { axis: 'z', c: b.z1 + 0.04, len: w, o: b.x0 },
    ];
    faces.forEach((f, fi) => {
      const n = Math.max(1, Math.floor(f.len / 2.6));
      for (let fl = 0; fl < floors; fl++) {
        for (let k = 0; k < n; k++) {
          const along = f.o + (k + 0.5) * (f.len / n);
          const y = ground + 1.7 + fl * 3.1;
          if (y > b.y1 - 0.6) continue;
          const door = fl === 0 && k === Math.floor(n / 2) && fi === (Math.abs(Math.round(b.x0)) % 4);
          if (hangar && !door) continue;
          const ww = door ? (hangar ? 6 : 1.1) : 0.9, hh = door ? (hangar ? 4.5 : 2.1) : 1.1, yy = door ? ground + 1.05 : y;
          const col = door ? 0x3b2e24 : (style === 'urban' ? (hash2(along, y) < 0.5 ? 0x3a4a5a : 0x2c3640) : 0x2c3640);
          const it = f.axis === 'x' ? { x: f.c, y: yy, z: along, sx: 0.08, sy: hh, sz: ww, c: col } : { x: along, y: yy, z: f.c, sx: ww, sy: hh, sz: 0.08, c: col };
          (door ? deco : winPool).push(it);
        }
      }
    });
  }
  const winCap = quality === 'high' ? 14000 : quality === 'med' ? 8000 : 3500;
  const stride = Math.max(1, Math.ceil(winPool.length / winCap));
  for (let i = 0; i < winPool.length; i += stride) deco.push(winPool[i]);

  // plataformas de hormigón bajo los vehículos de las bases
  for (const v of (map.vehicleSpawns || [])) {
    const gy = terrainHeight(v.x, v.z);
    part(deco, v.x, gy + 0.05, v.z, v.type === 'tank' ? 8.6 : 6.4, 0.2, v.type === 'tank' ? 10.6 : 9, style === 'urban' ? 0x56575a : 0x6c6a64);
    for (const sx of [-1, 1]) part(deco, v.x + sx * (v.type === 'tank' ? 4.2 : 3.1), gy + 0.17, v.z, 0.22, 0.05, v.type === 'tank' ? 10.2 : 8.6, 0xd9b823);
  }

  // marcas viales y farolas de la ciudad
  if (style === 'urban') buildStreets(map, deco, placer);

  makeInst(boxGeo, matFlat, solid, true, group);
  makeInst(boxGeo, matFlat, deco, false, group);
  makeInst(cylGeo, matFlat, wheels, false, group);

  // rocas (fallback)
  if (rocks.length) {
    const rockGeo = tk(new THREE.DodecahedronGeometry(0.62, 0));
    makeInst(rockGeo, matFlat, rocks.map((b) => ({ ...item(b, b.c), sx: (b.x1 - b.x0) * 1.05, sy: (b.y1 - b.y0) * 1.05, sz: (b.z1 - b.z0) * 1.05, ry: (b.x0 * 13.37) % 6.28 })), true, group);
  }

  // árboles (fallback)
  if (trees.length) {
    const scrub = theme.treeShape === 'scrub';
    const snowy = (theme.snowLine ?? 99) <= 12;
    const leafBase = new THREE.Color(theme.leaf);
    const trunkList = [], leafList = [];
    for (const b of trees) {
      const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, h = b.y1 - b.y0;
      const sh = 0.75 + hash2(cx, cz) * 0.4;
      const lc = leafBase.clone().multiplyScalar(sh);
      if (scrub) {
        trunkList.push({ x: cx, y: b.y0 + h * 0.4, z: cz, sx: 0.3, sy: h * 0.8, sz: 0.3, c: theme.trunk });
        const r = h * (0.85 + hash2(cz, cx) * 0.3);
        leafList.push({ x: cx, y: b.y0 + h * 0.82, z: cz, sx: r, sy: r * 0.3, sz: r * (0.85 + hash2(cx, 5) * 0.3), c: lc, ry: hash2(cx, cz) * 6 });
        leafList.push({ x: cx + r * 0.35, y: b.y0 + h * 0.68, z: cz - r * 0.2, sx: r * 0.5, sy: r * 0.2, sz: r * 0.5, c: lc.clone().multiplyScalar(0.92) });
      } else {
        trunkList.push({ x: cx, y: b.y0 + h * 0.35, z: cz, sx: 0.45, sy: h * 0.7, sz: 0.45, c: theme.trunk });
        const lc2 = snowy ? lc.clone().lerp(new THREE.Color(0xffffff), 0.35) : lc;
        leafList.push({ x: cx, y: b.y0 + h * 0.55, z: cz, sx: h * 0.32, sy: h * 0.55, sz: h * 0.32, c: lc });
        leafList.push({ x: cx, y: b.y0 + h * 0.85, z: cz, sx: h * 0.22, sy: h * 0.4, sz: h * 0.22, c: lc2 });
      }
    }
    makeInst(boxGeo, matFlat, trunkList, true, group);
    const leafGeo = tk(scrub ? new THREE.IcosahedronGeometry(1, 1) : new THREE.ConeGeometry(1, 1, 7));
    makeInst(leafGeo, matFlat, leafList, true, group);
  }

  if (placer) placer.finish(group, tk);
  buildTufts(map, group, tk);
}

// ---- ciudad: líneas de calzada, pasos de cebra y farolas
function buildStreets(map, deco, placer) {
  const theme = map.theme, S = theme.block || 36, limit = map.limit;
  const span = Math.floor((limit - 24) / S);
  const lim = limit - 8;
  const white = 0xd8d6cc, yellow = 0xd9b823;
  const dash = [];
  const put = (x, z, sx, sz, c, yaw) => {
    const y = terrainHeight(x, z) + 0.1;
    dash.push({ x, y, z, sx, sy: 0.07, sz, c, ry: yaw || 0 });
  };
  for (let k = -span - 1; k <= span; k++) {
    const c = (k + 0.5) * S;
    if (Math.abs(c) > lim) continue;
    for (let t = -lim; t < lim; t += 6) {
      const inX = Math.abs(((t % S) + S) % S - S / 2) < 7.5;   // dentro de una intersección
      if (inX) continue;
      put(c, t, 0.22, 3.2, yellow);                              // calle a lo largo de Z
      put(t, c, 3.2, 0.22, yellow);                              // calle a lo largo de X
    }
    // pasos de cebra en cada intersección
    if (quality !== 'low') {
      for (let j = -span - 1; j <= span; j++) {
        const cz = (j + 0.5) * S;
        if (Math.abs(cz) > lim) continue;
        for (let s = -4; s <= 4; s += 1.6) {
          for (const e of [-1, 1]) {
            put(c + s, cz + e * 7.6, 0.8, 2.4, white);
            put(c + e * 7.6, cz + s, 2.4, 0.8, white);
          }
        }
      }
    }
  }
  for (const d of dash) deco.push(d);
  // farolas
  if (placer && quality !== 'low') {
    let n = 0;
    for (let i = -span - 1; i <= span && n < 260; i++) {
      for (let j = -span - 1; j <= span && n < 260; j++) {
        const cx = (i + 0.5) * S, cz = (j + 0.5) * S;
        if (Math.abs(cx) > lim - 10 || Math.abs(cz) > lim - 10) continue;
        const sx = (i + j) % 2 ? 1 : -1;
        const x = cx + sx * 5.6, z = cz + sx * 5.6;
        const y = terrainHeight(x, z);
        // el brazo apunta hacia la calzada (el modelo lo extiende hacia +X)
        if (placer.free('lamp', x, y, z, sx > 0 ? Math.PI * 0.75 : -Math.PI * 0.25)) n++;
      }
    }
  }
}

// ---- matas de hierba / arbustos pequeños repartidos por el suelo (solo calidad media/alta)
function buildTufts(map, group, tk) {
  if (quality === 'low' || map.style === 'urban' || map.style === 'port') return;
  const mapId = map.mapId, theme = map.theme;
  // la densidad sigue a la calidad y a la distancia de dibujado (cerca = menos matas; solo se nota al reconstruir el mundo)
  const count = Math.round((quality === 'high' ? 2600 : 1400) * (gfx.drawDistance === 'near' ? 0.6 : 1) * Math.min(2, (map.limit / 188) * (map.limit / 188)));
  // mata = 5 briznas (triángulos finos) abiertas en abanico
  const verts = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.3, lean = 0.35 + (i % 2) * 0.2, hgt = 0.65 + ((i * 37) % 5) * 0.1;
    const cx = Math.cos(a), cz = Math.sin(a), px = -cz * 0.07, pz = cx * 0.07;
    verts.push(cx * 0.12 - px, 0, cz * 0.12 - pz, cx * 0.12 + px, 0, cz * 0.12 + pz, cx * (0.12 + lean), hgt, cz * (0.12 + lean));
  }
  const geo = tk(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.computeVertexNormals();
  for (let i = 0, n = geo.attributes.normal; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  const mat = tk(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }));
  const base = new THREE.Color(mapId === 'dunas' ? 0x9c8a4a : mapId === 'nieve' ? 0x7d8a7a : theme.grassB).multiplyScalar(mapId === 'colinas' ? 0.8 : 1);
  const list = [];
  const lim = map.limit - 12;
  const blocked = (x, z) => {
    for (const b of map.boxes) if (x > b.x0 - 1.2 && x < b.x1 + 1.2 && z > b.z0 - 1.2 && z < b.z1 + 1.2) return true;
    return false;
  };
  for (let i = 0, n = 0; i < count * 3 && n < count; i++) {
    const x = (hash2(i, 1.7) * 2 - 1) * lim, z = (hash2(i, 9.1) * 2 - 1) * lim;
    const y = terrainHeight(x, z);
    if (mapId === 'nieve' && y > (theme.snowLine ?? 99) + 6) continue;
    let near = false;
    for (const f of map.flags) if (Math.hypot(x - f.x, z - f.z) < f.r + 2) { near = true; break; }
    if (near || blocked(x, z)) continue;
    const s = 0.5 + hash2(i, 3.3) * 0.9;
    const c = base.clone().multiplyScalar(0.8 + hash2(i, 5.5) * 0.45);
    if (mapId === 'colinas' && hash2(i, 7.7) > 0.93) c.setHex([0xd9c243, 0xc7566b, 0xe8e8e0][i % 3]);
    list.push({ x, y: y - 0.05, z, sx: s * 1.2, sy: s * 1.0, sz: s * 1.2, c, ry: hash2(i, 2.2) * 6.28 });
    n++;
  }
  makeInst(geo, mat, list, false, group);
}

// ---- banderas
function waveBase(geo) { return geo.attributes.position.array.slice(); }
function makeCloth(w, h, segX, color, grad, segY = 4) {
  const geo = track(new THREE.PlaneGeometry(w, h, segX, segY));
  const pos = geo.attributes.position, cols = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const v = (pos.getY(i) + h / 2) / h;                 // 0 abajo .. 1 arriba
    let k = grad ? 0.78 + 0.22 * v : 1;
    if (v < 0.13 || v > 0.87) k *= 0.62;                 // ribete oscuro arriba y abajo
    else if (Math.abs(v - 0.5) < 0.06) k *= 1.18;        // franja central clara
    cols[i * 3] = cols[i * 3 + 1] = cols[i * 3 + 2] = k;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const mat = track(new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, vertexColors: true }));
  return { mesh: new THREE.Mesh(geo, mat), mat, base: waveBase(geo), w };
}
function waveCloth(cloth, t, phase = 0) {
  const arr = cloth.mesh.geometry.attributes.position.array, b = cloth.base, hw = cloth.w / 2;
  for (let k = 0; k < arr.length; k += 3) {
    const u = b[k] + hw + 0.1;
    arr[k + 2] = Math.sin(t * 4 + b[k] * 2.5 + phase) * 0.15 * u + Math.sin(t * 2.3 + b[k + 1] * 3 + phase * 1.7) * 0.05 * u;
  }
  cloth.mesh.geometry.attributes.position.needsUpdate = true;
}

function flagPoleMesh(h = 1) {
  const p = worldAssetsLoaded() ? getProp('flag_pole') : null;
  if (!p || !p.fix) return null;
  const m = new THREE.Mesh(p.fix, worldMaterial);        // geometría compartida/cacheada: no se libera con el mundo
  m.scale.setScalar(h); m.castShadow = true;
  return m;
}

function buildFlags(map) {
  flagObjs.length = 0; baseFlags.length = 0;
  const metal = M(0xd0d4d8), gold = M(0xe8b830);
  const poleGeo = track(new THREE.CylinderGeometry(0.07, 0.11, 10, 6));
  const finialGeo = track(new THREE.SphereGeometry(0.22, 8, 6));
  const stoneGeo = track(new THREE.CylinderGeometry(0.9, 1.1, 0.5, 8));
  const tickGeo = track(new THREE.BoxGeometry(0.5, 0.06, 0.2));
  const tickMat = track(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  const sandMat = M(0x6f6c64);
  for (const f of map.flags) {
    const g = new THREE.Group();
    const gy = terrainHeight(f.x, f.z);
    g.position.set(f.x, gy, f.z);
    const glb = flagPoleMesh();
    if (glb) g.add(glb);
    else {
      const stone = new THREE.Mesh(stoneGeo, M(0x77746c)); stone.position.y = 0.2; stone.castShadow = true; g.add(stone);
      const pole = new THREE.Mesh(poleGeo, metal); pole.position.y = 5; pole.castShadow = true; g.add(pole);
      const fin = new THREE.Mesh(finialGeo, gold); fin.position.y = 10.1; g.add(fin);
    }
    // sacos de arena y plataforma alrededor del mástil
    const pad = new THREE.Mesh(track(new THREE.CylinderGeometry(3.2, 3.6, 0.22, 20)), sandMat); pad.position.y = 0.05; pad.receiveShadow = true; g.add(pad);
    const cloth = makeCloth(2.6, 1.6, 10, 0xdddddd, true);
    cloth.mesh.position.set(1.4, 8, 0); cloth.mesh.castShadow = true; g.add(cloth.mesh);
    const pen = makeCloth(1.6, 0.7, 6, 0xdddddd, true, 2);                 // gallardete bajo la bandera
    pen.mesh.position.set(0.9, -0.95, 0); cloth.mesh.add(pen.mesh);
    const ringMat = track(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    const ring = new THREE.Mesh(track(new THREE.RingGeometry(f.r - 0.45, f.r, 64)), ringMat);
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.14; g.add(ring);
    const ring2 = new THREE.Mesh(track(new THREE.RingGeometry(f.r - 1.3, f.r - 1.0, 64)), ringMat);
    ring2.rotation.x = -Math.PI / 2; ring2.position.y = 0.14; g.add(ring2);
    const discMat = track(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    const disc = new THREE.Mesh(track(new THREE.CircleGeometry(f.r - 0.4, 48)), discMat);
    disc.rotation.x = -Math.PI / 2; disc.position.y = 0.12; g.add(disc);
    // marcas del aro (se ven bien sobre cualquier terreno)
    const nT = quality === 'low' ? 12 : 24;
    const ticks = new THREE.InstancedMesh(tickGeo, tickMat, nT);
    for (let i = 0; i < nT; i++) {
      const a = (i / nT) * Math.PI * 2;
      _p.set(Math.cos(a) * (f.r + 0.4), 0.16, Math.sin(a) * (f.r + 0.4)); _s.set(1, 1, 1); _q.setFromAxisAngle(_Y, -a + Math.PI / 2);
      _m4.compose(_p, _q, _s); ticks.setMatrixAt(i, _m4);
    }
    ticks.frustumCulled = false; ticks.renderOrder = 1; g.add(track(ticks));
    ticks.material = tickMat;
    const beamMat = track(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    const beam = new THREE.Mesh(track(new THREE.CylinderGeometry(0.45, 0.45, 40, 8, 1, true)), beamMat);
    beam.position.y = 20; g.add(beam);
    const letter = textSprite(f.id, '#ffffff', 72);
    letter.position.y = 12.4; letter.scale.multiplyScalar(2); g.add(letter);
    track(letter.material); track(letter.material.map);
    worldGroup.add(g);
    flagObjs.push({ g, cloth: cloth.mesh, clothMat: cloth.mat, penMat: pen.mat, clothO: cloth, penO: pen, ringMat, discMat, beamMat, tickMat, beam, ring2, letter, base: cloth.base });
  }
  // banderas de base
  const bPoleGeo = track(new THREE.CylinderGeometry(0.08, 0.1, 7, 6));
  map.bases.forEach((b, t) => {
    const g = new THREE.Group();
    g.position.set(b.x, terrainHeight(b.x, b.z), b.z + (t === 0 ? -6 : 6));
    const glb = flagPoleMesh(0.72);
    if (glb) g.add(glb);
    else {
      const pole = new THREE.Mesh(bPoleGeo, metal); pole.position.y = 3.5; pole.castShadow = true; g.add(pole);
      const fin = new THREE.Mesh(finialGeo, gold); fin.position.y = 7.1; fin.scale.setScalar(0.8); g.add(fin);
    }
    const cloth = makeCloth(2.2, 1.3, 8, t === 0 ? 0x3b82f6 : 0xef4444, true);
    cloth.mesh.position.set(1.2, 6.2, 0); g.add(cloth.mesh);
    worldGroup.add(g);
    baseFlags.push({ cloth, phase: t * 1.7 });
  });
}

export function destroyWorld() {
  if (worldGroup) { scene.remove(worldGroup); worldGroup = null; }
  for (const o of own) { try { o.dispose(); } catch { /* ya liberado */ } }
  own.length = 0;
  flagObjs.length = 0; baseFlags.length = 0;
  ambient = null; softTex = null; propsGroup = null; propsOwn = null; lastMap = null;
}

const FLAG_COL = [new THREE.Color(0x3b82f6), new THREE.Color(0xef4444), new THREE.Color(0xdddddd)];
export function updateFlags(flags, t) {
  flags.forEach((fs, i) => {
    const o = flagObjs[i];
    if (!o) return;
    const owner = fs[0];
    const c = owner >= 0 ? FLAG_COL[owner] : FLAG_COL[2];
    o.clothMat.color.copy(c); o.penMat.color.copy(c);
    o.ringMat.color.copy(c); o.discMat.color.copy(c); o.beamMat.color.copy(c); o.tickMat.color.copy(c);
    // altura del paño según progreso
    o.cloth.position.y = 1.8 + 6.4 * Math.abs(fs[1]);
    // se pulsa mientras se está capturando (progreso a medias)
    const cap = Math.abs(fs[1]) < 0.99 ? 1 : 0;
    o.ringMat.opacity = 0.6 + cap * 0.25 * Math.sin(t * 6 + i);
    o.beamMat.opacity = 0.13 + cap * 0.07 * Math.sin(t * 6 + i);
    o.ring2.rotation.z = t * 0.3;
    waveCloth(o.clothO, t, i);
    waveCloth(o.penO, t, i + 1.3);
  });
  for (const bf of baseFlags) waveCloth(bf.cloth, t, bf.phase);
}

export function followSun(x, z) {
  sun.position.set(x + sunOff.x, sunOff.y, z + sunOff.z);
  sun.target.position.set(x, 0, z);
}

// ------------------------------------------------------------------ arma en primera persona
// (partículas, trazadores, impactos y explosiones viven ahora en effects.js)
let vm = null, vmKey = '', vmLight = null;
const VM_SCALE = 0.62;
export const VMS = { kick: 0, kickX: 0, swap: 0, reload: 0, reloadT: 0, sprint: 0, bob: 0, ads: 0, swayX: 0, swayY: 0, land: 0, side: 0, fire: 0, crouch: 0 };
export function setViewWeapon(wid, sight, barrel, grip) {
  const key = [wid, sight, barrel, grip].join('|');
  if (key === vmKey) return;
  vmKey = key;
  if (vm) { vmScene.remove(vm); disposeViewmodel(vm); }
  vm = wid ? makeGun(wid, sight, barrel, grip) : null;
  if (vm) { vm.scale.setScalar(VM_SCALE); vmScene.add(vm); }
  if (!vmLight) { vmLight = new THREE.PointLight(0xffb060, 0, 3, 2); vmScene.add(vmLight); }
}
// Solo el fogonazo es propio de cada arma (geometría/material nuevos en makeGun); el resto se comparte/cachea en models.js.
function disposeViewmodel(g) {
  const f = g.userData && g.userData.flash;
  if (!f) return;
  f.geometry.dispose(); f.material.dispose();
}
export function viewmodelVisible(v) { if (vm) vm.visible = v; }
export function vmFlash() {
  if (!vm) return;
  vm.userData.flash.visible = true; vm.userData.flash.rotation.z = Math.random() * 3;
  const s = 0.8 + Math.random() * 0.7; vm.userData.flash.scale.set(s, s, s);
  vm.userData.flashT = 0.045;
  if (vmLight) vmLight.intensity = 1.6;
}
const _hip = new THREE.Vector3(0.2, -0.2, -0.62), _ads = new THREE.Vector3(), _vp = new THREE.Vector3();
const sstep = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
export function updateViewmodel(dt) {
  if (!vm) return;
  const S = VMS;
  _ads.set(0, -vm.userData.sightY * VM_SCALE, -0.2);
  _vp.copy(_hip).lerp(_ads, S.ads);
  const bobAmt = (1 - S.ads * 0.85);
  const sp = S.sprint;
  // balanceo al caminar (más amplio al correr)
  _vp.x += Math.sin(S.bob) * (0.012 + sp * 0.02) * bobAmt;
  _vp.y += Math.abs(Math.cos(S.bob)) * (0.012 + sp * 0.014) * bobAmt;
  _vp.x += S.swayX * (1 - S.ads * 0.8); _vp.y += S.swayY * (1 - S.ads * 0.8);
  // retroceso: el arma retrocede hacia la cámara y sube
  _vp.z += S.kick * (0.075 - S.ads * 0.03);
  _vp.y += S.kick * 0.012 + S.land * -0.05;
  _vp.x += S.kickX * 0.01;
  // cambio de arma: baja y vuelve a subir
  _vp.y -= S.swap * 0.55; _vp.x += S.swap * 0.12;
  // sprint: arma baja y de lado
  _vp.y -= sp * 0.07; _vp.x -= sp * 0.06;
  // recarga por fases: inclinar → sacar cargador (baja) → meter (golpe) → cerrojo
  let rotX = S.kick * 0.13 - sp * 0.3, rotY = sp * 0.6, rotZ = sp * 0.3, rl = S.reload;
  if (rl > 0.01) {
    const r = S.reloadT;
    const out = sstep(0, 0.18, r) * (1 - sstep(0.2, 0.34, r));
    const down = sstep(0.18, 0.34, r) * (1 - sstep(0.55, 0.7, r));
    const bump = Math.exp(-Math.pow((r - 0.62) * 22, 2));
    const bolt = Math.exp(-Math.pow((r - 0.86) * 18, 2));
    _vp.y -= rl * (0.07 + down * 0.1 + bump * -0.015);
    _vp.x -= rl * down * 0.05;
    _vp.z += rl * (bolt * 0.04 + bump * 0.02);
    rotX += rl * (-0.25 - down * 0.35 + bump * 0.1 - out * 0.05);
    rotZ += rl * (0.45 + down * 0.35 - bump * 0.12);
    rotY += rl * down * 0.25;
  }
  vm.position.copy(_vp);
  const showRear = S.ads < 0.55;
  for (const o of vm.userData.rearList) o.visible = showRear;
  vm.rotation.set(rotX + S.swayY * 1.5, rotY - S.swayX * 1.5, rotZ + S.kickX * 0.04 + S.swayX * 1.2);
  if (vm.userData.flashT !== undefined) {
    vm.userData.flashT -= dt;
    if (vm.userData.flashT <= 0) vm.userData.flash.visible = false;
  }
  if (vmLight) {
    vmLight.position.set(vm.position.x, vm.position.y + 0.05, vm.position.z + vm.userData.muzzleZ * VM_SCALE - 0.05);
    vmLight.intensity = Math.max(0, vmLight.intensity - dt * 40);
  }
}
// Posición aproximada de la boca del arma en el mundo (para el trazador)
export function vmMuzzleWorld(out) {
  if (!vm) return out.copy(camera.position);
  tmpV.set(vm.position.x, vm.position.y + 0.02 * VM_SCALE, vm.position.z + vm.userData.muzzleZ * VM_SCALE);
  tmpV.applyQuaternion(camera.quaternion);
  return out.copy(camera.position).add(tmpV);
}
// Posición de expulsión de casquillos (lado derecho del arma)
export function vmEjectWorld(out) {
  if (!vm) return out.copy(camera.position);
  tmpV.set(vm.position.x + 0.03, vm.position.y + 0.02, vm.position.z + vm.userData.muzzleZ * VM_SCALE * 0.35);
  tmpV.applyQuaternion(camera.quaternion);
  return out.copy(camera.position).add(tmpV);
}

export function renderFrame(showVm) {
  renderer.clear();
  renderer.render(scene, camera);
  if (showVm && vm && vm.visible) {
    renderer.clearDepth();
    renderer.render(vmScene, vmCamera);
  }
}
