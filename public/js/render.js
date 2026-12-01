// Escena 3D: terreno, edificios, banderas, efectos y arma en primera persona
import * as THREE from 'three';
import { terrainHeight } from '/shared/world.js';
import { makeGun, M, textSprite } from './models.js';
import { isTouch } from './input.js';

export let renderer, scene, camera, vmScene, vmCamera;
let sun, hemi, vmHemi, quality = 'med', curTheme = null;
const sunOff = new THREE.Vector3(80, 140, 50);
let worldGroup = null;           // todo lo que construye buildWorld (se libera en destroyWorld)
const own = [];                  // geometrías/materiales/texturas propios del mundo (no los cacheados de models.js)
const flagObjs = [];
const tmpV = new THREE.Vector3();
const track = (o) => { own.push(o); return o; };

export function initRender(canvas, q) {
  quality = q;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: q === 'high', powerPreference: 'high-performance' });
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
  setQuality(q);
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
function applyFog() {
  if (!scene || !scene.fog) return;
  const t = curTheme;
  scene.fog.near = t ? t.fogNear : 40;
  scene.fog.far = t ? t.fogFar * (quality === 'low' ? 0.75 : 1) : (quality === 'low' ? 210 : 300);
}

export function setQuality(q) {
  quality = q;
  const dpr = window.devicePixelRatio || 1;
  renderer.setPixelRatio(q === 'low' ? Math.min(dpr, isTouch ? 1 : 0.85) : q === 'med' ? Math.min(dpr, 1.25) : Math.min(dpr, 2));
  const shadows = q !== 'low';
  renderer.shadowMap.enabled = shadows;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  sun.castShadow = shadows;
  const size = q === 'high' ? 2048 : 1024;
  sun.shadow.mapSize.set(size, size);
  const c = sun.shadow.camera;
  c.left = -60; c.right = 60; c.top = 60; c.bottom = -60; c.near = 10; c.far = 320;
  sun.shadow.bias = -0.0008;
  if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  applyFog();
  resize();
}

export function resize() {
  const w = window.innerWidth, h = window.innerHeight;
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
function makeInst(geo, mat, list, shadow) {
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
  worldGroup.add(mesh); track(mesh);
  return mesh;
}
const shade = (hex, m) => new THREE.Color(hex).multiplyScalar(m);

export function buildWorld(map) {
  if (worldGroup) destroyWorld();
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
    sp.position.set((hash2(i, 7) - 0.5) * 900, 85 + hash2(i, 11) * 70, (hash2(i, 13) - 0.5) * 900);
    sp.renderOrder = -80; sp.frustumCulled = false;
    worldGroup.add(sp);
    clouds.push({ sp, v: 1.2 + hash2(i, 17) * 2.2 });
  }
  ambient = { sky, sun, clouds, parts: null };
}

// ---- partículas ambientales (solo calidad media/alta)
function buildAmbient(theme, map) {
  const kind = map.mapId === 'nieve' ? 'snow' : map.mapId === 'dunas' ? 'dust' : null;
  if (!kind || quality === 'low') return;
  const n = quality === 'high' ? 650 : 380;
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
  ambient.parts = { points: pts, pos, vel, n, W, below, above, kind, init: false };
}

