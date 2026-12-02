// Modelos low-poly hechos con primitivas (sin archivos externos)
import * as THREE from 'three';
import { WEAPONS, SIGHTS } from '/shared/weapons.js';
import { VEHICLES } from '/shared/weapons.js';
import { getModel, onModelLoaded } from './assets.js';

const BOX = new THREE.BoxGeometry(1, 1, 1);
const CYL = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
const matCache = new Map();
export function M(color, basic = false) {
  const key = color + (basic ? 'b' : 'l');
  if (!matCache.has(key)) {
    matCache.set(key, basic ? new THREE.MeshBasicMaterial({ color }) : new THREE.MeshLambertMaterial({ color, flatShading: true }));
  }
  return matCache.get(key);
}
export function box(parent, w, h, d, mat, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(BOX, mat);
  m.scale.set(w, h, d); m.position.set(x, y, z);
  m.castShadow = shadow;
  parent.add(m);
  return m;
}
export function cyl(parent, r, len, mat, x, y, z, axis = 'z') {
  const m = new THREE.Mesh(CYL, mat);
  m.scale.set(r * 2, len, r * 2); m.position.set(x, y, z);
  if (axis === 'z') m.rotation.x = Math.PI / 2;
  if (axis === 'x') m.rotation.z = Math.PI / 2;
  parent.add(m);
  return m;
}

// ------------------------------------------------------------------ soldado
const TEAM_LOOK = [
  { uni: 0x57624a, vest: 0x34506f, helm: 0x3f4a36, band: 0x3b82f6, pants: 0x4d5641 },
  { uni: 0x6e604b, vest: 0x7a3a30, helm: 0x5a4f3d, band: 0xef4444, pants: 0x5f5340 },
];
function makeSoldierPrimitive(team) {
  const L = TEAM_LOOK[team];
  const g = new THREE.Group();
  const skin = M(0xc99a76), boot = M(0x2b2620), gunM = M(0x2a2c2e);
  const legL = new THREE.Group(); legL.position.set(-0.13, 0.92, 0); g.add(legL);
  const legR = new THREE.Group(); legR.position.set(0.13, 0.92, 0); g.add(legR);
  for (const leg of [legL, legR]) {
    box(leg, 0.19, 0.82, 0.22, M(L.pants), 0, -0.41, 0);
    box(leg, 0.2, 0.14, 0.3, boot, 0, -0.86, -0.04);
  }
  const upper = new THREE.Group(); upper.position.y = 0.92; g.add(upper);
  box(upper, 0.5, 0.62, 0.28, M(L.uni), 0, 0.31, 0);
  box(upper, 0.55, 0.42, 0.34, M(L.vest), 0, 0.36, 0);
  box(upper, 0.18, 0.07, 0.18, M(L.band, true), -0.31, 0.5, 0, false);
  box(upper, 0.18, 0.07, 0.18, M(L.band, true), 0.31, 0.5, 0, false);
  const aim = new THREE.Group(); aim.position.y = 0.5; upper.add(aim);
  const head = new THREE.Group(); head.position.y = 0.25; aim.add(head);
  box(head, 0.24, 0.26, 0.26, skin, 0, 0, 0);
  box(head, 0.31, 0.15, 0.33, M(L.helm), 0, 0.14, 0.01);
  box(head, 0.2, 0.05, 0.02, M(0x1a1a1a), 0, 0.02, -0.135, false);
  // brazos + arma
  box(aim, 0.13, 0.13, 0.48, M(L.uni), 0.22, -0.06, -0.2);
  box(aim, 0.13, 0.13, 0.5, M(L.uni), -0.14, -0.06, -0.3).rotation.y = -0.35;
  const gun = new THREE.Group(); gun.position.set(0.08, -0.04, -0.42); aim.add(gun);
  box(gun, 0.07, 0.12, 0.72, gunM, 0, 0, 0);
  box(gun, 0.05, 0.16, 0.08, gunM, 0, -0.12, 0.05);
  const rpg = new THREE.Group(); rpg.position.set(0.12, 0.08, -0.25); rpg.visible = false; aim.add(rpg);
  cyl(rpg, 0.07, 1.1, M(0x4b5320), 0, 0, 0, 'z');
  const flash = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.4), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
  flash.position.set(0, 0, -0.5); flash.visible = false; gun.add(flash);
  return { group: g, legL, legR, upper, aim, gun, rpg, flash, phase: Math.random() * 10, glb: false, parts: [legL, legR, upper] };
}


