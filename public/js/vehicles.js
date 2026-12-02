// Vehículos (jeep y tanque). Modelos GLB de Blender (tools/blender/vehicles.py) con fallback a primitivas.
// makeVehicle(type, team) devuelve SIEMPRE el mismo contrato que usa main.js:
//   { group, body, type, wheels[], [turret, gun, muzzle], [mg, mgP, mgMuzzle], [seatCam], def }
// Si el GLB aún no cargó se crea con primitivas y se sustituye in situ cuando llega (mismo objeto `parts`).
import * as THREE from 'three';
import { VEHICLES } from '/shared/weapons.js';
import { M, box, cyl } from './models.js';
import { getVehicleModel, onWorldAssets } from './assets_world.js';

const live = new Set();      // WeakRef<parts> de vehículos con primitivas pendientes de sustituir

function applyModel(parts, type, team) {
  const model = getVehicleModel(type, team);
  if (!model) return false;
  const g = parts.group;
  while (g.children.length) g.remove(g.children[0]);
  g.add(model);
  const need = (n) => model.getObjectByName(n);
  const body = need('body');
  if (!body) return false;
  parts.body = body;
  parts.wheels = [];
  for (let i = 0; i < 16; i++) { const w = need('wheel_' + i); if (w) parts.wheels.push(w); }
  if (type === 'jeep') {
    delete parts.turret; delete parts.gun; delete parts.muzzle;
    parts.mg = need('mg'); parts.mgP = need('mgP'); parts.mgMuzzle = need('mgMuzzle');
    const c0 = need('seatCam_0'), c1 = need('seatCam_1');
    parts.seatCam = [c0 ? c0.position.clone() : new THREE.Vector3(0, 2.6, 0), c1 ? c1.position.clone() : new THREE.Vector3(0, 2.6, 0.6)];
    if (!parts.mg || !parts.mgP || !parts.mgMuzzle) return false;
  } else {
    parts.turret = need('turret'); parts.gun = need('gun'); parts.muzzle = need('muzzle');
    parts.mg = need('mg'); parts.mgP = need('mgP'); parts.mgMuzzle = need('mgMuzzle');
    if (!parts.turret || !parts.gun || !parts.muzzle || !parts.mg || !parts.mgP || !parts.mgMuzzle) return false;
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });
  return true;
}