export function updateAmbient(dt, t) {
  if (!ambient) return;
  const cam = camera.position;
  ambient.sky.position.copy(cam);
  _p.copy(sunOff).normalize().multiplyScalar(470).add(cam);
  ambient.sun.position.copy(_p);
  for (const c of ambient.clouds) {
    c.sp.position.x += c.v * dt;
    if (c.sp.position.x > 450) c.sp.position.x = -450;
  }
  const a = ambient.parts;
  if (!a) return;
  a.points.visible = quality !== 'low';
  if (!a.points.visible) return;
  const { pos, vel, n, W } = a;
  if (!a.init) { a.init = true; for (let i = 0; i < n; i++) { pos[i * 3] += cam.x; pos[i * 3 + 1] += cam.y; pos[i * 3 + 2] += cam.z; } }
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
function buildTerrain(map) {
  const theme = map.theme, style = map.style, limit = map.limit;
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
  const curb = new THREE.Color(theme.grassB).multiplyScalar(1.12);
  const urban = style === 'urban', port = style === 'port';
  const S = theme.block || 36, H = theme.blockHalf || 12;
  const rockLine = theme.rockLine ?? 14, snowLine = theme.snowLine ?? 42;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const y = terrainHeight(x, z);
    pos.setY(i, y);
    const n = (Math.sin(x * 0.21) * Math.cos(z * 0.17) + Math.sin(x * 0.05 + z * 0.07)) * 0.25 + 0.5;
    col.copy(grassA).lerp(grassB, clamp01(n));
    if (urban) {
      const dx = Math.abs(x - Math.round(x / S) * S) - H, dz = Math.abs(z - Math.round(z / S) * S) - H;
      const st = Math.max(dx, dz);                      // > 0: calle (fuera de los lotes)
      const k = smooth01(-1.3, 1.3, st);
      const kb = smooth01(-3.2, -1.2, st) * (1 - k);    // bordillo
      col.lerp(curb, kb * 0.6).lerp(asphalt, k);
      if (k > 0.5) col.multiplyScalar(0.94 + 0.12 * ((Math.sin(x * 0.9) * Math.sin(z * 1.1) + 1) / 2));
    } else {
      let nearF = 1e9;
      for (const f of map.flags) nearF = Math.min(nearF, Math.hypot(x - f.x, z - f.z) - f.r - 6);
      for (const b of map.bases) nearF = Math.min(nearF, Math.hypot(x - b.x, z - b.z) - 26);
      if (nearF < 8) col.lerp(dirt, Math.min(1, (8 - nearF) / 8) * (port ? 0.5 : 0.85));
      if (port) col.multiplyScalar(0.92 + 0.14 * ((Math.sin(x * 0.4 + z * 0.13) * Math.cos(z * 0.35) + 1) / 2));   // losas de concreto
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
function buildProps(map) {
  const theme = map.theme, style = map.style;
  const boxGeo = track(new THREE.BoxGeometry(1, 1, 1));
  const cylGeo = track(new THREE.CylinderGeometry(1, 1, 1, 10));
  const matFlat = track(new THREE.MeshLambertMaterial({ flatShading: true }));
  const solid = [], deco = [], wheels = [], rocks = [], trees = [];
  const item = (b, c) => ({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2, z: (b.z0 + b.z1) / 2, sx: b.x1 - b.x0, sy: b.y1 - b.y0, sz: b.z1 - b.z0, c });
  const part = (list, cx, cy, cz, sx, sy, sz, c) => list.push({ x: cx, y: cy, z: cz, sx, sy, sz, c });
  const roofCol = style === 'urban' ? 0x4d4f52 : map.mapId === 'nieve' ? 0xeef2f5 : map.mapId === 'dunas' ? 0x9d8460 : 0x6b4f3f;
  const blds = [];

  for (const b of map.boxes) {
    const w = b.x1 - b.x0, d = b.z1 - b.z0, h = b.y1 - b.y0, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    switch (b.k) {
      case 'rock': rocks.push(b); break;
      case 'tree': trees.push(b); break;
      case 'car': {
        const horiz = w > d, L = horiz ? w : d, Wd = horiz ? d : w;
        const base = b.y0;
        const bodyTop = base + 1.05;
        const body = { ...item({ x0: b.x0, x1: b.x1, z0: b.z0, z1: b.z1, y0: base + 0.38, y1: bodyTop }, b.c) };
        solid.push(body);
        // cabina oscura + techo
        const cl = L * 0.5, cw = Wd * 0.88, ch = Math.max(0.3, b.y1 - bodyTop);
        const off = L * 0.04;
        part(solid, horiz ? cx - off : cx, bodyTop + ch / 2, horiz ? cz : cz - off, horiz ? cl : cw, ch, horiz ? cw : cl, 0x1d232b);
        part(solid, horiz ? cx - off : cx, b.y1 + 0.03, horiz ? cz : cz - off, horiz ? cl + 0.1 : cw + 0.1, 0.07, horiz ? cw + 0.1 : cl + 0.1, shade(b.c, 0.85));
        // ruedas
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
        if (w > 5 || d > 5) {                    // viga
          part(deco, cx, b.y0 + 0.2, cz, w + 0.06, 0.4, d + 0.06, dark);
          part(deco, cx, b.y0 - 1.2, cz, 3.2, 2.4, 2.6, dark);
          part(deco, cx, b.y0 - 1.5, cz, 3.25, 0.7, 2.65, 0x9fb7c8);
        } else {                                  // pata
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

  // techos, ventanas, puertas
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

  makeInst(boxGeo, matFlat, solid, true);
  makeInst(boxGeo, matFlat, deco, false);
  makeInst(cylGeo, matFlat, wheels, false);

  // rocas
  if (rocks.length) {
    const rockGeo = track(new THREE.DodecahedronGeometry(0.62, 0));
    makeInst(rockGeo, matFlat, rocks.map((b) => ({ ...item(b, b.c), sx: (b.x1 - b.x0) * 1.05, sy: (b.y1 - b.y0) * 1.05, sz: (b.z1 - b.z0) * 1.05, ry: (b.x0 * 13.37) % 6.28 })), true);
  }

  // árboles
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
    makeInst(boxGeo, matFlat, trunkList, true);
    const leafGeo = track(scrub ? new THREE.IcosahedronGeometry(1, 1) : new THREE.ConeGeometry(1, 1, 7));
    makeInst(leafGeo, matFlat, leafList, true);
  }
}

// ---- banderas
function waveBase(geo) { return geo.attributes.position.array.slice(); }
function makeCloth(w, h, segX, color, grad) {
  const geo = track(new THREE.PlaneGeometry(w, h, segX, 2));
  const pos = geo.attributes.position, cols = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const k = grad ? 0.7 + 0.3 * ((pos.getY(i) + h / 2) / h) : 1;
    cols[i * 3] = cols[i * 3 + 1] = cols[i * 3 + 2] = k;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const mat = track(new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide, vertexColors: true }));
  return { mesh: new THREE.Mesh(geo, mat), mat, base: waveBase(geo), w };
}
function waveCloth(cloth, t, phase = 0) {
  const arr = cloth.mesh.geometry.attributes.position.array, b = cloth.base, hw = cloth.w / 2;
  for (let k = 0; k < arr.length; k += 3) arr[k + 2] = Math.sin(t * 4 + b[k] * 2.5 + phase) * 0.15 * (b[k] + hw + 0.1);
  cloth.mesh.geometry.attributes.position.needsUpdate = true;
}

function buildFlags(map) {
  flagObjs.length = 0; baseFlags.length = 0;
  const metal = M(0xd0d4d8), gold = M(0xe8b830);
  const poleGeo = track(new THREE.CylinderGeometry(0.07, 0.11, 10, 6));
  const finialGeo = track(new THREE.SphereGeometry(0.22, 8, 6));
  const stoneGeo = track(new THREE.CylinderGeometry(0.9, 1.1, 0.5, 8));
  for (const f of map.flags) {
    const g = new THREE.Group();
    const gy = terrainHeight(f.x, f.z);
    g.position.set(f.x, gy, f.z);
    const stone = new THREE.Mesh(stoneGeo, M(0x77746c)); stone.position.y = 0.2; stone.castShadow = true; g.add(stone);
    const pole = new THREE.Mesh(poleGeo, metal); pole.position.y = 5; pole.castShadow = true; g.add(pole);
    const fin = new THREE.Mesh(finialGeo, gold); fin.position.y = 10.1; g.add(fin);
    const cloth = makeCloth(2.6, 1.6, 8, 0xdddddd, true);
    cloth.mesh.position.set(1.4, 8, 0); cloth.mesh.castShadow = true; g.add(cloth.mesh);
    const ringMat = track(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    const ring = new THREE.Mesh(track(new THREE.RingGeometry(f.r - 0.4, f.r, 64)), ringMat);
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.14; g.add(ring);
    const discMat = track(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    const disc = new THREE.Mesh(track(new THREE.CircleGeometry(f.r - 0.4, 48)), discMat);
    disc.rotation.x = -Math.PI / 2; disc.position.y = 0.12; g.add(disc);
    const beamMat = track(new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    const beam = new THREE.Mesh(track(new THREE.CylinderGeometry(0.45, 0.45, 40, 8, 1, true)), beamMat);
    beam.position.y = 20; g.add(beam);
    const letter = textSprite(f.id, '#ffffff', 72);
    letter.position.y = 12.4; letter.scale.multiplyScalar(2); g.add(letter);
    track(letter.material); track(letter.material.map);
    worldGroup.add(g);
    flagObjs.push({ g, cloth: cloth.mesh, clothMat: cloth.mat, clothO: cloth, ringMat, discMat, beamMat, letter, base: cloth.base });
  }
  // banderas de base
  const bPoleGeo = track(new THREE.CylinderGeometry(0.08, 0.1, 7, 6));
  map.bases.forEach((b, t) => {
    const g = new THREE.Group();
    g.position.set(b.x, terrainHeight(b.x, b.z), b.z + (t === 0 ? -6 : 6));
    const pole = new THREE.Mesh(bPoleGeo, metal); pole.position.y = 3.5; pole.castShadow = true; g.add(pole);
    const fin = new THREE.Mesh(finialGeo, gold); fin.position.y = 7.1; fin.scale.setScalar(0.8); g.add(fin);
    const cloth = makeCloth(2.2, 1.3, 6, t === 0 ? 0x3b82f6 : 0xef4444, true);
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
  ambient = null; softTex = null;
}

const FLAG_COL = [new THREE.Color(0x3b82f6), new THREE.Color(0xef4444), new THREE.Color(0xdddddd)];
export function updateFlags(flags, t) {
  flags.forEach((fs, i) => {
    const o = flagObjs[i];
    if (!o) return;
    const owner = fs[0];
    const c = owner >= 0 ? FLAG_COL[owner] : FLAG_COL[2];
    o.clothMat.color.copy(c);
    o.ringMat.color.copy(c); o.discMat.color.copy(c); o.beamMat.color.copy(c);
    // altura del paño según progreso
    o.cloth.position.y = 1.8 + 6.4 * Math.abs(fs[1]);
    waveCloth(o.clothO, t, i);
  });
  for (const bf of baseFlags) waveCloth(bf.cloth, t, bf.phase);
}

export function followSun(x, z) {
  sun.position.set(x + sunOff.x, sunOff.y, z + sunOff.z);
  sun.target.position.set(x, 0, z);
}

// Limpia todos los efectos y proyectiles (cambio de mapa)
export function clearEffects() {
  for (const e of effects) {
    scene.remove(e.m);
    if (e.m.material !== tracerMat && e.type !== 'debris') e.m.material.dispose();
    if (e.type === 'ring') e.m.geometry.dispose();
  }
  effects.length = 0;
  pruneProjectiles(new Set());
}

// ------------------------------------------------------------------ efectos
const effects = [];
const tracerGeo = new THREE.BoxGeometry(0.035, 0.035, 1);
tracerGeo.translate(0, 0, -0.5);
const tracerMat = new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.85 });
const sphereGeo = new THREE.IcosahedronGeometry(1, 1);
const puffGeo = new THREE.BoxGeometry(1, 1, 1);

export function tracer(o, e, color) {
  const dx = e[0] - o[0], dy = e[1] - o[1], dz = e[2] - o[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1) return;
  const m = new THREE.Mesh(tracerGeo, color ? new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85 }) : tracerMat);
  m.position.set(o[0], o[1], o[2]);
  m.lookAt(e[0], e[1], e[2]);
  const seg = Math.min(len, 9);
  m.scale.set(1, 1, seg);
  scene.add(m);
  effects.push({ type: 'tracer', m, o, d: [dx / len, dy / len, dz / len], len, seg, t: 0, speed: 420 });
}
export function impact(p, color = 0x8f8270) {
  for (let i = 0; i < 4; i++) {
    const m = new THREE.Mesh(puffGeo, new THREE.MeshLambertMaterial({ color, transparent: true, opacity: 0.9 }));
    m.position.set(p[0], p[1], p[2]);
    m.scale.setScalar(0.08 + Math.random() * 0.1);
    scene.add(m);
    effects.push({ type: 'puff', m, v: [(Math.random() - 0.5) * 3, Math.random() * 3, (Math.random() - 0.5) * 3], t: 0, life: 0.45 });
  }
}
export function explosion(p, big = 1) {
  const fire = new THREE.Mesh(sphereGeo, new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 1 }));
  fire.position.set(p[0], p[1], p[2]);
  scene.add(fire);
  effects.push({ type: 'boom', m: fire, t: 0, life: 0.45, size: 3.5 * big });
  for (let i = 0; i < 8 * big; i++) {
    const sm = new THREE.Mesh(sphereGeo, new THREE.MeshLambertMaterial({ color: 0x555049, transparent: true, opacity: 0.8 }));
    sm.position.set(p[0] + (Math.random() - 0.5) * 2, p[1] + Math.random(), p[2] + (Math.random() - 0.5) * 2);
    sm.scale.setScalar(0.6 + Math.random() * 0.8);
    scene.add(sm);
    effects.push({ type: 'smoke', m: sm, v: [(Math.random() - 0.5) * 3, 1.5 + Math.random() * 2.5, (Math.random() - 0.5) * 3], t: 0, life: 1.8 + Math.random() });
  }
  for (let i = 0; i < 10; i++) {
    const m = new THREE.Mesh(puffGeo, M(0x3a332a));
    m.position.set(p[0], p[1] + 0.3, p[2]);
    m.scale.setScalar(0.15 + Math.random() * 0.15);
    scene.add(m);
    effects.push({ type: 'debris', m, v: [(Math.random() - 0.5) * 14, 4 + Math.random() * 9, (Math.random() - 0.5) * 14], t: 0, life: 1.4 });
  }
}
export function ringPulse(p, color) {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 32), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.set(p[0], p[1] + 0.2, p[2]);
  scene.add(m);
  effects.push({ type: 'ring', m, t: 0, life: 0.8 });
}

export function updateEffects(dt) {
  for (let i = effects.length - 1; i >= 0; i--) {
    const e = effects[i];
    e.t += dt;
    let dead = false;
    if (e.type === 'tracer') {
      const head = e.t * e.speed;
      if (head - e.seg > e.len) dead = true;
      else {
        const start = Math.max(0, head - e.seg), end = Math.min(e.len, head);
        e.m.position.set(e.o[0] + e.d[0] * start, e.o[1] + e.d[1] * start, e.o[2] + e.d[2] * start);
        e.m.scale.z = Math.max(0.01, end - start);
      }
    } else if (e.type === 'puff' || e.type === 'debris' || e.type === 'smoke') {
      const g = e.type === 'smoke' ? -0.3 : 9;
      e.v[1] -= g * dt;
      e.m.position.x += e.v[0] * dt; e.m.position.y += e.v[1] * dt; e.m.position.z += e.v[2] * dt;
      if (e.type === 'smoke') { e.m.scale.multiplyScalar(1 + dt * 0.8); e.m.material.opacity = 0.7 * (1 - e.t / e.life); e.v[0] *= 0.98; e.v[2] *= 0.98; }
      if (e.type === 'puff') e.m.material.opacity = 0.9 * (1 - e.t / e.life);
      const gy = terrainHeight(e.m.position.x, e.m.position.z);
      if (e.type === 'debris' && e.m.position.y < gy) { e.m.position.y = gy; e.v[0] *= 0.5; e.v[1] = 0; e.v[2] *= 0.5; }
      if (e.t > e.life) dead = true;
    } else if (e.type === 'boom') {
      const k = e.t / e.life;
      e.m.scale.setScalar(0.5 + e.size * k);
      e.m.material.opacity = 1 - k;
      e.m.material.color.setHSL(0.08 - k * 0.05, 1, 0.6 - k * 0.3);
      if (k >= 1) dead = true;
    } else if (e.type === 'ring') {
      const k = e.t / e.life;
      e.m.scale.setScalar(1 + k * 6);
      e.m.material.opacity = 0.8 * (1 - k);
      if (k >= 1) dead = true;
    }
    if (dead) {
      scene.remove(e.m);
      if (e.m.material !== tracerMat && e.type !== 'debris') e.m.material.dispose();
      if (e.type === 'ring') e.m.geometry.dispose();
      effects.splice(i, 1);
    }
  }
}

// Proyectiles visibles
const projMeshes = new Map();
export function syncProjectile(id, kind, x, y, z) {
  let m = projMeshes.get(id);
  if (!m) {
    if (kind === 'gren') m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.1, 0), M(0x3a4a2a));
    else {
      m = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, kind === 'shell' ? 0.6 : 0.8, 6), M(kind === 'shell' ? 0xc0a060 : 0x5a5f3a));
      body.rotation.x = Math.PI / 2; m.add(body);
      const glow = new THREE.Mesh(new THREE.IcosahedronGeometry(0.16, 0), M(0xffb050, true));
      glow.position.z = 0.4; m.add(glow);
    }
    m.userData.kind = kind;
    scene.add(m); projMeshes.set(id, m);
    m.userData.last = new THREE.Vector3(x, y, z);
  }
  const last = m.userData.last;
  if (kind !== 'gren' && (x !== last.x || z !== last.z)) m.lookAt(x + (x - last.x), y + (y - last.y), z + (z - last.z));
  m.position.set(x, y, z);
  if (kind === 'rpg' && Math.random() < 0.6) {
    const sm = new THREE.Mesh(sphereGeo, new THREE.MeshLambertMaterial({ color: 0xcccccc, transparent: true, opacity: 0.5 }));
    sm.position.set(x, y, z); sm.scale.setScalar(0.25);
    scene.add(sm);
    effects.push({ type: 'smoke', m: sm, v: [0, 0.3, 0], t: 0, life: 1.0 });
  }
  last.set(x, y, z);
}
export function pruneProjectiles(alive) {
  for (const [id, m] of projMeshes) if (!alive.has(id)) { scene.remove(m); projMeshes.delete(id); }
}