// --- Soldado desde GLB (tools/blender/soldier.py). Jerarquía: pelvis > legL, legR, upper > aim > head, gunMount, rpg.
// animateSoldier espera legL/legR/upper como hijos directos del grupo (posición absoluta), así que se sacan de `pelvis`.
const SOLDIER_KEY = ['soldier_us', 'soldier_ru'];
function findNode(root, name) { let r = null; root.traverse((o) => { if (!r && o.name === name) r = o; }); return r; }
function soldierFromGLB(team) {
  const src = getModel(SOLDIER_KEY[team]);
  if (!src) return null;
  const root = src.clone(true);
  const pelvis = findNode(root, 'pelvis'), legL = findNode(root, 'legL'), legR = findNode(root, 'legR');
  const upper = findNode(root, 'upper'), aim = findNode(root, 'aim'), gun = findNode(root, 'gunMount'), rpg = findNode(root, 'rpg');
  if (!pelvis || !legL || !legR || !upper || !aim || !gun || !rpg) return null;
  const parts = [legL, legR, upper];
  for (const n of parts) { n.position.add(pelvis.position); }
  rpg.visible = false;
  const flash = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.4), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
  flash.position.set(0, 0.015, -0.82); flash.visible = false; gun.add(flash);
  return { parts, legL, legR, upper, aim, gun, rpg, flash };
}
const liveSoldiers = [];   // WeakRef de soldados creados con primitivas, para mejorarlos cuando llegue el GLB
export function makeSoldier(team) {
  const glb = soldierFromGLB(team);
  if (glb) {
    const g = new THREE.Group();
    for (const n of glb.parts) g.add(n);
    return { group: g, ...glb, phase: Math.random() * 10, glb: true };
  }
  const s = makeSoldierPrimitive(team);
  s.team = team;
  liveSoldiers.push(new WeakRef(s));
  return s;
}
// Sustituye en caliente las primitivas por el GLB (el objeto `s` conserva su identidad; main.js no se entera).
function upgradeSoldier(s) {
  const glb = soldierFromGLB(s.team);
  if (!glb) return;
  for (const n of s.parts) s.group.remove(n);
  const vis = { gun: s.gun.visible, rpg: s.rpg.visible };
  Object.assign(s, glb, { glb: true });
  for (const n of glb.parts) s.group.add(n);
  s.gun.visible = vis.gun; s.rpg.visible = vis.rpg;
}
onModelLoaded((name) => {
  const team = SOLDIER_KEY.indexOf(name);
  if (team < 0) return;
  for (let i = liveSoldiers.length - 1; i >= 0; i--) {
    const s = liveSoldiers[i].deref();
    if (!s) { liveSoldiers.splice(i, 1); continue; }
    if (s.team === team && !s.glb) { upgradeSoldier(s); liveSoldiers.splice(i, 1); }
  }
});

export function animateSoldier(s, speed, dt, crouch, pitch) {
  s.phase += dt * (2 + speed * 1.6);
  const amp = Math.min(1, speed / 4) * 0.7;
  const sw = Math.sin(s.phase) * amp;
  s.legL.rotation.x = sw; s.legR.rotation.x = -sw;
  const k = crouch ? 0.62 : 1;
  s.legL.scale.y = s.legR.scale.y = k;
  s.legL.position.y = s.legR.position.y = 0.92 * k;
  s.upper.position.y = 0.92 * k + (crouch ? 0.02 : Math.abs(Math.cos(s.phase)) * amp * 0.05);
  s.aim.rotation.x = pitch * 0.9;
}