function buildPrimitive(type, team) {
  const g = new THREE.Group();
  const def = VEHICLES[type];
  const body = new THREE.Group(); g.add(body);
  const stripe = M(team === 0 ? 0x3b82f6 : 0xef4444, true);
  const dark = M(0x222222), metal = M(0x3d4146);
  const parts = { group: g, body, type, wheels: [] };
  if (type === 'jeep') {
    const olive = M(team === 0 ? 0x5b6545 : 0x6c6450);
    box(body, 2.0, 0.6, 4.2, olive, 0, 0.85, 0);
    box(body, 1.9, 0.35, 1.3, olive, 0, 1.3, -1.35);
    box(body, 1.9, 0.6, 0.06, M(0x99b4c6), 0, 1.6, -0.6).rotation.x = -0.25;
    box(body, 2.05, 0.06, 0.4, stripe, 0, 1.16, -1.7, false);
    box(body, 0.6, 0.5, 0.6, olive, -0.45, 1.3, 0.5);
    box(body, 0.6, 0.5, 0.6, olive, 0.45, 1.3, 0.5);
    box(body, 0.08, 0.9, 0.08, metal, -0.9, 1.6, 0.9); box(body, 0.08, 0.9, 0.08, metal, 0.9, 1.6, 0.9);
    box(body, 1.88, 0.08, 0.08, metal, 0, 2.05, 0.9);
    for (const [x, z] of [[-1, -1.35], [1, -1.35], [-1, 1.35], [1, 1.35]]) {
      const w = cyl(body, 0.45, 0.35, dark, x, 0.45, z, 'x');
      parts.wheels.push(w);
    }
    const mg = new THREE.Group(); mg.position.set(0, 1.85, 0.6); body.add(mg);
    box(mg, 0.1, 0.5, 0.1, metal, 0, -0.25, 0);
    const mgP = new THREE.Group(); mg.add(mgP);
    box(mgP, 0.14, 0.16, 0.7, dark, 0, 0.05, -0.2);
    box(mgP, 0.05, 0.05, 0.6, metal, 0, 0.06, -0.8);
    box(mgP, 0.5, 0.35, 0.04, metal, 0, 0.2, -0.3);
    const mz = new THREE.Object3D(); mz.position.set(0, 0.06, -1.15); mgP.add(mz);
    parts.mg = mg; parts.mgP = mgP; parts.mgMuzzle = mz;
    parts.seatCam = [new THREE.Vector3(0, 2.6, 0), new THREE.Vector3(0, 2.6, 0.6)];
  } else {
    const green = M(team === 0 ? 0x4f5a3c : 0x6a6248);
    box(body, 3.3, 1.0, 6.2, green, 0, 0.95, 0);
    box(body, 3.0, 0.4, 1.2, green, 0, 1.0, -3.3).rotation.x = 0.5;
    box(body, 0.75, 0.95, 6.6, dark, -1.55, 0.55, 0);
    box(body, 0.75, 0.95, 6.6, dark, 1.55, 0.55, 0);
    box(body, 3.4, 0.06, 0.5, stripe, 0, 1.47, 2.6, false);
    for (let i = -2; i <= 2; i++) {
      parts.wheels.push(cyl(body, 0.36, 0.8, metal, -1.55, 0.42, i * 1.3, 'x'));
      parts.wheels.push(cyl(body, 0.36, 0.8, metal, 1.55, 0.42, i * 1.3, 'x'));
    }
    const turret = new THREE.Group(); turret.position.set(0, 1.45, 0.3); body.add(turret);
    box(turret, 2.3, 0.8, 2.8, green, 0, 0.4, 0);
    box(turret, 1.7, 0.4, 0.6, green, 0, 0.35, -1.6);
    cyl(turret, 0.35, 0.2, metal, 0.5, 0.9, 0.4, 'y');
    const gun = new THREE.Group(); gun.position.set(0, 0.42, -1.6); turret.add(gun);
    box(gun, 0.22, 0.22, 3.6, metal, 0, 0, -1.8);
    box(gun, 0.32, 0.32, 0.5, metal, 0, 0, -3.5);
    const mz = new THREE.Object3D(); mz.position.set(0, 0, -3.9); gun.add(mz);
    const mg = new THREE.Group(); mg.position.set(-0.6, 1.0, 0.5); turret.add(mg);
    box(mg, 0.08, 0.3, 0.08, metal, 0, -0.1, 0);
    const mgP = new THREE.Group(); mg.add(mgP);
    box(mgP, 0.12, 0.14, 0.6, dark, 0, 0.05, -0.2);
    box(mgP, 0.04, 0.04, 0.5, metal, 0, 0.06, -0.7);
    const mmz = new THREE.Object3D(); mmz.position.set(0, 0.06, -1.0); mgP.add(mmz);
    parts.turret = turret; parts.gun = gun; parts.muzzle = mz;
    parts.mg = mg; parts.mgP = mgP; parts.mgMuzzle = mmz;
  }
  // Humo cuando está dañado
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });
  parts.def = def;
  return parts;
}

export function makeVehicle(type, team) {
  const parts = buildPrimitive(type, team);
  // intento de GLB con una copia de seguridad: si el modelo está incompleto, se queda con las primitivas
  const backup = { ...parts, wheels: parts.wheels.slice() };
  const group = parts.group, kids = group.children.slice();
  const ok = applyModel(parts, type, team);
  if (!ok) {
    group.clear(); for (const k of kids) group.add(k);
    Object.assign(parts, backup);
    const ref = new WeakRef(parts);
    live.add(ref);
    onWorldAssets(() => {
      live.delete(ref);
      const p = ref.deref();
      if (!p) return;
      const kids2 = p.group.children.slice(), bk = { ...p, wheels: p.wheels.slice() };
      if (!applyModel(p, type, team)) { p.group.clear(); for (const k of kids2) p.group.add(k); Object.assign(p, bk); }
    });
  }
  return parts;
}

