// Escena 3D: terreno, edificios, banderas, efectos y arma en primera persona
import * as THREE from 'three';
import { terrainHeight } from '/shared/world.js';
import { makeGun, M, textSprite } from './models.js';
import { isTouch } from './input.js';

export let renderer, scene, camera, vmScene, vmCamera;
let sun, quality = 'med';
const flagObjs = [];
const tmpV = new THREE.Vector3();

export function initRender(canvas, q) {
  quality = q;
  renderer = new THREE.WebGLRenderer({ canvas, antialias: q === 'high', powerPreference: 'high-performance' });
  renderer.autoClear = false;
  scene = new THREE.Scene();
  const sky = new THREE.Color(0xaec3d6);
  scene.background = sky;
  scene.fog = new THREE.Fog(sky, 40, q === 'low' ? 210 : 300);
  camera = new THREE.PerspectiveCamera(75, 1, 0.08, 700);
  camera.rotation.order = 'YXZ';
  scene.add(new THREE.HemisphereLight(0xdfeeff, 0x6a5a40, 1.35));
  sun = new THREE.DirectionalLight(0xfff0d8, 2.2);
  sun.position.set(80, 140, 50);
  scene.add(sun); scene.add(sun.target);
  vmScene = new THREE.Scene();
  vmCamera = new THREE.PerspectiveCamera(55, 1, 0.01, 10);
  vmScene.add(new THREE.HemisphereLight(0xdfeeff, 0x6a5a40, 1.6));
  const vl = new THREE.DirectionalLight(0xfff0d8, 1.6); vl.position.set(1, 2, 1); vmScene.add(vl);
  setQuality(q);
  resize();
  window.addEventListener('resize', resize);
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
  scene.fog.far = q === 'low' ? 210 : 300;
  resize();
}

export function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  vmCamera.aspect = w / h; vmCamera.updateProjectionMatrix();
}