// ------------------------------------------------------------------ armas (vista en primera persona)
// Accesorios (mira, boca del cañón, empuñadura) procedurales: se acoplan a g usando los puntos de montaje.
// Devuelve la altura de la línea de mira y la z de la boca, ya con los accesorios aplicados.
function addAccessories(g, W, sight, barrel, grip, o) {
  const dark = M(0x26282b), metal = M(0x3d4146);
  const t = W.model;
  let { sightY, muzzleZ } = o;
  const { railZ, muzzleY, gripZ, ironModel } = o;
  // Miras
  const S = SIGHTS[sight];
  if (sight === 'reddot') {
    box(g, 0.035, 0.02, 0.06, dark, 0, sightY, railZ);
    box(g, 0.006, 0.045, 0.012, dark, -0.022, sightY + 0.032, railZ - 0.02);
    box(g, 0.006, 0.045, 0.012, dark, 0.022, sightY + 0.032, railZ - 0.02);
    box(g, 0.05, 0.006, 0.012, dark, 0, sightY + 0.056, railZ - 0.02);
    box(g, 0.004, 0.004, 0.002, M(0xff2020, true), 0, sightY + 0.032, railZ - 0.03, false);
    sightY += 0.032;
  } else if (sight === 'holo') {
    box(g, 0.05, 0.025, 0.09, dark, 0, sightY, railZ);
    box(g, 0.006, 0.05, 0.006, dark, -0.03, sightY + 0.04, railZ - 0.03);
    box(g, 0.006, 0.05, 0.006, dark, 0.03, sightY + 0.04, railZ - 0.03);
    box(g, 0.066, 0.006, 0.006, dark, 0, sightY + 0.066, railZ - 0.03);
    box(g, 0.008, 0.008, 0.002, M(0xff3030, true), 0, sightY + 0.04, railZ - 0.035, false);
    sightY += 0.04;
  } else if (S && S.scope) {
    const len = sight === 'x8' ? 0.3 : 0.16, r = sight === 'x8' ? 0.032 : 0.028;
    for (const dz of [-len * 0.3, len * 0.3]) box(g, 0.026, 0.05, 0.03, dark, 0, sightY + 0.012, railZ + dz);   // anillas de montaje
    cyl(g, r, len, dark, 0, sightY + 0.035, railZ, 'z');
    cyl(g, r * 1.3, 0.04, dark, 0, sightY + 0.035, railZ - len / 2, 'z');
    sightY += 0.035;
  } else if (!ironModel && t !== 'pistol' && t !== 'revolver' && t !== 'rpg') {
    box(g, 0.012, 0.045, 0.012, metal, 0, sightY - 0.0025, muzzleZ + 0.12);
    box(g, 0.012, 0.035, 0.02, metal, -0.017, sightY + 0.005, 0.05);
    box(g, 0.012, 0.035, 0.02, metal, 0.017, sightY + 0.005, 0.05);
    sightY += 0.02;
  } else if (ironModel && t !== 'pistol' && t !== 'revolver' && t !== 'rpg') {
    sightY += 0.02;
  }
  // Boca del cañón
  if (barrel === 'suppressor' && !W.noAttach) { cyl(g, 0.03, 0.2, M(0x1c1c1c), 0, muzzleY, muzzleZ - 0.1, 'z'); muzzleZ -= 0.2; }
  if (barrel === 'comp' && !W.noAttach) { box(g, 0.05, 0.05, 0.06, metal, 0, muzzleY, muzzleZ - 0.03); muzzleZ -= 0.06; }
  if (barrel === 'heavy' && !W.noAttach) { box(g, 0.045, 0.045, 0.12, dark, 0, muzzleY, muzzleZ - 0.06); muzzleZ -= 0.12; }
  if (grip === 'vertical' && !W.noAttach) box(g, 0.035, 0.11, 0.035, dark, 0, -0.08, gripZ);
  if (grip === 'angled' && !W.noAttach) box(g, 0.035, 0.06, 0.09, dark, 0, -0.06, gripZ).rotation.x = -0.6;
  if (grip === 'laser' && !W.noAttach) {
    box(g, 0.03, 0.03, 0.08, dark, 0.045, 0.0, gripZ + 0.01);
    box(g, 0.006, 0.006, 0.004, M(0x40ff40, true), 0.045, 0.0, gripZ - 0.035, false);
  }
  return { sightY, muzzleZ };
}