// ------------------------------------------------------------------ arma en primera persona
let vm = null, vmKey = '';
const VM_SCALE = 0.62;
export const VMS = { kick: 0, swap: 0, reload: 0, sprint: 0, bob: 0, ads: 0, swayX: 0, swayY: 0 };
export function setViewWeapon(wid, sight, barrel, grip) {
  const key = [wid, sight, barrel, grip].join('|');
  if (key === vmKey) return;
  vmKey = key;
  if (vm) vmScene.remove(vm);
  vm = wid ? makeGun(wid, sight, barrel, grip) : null;
  if (vm) { vm.scale.setScalar(VM_SCALE); vmScene.add(vm); }
}
export function viewmodelVisible(v) { if (vm) vm.visible = v; }
export function vmFlash() { if (vm) { vm.userData.flash.visible = true; vm.userData.flash.rotation.z = Math.random() * 3; vm.userData.flashT = 0.05; } }
export function updateViewmodel(dt) {
  if (!vm) return;
  const S = VMS;
  const hip = new THREE.Vector3(0.2, -0.2, -0.62);
  const ads = new THREE.Vector3(0, -vm.userData.sightY * VM_SCALE, -0.2);
  const p = hip.clone().lerp(ads, S.ads);
  const bobAmt = (1 - S.ads * 0.85);
  p.x += Math.sin(S.bob) * 0.012 * bobAmt;
  p.y += Math.abs(Math.cos(S.bob)) * 0.012 * bobAmt;
  p.x += S.swayX * (1 - S.ads * 0.8); p.y += S.swayY * (1 - S.ads * 0.8);
  p.z += S.kick * 0.06;
  p.y -= S.swap * 0.5 + S.reload * 0.08;
  vm.position.copy(p);
  const showRear = S.ads < 0.55;
  for (const o of vm.userData.rearList) o.visible = showRear;
  vm.rotation.set(S.kick * 0.12 - S.reload * 0.5 - S.sprint * 0.3, S.sprint * 0.6, S.reload * 0.4 + S.sprint * 0.3);
  if (vm.userData.flashT !== undefined) {
    vm.userData.flashT -= dt;
    if (vm.userData.flashT <= 0) vm.userData.flash.visible = false;
  }
}
// Posición aproximada de la boca del arma en el mundo (para el trazador)
export function vmMuzzleWorld(out) {
  if (!vm) return out.copy(camera.position);
  tmpV.set(vm.position.x, vm.position.y + 0.02 * VM_SCALE, vm.position.z + vm.userData.muzzleZ * VM_SCALE);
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