// ------------------------------------------------------------------ mundo
export function buildWorld(map) {
  // Terreno
  const size = 470, seg = quality === 'low' ? 110 : 170;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const col = new THREE.Color();
  const grassA = new THREE.Color(0x6f8a48), grassB = new THREE.Color(0x87974f), dirt = new THREE.Color(0x9c8a64), rock = new THREE.Color(0x857d70), snow = new THREE.Color(0xe8ecef);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const y = terrainHeight(x, z);
    pos.setY(i, y);
    const n = (Math.sin(x * 0.21) * Math.cos(z * 0.17) + Math.sin(x * 0.05 + z * 0.07)) * 0.25 + 0.5;
    col.copy(grassA).lerp(grassB, n);
    let nearF = 1e9;
    for (const f of map.flags) nearF = Math.min(nearF, Math.hypot(x - f.x, z - f.z) - f.r - 6);
    for (const b of map.bases) nearF = Math.min(nearF, Math.hypot(x - b.x, z - b.z) - 26);
    if (nearF < 8) col.lerp(dirt, Math.min(1, (8 - nearF) / 8) * 0.85);
    if (y > 14) col.lerp(rock, Math.min(1, (y - 14) / 10));
    if (y > 42) col.lerp(snow, Math.min(1, (y - 42) / 10));
    colors[i * 3] = col.r; colors[i * 3 + 1] = col.g; colors[i * 3 + 2] = col.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const terrain = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  terrain.receiveShadow = true;
  scene.add(terrain);

  // Cajas: edificios, muros, sacos, cajas
  const solid = map.boxes.filter((b) => b.k !== 'rock' && b.k !== 'tree');
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const inst = new THREE.InstancedMesh(boxGeo, new THREE.MeshLambertMaterial({ flatShading: true }), solid.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  solid.forEach((b, i) => {
    p.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
    s.set(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0);
    m4.compose(p, q, s); inst.setMatrixAt(i, m4);
    inst.setColorAt(i, col.setHex(b.c));
  });
  inst.castShadow = true; inst.receiveShadow = true;
  scene.add(inst);

  // Techos, ventanas y puertas (decoración)
  const blds = map.boxes.filter((b) => b.k === 'bld' || b.k === 'hangar');
  const roofs = new THREE.InstancedMesh(boxGeo, new THREE.MeshLambertMaterial({ flatShading: true }), blds.length);
  const deco = [];
  blds.forEach((b, i) => {
    const w = b.x1 - b.x0, d = b.z1 - b.z0;
    p.set((b.x0 + b.x1) / 2, b.y1 + 0.15, (b.z0 + b.z1) / 2);
    s.set(w + 0.5, 0.3, d + 0.5);
    m4.compose(p, q, s); roofs.setMatrixAt(i, m4);
    roofs.setColorAt(i, col.setHex(b.k === 'hangar' ? 0x5d625c : 0x6b4f3f));
    const ground = terrainHeight(p.x, p.z);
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
          if (b.k === 'hangar' && !door) continue;
          deco.push({ axis: f.axis, c: f.c, along, y: door ? ground + 1.05 : y, w: door ? (b.k === 'hangar' ? 6 : 1.1) : 0.9, h: door ? (b.k === 'hangar' ? 4.5 : 2.1) : 1.1, door });
        }
      }
    });
  });
  scene.add(roofs);
  const win = new THREE.InstancedMesh(boxGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), deco.length);
  deco.forEach((dd, i) => {
    if (dd.axis === 'x') { p.set(dd.c, dd.y, dd.along); s.set(0.08, dd.h, dd.w); }
    else { p.set(dd.along, dd.y, dd.c); s.set(dd.w, dd.h, 0.08); }
    m4.compose(p, q, s); win.setMatrixAt(i, m4);
    win.setColorAt(i, col.setHex(dd.door ? 0x3b2e24 : 0x2c3640));
  });
  scene.add(win);

  // Rocas
  const rocks = map.boxes.filter((b) => b.k === 'rock');
  const rockM = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.62, 0), new THREE.MeshLambertMaterial({ flatShading: true }), rocks.length);
  rocks.forEach((b, i) => {
    p.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
    s.set((b.x1 - b.x0) * 1.05, (b.y1 - b.y0) * 1.05, (b.z1 - b.z0) * 1.05);
    q.setFromEuler(new THREE.Euler(0, (b.x0 * 13.37) % 6.28, 0));
    m4.compose(p, q, s); rockM.setMatrixAt(i, m4);
    rockM.setColorAt(i, col.setHex(b.c));
  });
  q.identity();
  rockM.castShadow = true; rockM.receiveShadow = true;
  scene.add(rockM);

  // Árboles
  const trees = map.boxes.filter((b) => b.k === 'tree');
  const trunk = new THREE.InstancedMesh(boxGeo, M(0x5a4330), trees.length);
  const leafGeo = new THREE.ConeGeometry(1, 1, 7);
  const leaves = new THREE.InstancedMesh(leafGeo, new THREE.MeshLambertMaterial({ flatShading: true }), trees.length * 2);
  trees.forEach((b, i) => {
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, h = b.y1 - b.y0;
    p.set(cx, b.y0 + h * 0.35, cz); s.set(0.45, h * 0.7, 0.45);
    m4.compose(p, q, s); trunk.setMatrixAt(i, m4);
    const shade = 0.75 + ((cx * 7.1 + cz * 3.3) % 1 + 1) % 1 * 0.35;
    const leafCol = new THREE.Color(0x3f6b34).multiplyScalar(shade);
    p.set(cx, b.y0 + h * 0.55, cz); s.set(h * 0.32, h * 0.55, h * 0.32);
    m4.compose(p, q, s); leaves.setMatrixAt(i * 2, m4); leaves.setColorAt(i * 2, leafCol);
    p.set(cx, b.y0 + h * 0.85, cz); s.set(h * 0.22, h * 0.4, h * 0.22);
    m4.compose(p, q, s); leaves.setMatrixAt(i * 2 + 1, m4); leaves.setColorAt(i * 2 + 1, leafCol);
  });
  trunk.castShadow = true; leaves.castShadow = true;
  scene.add(trunk); scene.add(leaves);

  // Banderas
  for (const f of map.flags) {
    const g = new THREE.Group();
    const gy = terrainHeight(f.x, f.z);
    g.position.set(f.x, gy, f.z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 9, 6), M(0xcccccc));
    pole.position.y = 4.5; g.add(pole);
    const clothMat = new THREE.MeshLambertMaterial({ color: 0xdddddd, side: THREE.DoubleSide });
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.5, 6, 1), clothMat);
    cloth.position.set(1.25, 8.1, 0); g.add(cloth);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(f.r - 0.35, f.r, 56), ringMat);
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.12; g.add(ring);
    const letter = textSprite(f.id, '#ffffff', 72);
    letter.position.y = 10.5; letter.scale.multiplyScalar(2); g.add(letter);
    scene.add(g);
    flagObjs.push({ g, cloth, clothMat, ringMat, letter, base: cloth.geometry.attributes.position.array.slice() });
  }
  // Banderas de base
  map.bases.forEach((b, t) => {
    const g = new THREE.Group();
    g.position.set(b.x, terrainHeight(b.x, b.z), b.z + (t === 0 ? -6 : 6));
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 7, 6), M(0xcccccc)); pole.position.y = 3.5; g.add(pole);
    const cloth = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.3), new THREE.MeshLambertMaterial({ color: t === 0 ? 0x3b82f6 : 0xef4444, side: THREE.DoubleSide }));
    cloth.position.set(1.15, 6.3, 0); g.add(cloth);
    scene.add(g);
  });
}

const FLAG_COL = [new THREE.Color(0x3b82f6), new THREE.Color(0xef4444), new THREE.Color(0xdddddd)];
export function updateFlags(flags, t) {
  flags.forEach((fs, i) => {
    const o = flagObjs[i];
    if (!o) return;
    const owner = fs[0];
    const c = owner >= 0 ? FLAG_COL[owner] : FLAG_COL[2];
    o.clothMat.color.copy(c);
    o.ringMat.color.copy(c);
    // altura del paño según progreso
    o.cloth.position.y = 1.6 + 6.5 * Math.abs(fs[1]);
    const arr = o.cloth.geometry.attributes.position.array;
    for (let k = 0; k < arr.length; k += 3) {
      const x = o.base[k];
      arr[k + 2] = Math.sin(t * 4 + x * 2.5) * 0.15 * (x + 1.2);
    }
    o.cloth.geometry.attributes.position.needsUpdate = true;
  });
}

export function followSun(x, z) {
  sun.position.set(x + 80, 140, z + 50);
  sun.target.position.set(x, 0, z);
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