function makeGunPrimitive(wid, sight = 'iron', barrel = 'none', grip = 'none') {
  const W = WEAPONS[wid] || WEAPONS.ar74;
  const g = new THREE.Group();
  const dark = M(0x26282b), metal = M(0x3d4146), wood = M(W.wood ? 0x6b4a2b : 0x33363a), tan = M(0x8a7a5c);
  let muzzleZ = -0.6, sightY = 0.08, railZ = -0.05;
  const t = W.model;
  if (t === 'ar' || t === 'carbine' || t === 'dmr') {
    const L = t === 'carbine' ? 0.85 : t === 'dmr' ? 1.15 : 1;
    box(g, 0.07, 0.1, 0.42, dark, 0, 0, -0.08);
    box(g, 0.08, 0.085, 0.24 * L, wood, 0, 0.005, -0.38 * L);
    box(g, 0.03, 0.03, 0.3 * L, metal, 0, 0.02, -0.6 * L);
    box(g, 0.055, 0.2, 0.1, dark, 0, -0.13, -0.1).rotation.x = 0.25;
    box(g, 0.045, 0.12, 0.06, dark, 0, -0.1, 0.07).rotation.x = -0.3;
    box(g, 0.06, 0.1, 0.26, wood, 0, -0.02, 0.24);
    box(g, 0.03, 0.025, 0.36, metal, 0, 0.06, -0.12);
    muzzleZ = -0.75 * L;
  } else if (t === 'smg') {
    box(g, 0.075, 0.11, 0.36, dark, 0, 0, -0.08);
    box(g, 0.03, 0.03, 0.16, metal, 0, 0.02, -0.33);
    box(g, 0.05, 0.24, 0.07, dark, 0, -0.16, -0.12);
    box(g, 0.045, 0.12, 0.06, dark, 0, -0.1, 0.06).rotation.x = -0.3;
    box(g, 0.03, 0.04, 0.22, metal, 0, 0, 0.2);
    box(g, 0.03, 0.025, 0.28, metal, 0, 0.065, -0.08);
    muzzleZ = -0.42;
  } else if (t === 'lmg') {
    box(g, 0.1, 0.13, 0.5, dark, 0, 0, -0.1);
    box(g, 0.1, 0.09, 0.28, metal, 0, 0.0, -0.46);
    box(g, 0.035, 0.035, 0.35, metal, 0, 0.02, -0.7);
    box(g, 0.13, 0.14, 0.14, M(0x4b5320), 0, -0.14, -0.1);
    box(g, 0.05, 0.12, 0.06, dark, 0, -0.11, 0.08).rotation.x = -0.3;
    box(g, 0.08, 0.11, 0.26, dark, 0, -0.02, 0.27);
    box(g, 0.03, 0.025, 0.4, metal, 0, 0.075, -0.15);
    muzzleZ = -0.88; sightY = 0.095;
  } else if (t === 'shotgun') {
    box(g, 0.07, 0.1, 0.34, dark, 0, 0, -0.05);
    box(g, 0.045, 0.045, 0.62, metal, 0, 0.03, -0.5);
    box(g, 0.04, 0.04, 0.5, metal, 0, -0.025, -0.44);
    box(g, 0.075, 0.07, 0.18, wood, 0, -0.025, -0.42);
    box(g, 0.065, 0.12, 0.3, wood, 0, -0.04, 0.24);
    box(g, 0.03, 0.025, 0.26, metal, 0, 0.06, -0.05);
    muzzleZ = -0.82;
  } else if (t === 'sniper') {
    box(g, 0.08, 0.1, 0.5, tan, 0, -0.01, -0.12);
    box(g, 0.035, 0.035, 0.62, metal, 0, 0.02, -0.62);
    box(g, 0.07, 0.12, 0.34, tan, 0, -0.04, 0.3);
    box(g, 0.05, 0.1, 0.06, dark, 0, -0.1, 0.06).rotation.x = -0.3;
    box(g, 0.05, 0.06, 0.08, dark, 0, -0.08, -0.12);
    box(g, 0.03, 0.03, 0.06, metal, 0.06, 0.04, 0.02);
    muzzleZ = -0.95;
  } else if (t === 'pistol' || t === 'revolver') {
    box(g, 0.05, 0.08, 0.24, dark, 0, 0, -0.08);
    if (t === 'revolver') { cyl(g, 0.045, 0.08, metal, 0, -0.005, -0.02, 'z'); box(g, 0.035, 0.035, 0.18, metal, 0, 0.01, -0.22); }
    box(g, 0.045, 0.14, 0.07, M(t === 'revolver' ? 0x5a3c22 : 0x222222), 0, -0.1, 0.02).rotation.x = -0.25;
    muzzleZ = t === 'revolver' ? -0.32 : -0.22; sightY = 0.055; railZ = -0.08;
    box(g, 0.012, 0.02, 0.012, metal, 0, 0.05, muzzleZ + 0.03);
  } else if (t === 'rpg') {
    cyl(g, 0.075, 1.15, M(0x4b5320), 0, 0, -0.15, 'z');
    const war = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.28, 8), M(0x5a5f3a));
    war.rotation.x = -Math.PI / 2; war.position.set(0, 0, -0.86); g.add(war);
    box(g, 0.04, 0.12, 0.05, dark, 0, -0.12, 0.0);
    box(g, 0.04, 0.06, 0.04, metal, 0.0, 0.1, -0.2);
    muzzleZ = -1.0; sightY = 0.13;
  }
  ({ sightY, muzzleZ } = addAccessories(g, W, sight, barrel, grip, { sightY, muzzleZ, railZ, muzzleY: 0.02, gripZ: -0.35, ironModel: false }));
  // Brazos
  const sleeve = M(0x4d5641), glove = M(0x2b2620);
  const armR = box(g, 0.075, 0.075, 0.4, sleeve, 0.06, -0.17, 0.3); armR.rotation.x = -0.25; armR.castShadow = false;
  box(g, 0.06, 0.07, 0.08, glove, 0.012, -0.11, 0.07, false);
  const pistolLike = t === 'pistol' || t === 'revolver';
  const armL = box(g, 0.075, 0.075, 0.42, sleeve, pistolLike ? -0.05 : -0.11, -0.19, pistolLike ? 0.25 : 0.02); armL.rotation.set(-0.2, pistolLike ? 0.2 : 0.45, 0); armL.castShadow = false;
  box(g, 0.07, 0.06, 0.08, glove, pistolLike ? -0.01 : -0.03, pistolLike ? -0.1 : -0.07, pistolLike ? 0.04 : -0.3, false);
  const rearList = [];
  g.traverse((o) => { o.castShadow = false; if (o.isMesh && o.position.z > 0.12) rearList.push(o); });
  const flash = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false }));
  flash.position.set(0, 0.02, muzzleZ - 0.05); flash.visible = false; g.add(flash);
  const flash2 = flash.clone(); flash2.rotation.y = Math.PI / 2; flash.add(flash2);
  g.userData = { sightY, muzzleZ, flash, rearList };
  return g;
}


