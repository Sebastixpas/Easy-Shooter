// Modelos low-poly hechos con primitivas (sin archivos externos)
import * as THREE from 'three';
import { WEAPONS, SIGHTS } from '/shared/weapons.js';
import { VEHICLES } from '/shared/weapons.js';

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
function box(parent, w, h, d, mat, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(BOX, mat);
  m.scale.set(w, h, d); m.position.set(x, y, z);
  m.castShadow = shadow;
  parent.add(m);
  return m;
}
function cyl(parent, r, len, mat, x, y, z, axis = 'z') {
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
export function makeSoldier(team) {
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
  return { group: g, legL, legR, upper, aim, gun, rpg, flash, phase: Math.random() * 10 };
}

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
export function makeGun(wid, sight = 'iron', barrel = 'none', grip = 'none') {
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
    cyl(g, r, len, dark, 0, sightY + 0.035, railZ, 'z');
    cyl(g, r * 1.3, 0.04, dark, 0, sightY + 0.035, railZ - len / 2, 'z');
    sightY += 0.035;
  } else if (t !== 'pistol' && t !== 'revolver' && t !== 'rpg') {
    box(g, 0.012, 0.045, 0.012, metal, 0, sightY - 0.0025, muzzleZ + 0.12);
    box(g, 0.012, 0.035, 0.02, metal, -0.017, sightY + 0.005, 0.05);
    box(g, 0.012, 0.035, 0.02, metal, 0.017, sightY + 0.005, 0.05);
    sightY += 0.02;
  }
  // Boca del cañón
  if (barrel === 'suppressor' && !W.noAttach) { cyl(g, 0.03, 0.2, M(0x1c1c1c), 0, 0.02, muzzleZ - 0.1, 'z'); muzzleZ -= 0.2; }
  if (barrel === 'comp' && !W.noAttach) { box(g, 0.05, 0.05, 0.06, metal, 0, 0.02, muzzleZ - 0.03); muzzleZ -= 0.06; }
  if (barrel === 'heavy' && !W.noAttach) { box(g, 0.045, 0.045, 0.12, dark, 0, 0.02, muzzleZ - 0.06); muzzleZ -= 0.12; }
  if (grip === 'vertical' && !W.noAttach) box(g, 0.035, 0.11, 0.035, dark, 0, -0.08, -0.35);
  if (grip === 'angled' && !W.noAttach) box(g, 0.035, 0.06, 0.09, dark, 0, -0.06, -0.35).rotation.x = -0.6;
  if (grip === 'laser' && !W.noAttach) {
    box(g, 0.03, 0.03, 0.08, dark, 0.045, 0.0, -0.34);
    box(g, 0.006, 0.006, 0.004, M(0x40ff40, true), 0.045, 0.0, -0.385, false);
  }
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

// ------------------------------------------------------------------ vehículos
export function makeVehicle(type, team) {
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