// --- Arma desde GLB (tools/blender/weapons.py). Mismo contrato de userData que la procedural.
const GUN_KEY = (W) => (W.model === 'ar' && W.wood ? 'ar74' : W.model);
function gunFromGLB(W, wid, sight, barrel, grip) {
  const src = getModel('weapon_' + GUN_KEY(W));
  if (!src) return null;
  const g = new THREE.Group();
  const m = src.clone(true);
  const sm = findNode(m, 'sightMount'), mz = findNode(m, 'muzzle'), gm = findNode(m, 'gripMount');
  if (!sm || !mz) return null;
  const iron = findNode(m, 'ironSights'), stock = findNode(m, 'stock'), armR = findNode(m, 'armR'), armL = findNode(m, 'armL');
  if (iron) iron.visible = sight === 'iron';
  g.add(m);
  const acc = addAccessories(g, W, sight, barrel, grip, {
    sightY: sm.position.y, muzzleZ: mz.position.z, railZ: sm.position.z, muzzleY: mz.position.y,
    gripZ: gm ? gm.position.z : -0.35, ironModel: true,
  });
  g.traverse((o) => { o.castShadow = false; });
  const rearList = [stock, armR].filter(Boolean);
  if (armL && (W.model === 'pistol' || W.model === 'revolver')) rearList.push(armL);
  return { g, sightY: acc.sightY, muzzleZ: acc.muzzleZ, muzzleY: mz.position.y, rearList };
}

export function makeGun(wid, sight = 'iron', barrel = 'none', grip = 'none') {
  const W = WEAPONS[wid] || WEAPONS.ar74;
  const r = gunFromGLB(W, wid, sight, barrel, grip);
  if (!r) return makeGunPrimitive(wid, sight, barrel, grip);
  const g = r.g;
  const flash = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22), new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false }));
  flash.position.set(0, r.muzzleY, r.muzzleZ - 0.05); flash.visible = false; g.add(flash);
  const flash2 = flash.clone(); flash2.rotation.y = Math.PI / 2; flash.add(flash2);
  g.userData = { sightY: r.sightY, muzzleZ: r.muzzleZ, flash, rearList: r.rearList, glb: true };
  return g;
}

export function makeBeacon(team) {
  const g = new THREE.Group();
  box(g, 0.35, 0.3, 0.25, M(0x333333), 0, 0.15, 0);
  box(g, 0.03, 0.8, 0.03, M(0x888888), 0.1, 0.6, 0);
  const light = box(g, 0.1, 0.1, 0.1, M(team === 0 ? 0x4f8ff7 : 0xf05252, true), 0.1, 1.0, 0, false);
  g.userData.light = light;
  return g;
}

// Sprite de texto (nombres, letras de bandera)
export function textSprite(text, color = '#ffffff', size = 64, bg = null) {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  ctx.font = `bold ${size}px sans-serif`;
  const w = Math.ceil(ctx.measureText(text).width) + 16;
  c.width = w; c.height = size + 16;
  ctx.font = `bold ${size}px sans-serif`;
  if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = size / 10; ctx.strokeStyle = '#000a';
  ctx.strokeText(text, c.width / 2, c.height / 2);
  ctx.fillText(text, c.width / 2, c.height / 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sp.scale.set(c.width / c.height, 1, 1);
  sp.renderOrder = 10;
  return sp;
}
