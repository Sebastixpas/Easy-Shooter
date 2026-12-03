// Armas, accesorios, clases, vehículos y proyectiles
// recoil / hip / ads en grados

const STD = ['iron', 'reddot', 'holo', 'acog'];

export const WEAPONS = {
  ar74:   { name: 'AR-74', type: 'Fusil de asalto', model: 'ar', wood: true, auto: true, dmg: 25, dmgMin: 18, r0: 18, r1: 55, rpm: 650, mag: 30, reserve: 150, reload: 2.3, hip: 2.4, ads: 0.3, recoil: 0.55, recoilX: 0.25, speed: 1, sights: STD },
  ar416:  { name: 'AR-416', type: 'Fusil de asalto', model: 'ar', auto: true, dmg: 23, dmgMin: 17, r0: 20, r1: 60, rpm: 740, mag: 30, reserve: 150, reload: 2.1, hip: 2.2, ads: 0.28, recoil: 0.45, recoilX: 0.22, speed: 1, sights: STD },
  cb5:    { name: 'CB-5', type: 'Carabina', model: 'carbine', auto: true, dmg: 24, dmgMin: 15, r0: 14, r1: 45, rpm: 780, mag: 30, reserve: 150, reload: 2.0, hip: 2.0, ads: 0.33, recoil: 0.42, recoilX: 0.24, speed: 1.03, sights: STD },
  smg9:   { name: 'SMG-9', type: 'Subfusil', model: 'smg', auto: true, dmg: 21, dmgMin: 12, r0: 10, r1: 35, rpm: 900, mag: 32, reserve: 160, reload: 1.9, hip: 1.8, ads: 0.45, recoil: 0.32, recoilX: 0.25, speed: 1.06, sights: ['iron', 'reddot', 'holo'] },
  lmg249: { name: 'LMG-249', type: 'Ametralladora ligera', model: 'lmg', auto: true, dmg: 24, dmgMin: 18, r0: 22, r1: 65, rpm: 760, mag: 100, reserve: 300, reload: 5.2, hip: 3.2, ads: 0.42, recoil: 0.5, recoilX: 0.3, speed: 0.9, sights: STD },
  sg12:   { name: 'SG-12', type: 'Escopeta', model: 'shotgun', wood: true, auto: false, pellets: 9, dmg: 15, dmgMin: 4, r0: 7, r1: 28, rpm: 75, mag: 7, reserve: 35, reload: 3.0, hip: 4.5, ads: 3.6, recoil: 2.6, recoilX: 0.5, speed: 1, sights: ['iron', 'reddot', 'holo'] },
  dmr14:  { name: 'DMR-14', type: 'Tirador designado', model: 'dmr', wood: true, auto: false, dmg: 42, dmgMin: 34, r0: 35, r1: 100, rpm: 320, mag: 20, reserve: 80, reload: 2.6, hip: 3.4, ads: 0.08, recoil: 1.6, recoilX: 0.35, speed: 0.97, sights: ['acog', 'reddot', 'holo', 'x8'] },
  sr338:  { name: 'SR-338', type: 'Francotirador', model: 'sniper', auto: false, dmg: 95, dmgMin: 70, r0: 60, r1: 220, rpm: 42, mag: 5, reserve: 30, reload: 3.2, hip: 6, ads: 0, recoil: 3.5, recoilX: 0.4, speed: 0.95, head: 2.6, sights: ['x8', 'acog'] },
  p9:     { name: 'P-9', type: 'Pistola', model: 'pistol', auto: false, dmg: 24, dmgMin: 14, r0: 10, r1: 30, rpm: 420, mag: 15, reserve: 75, reload: 1.5, hip: 1.6, ads: 0.5, recoil: 0.9, recoilX: 0.3, speed: 1.05, sights: ['iron'], noAttach: true },
  r44:    { name: 'R-44 Magnum', type: 'Revólver', model: 'revolver', auto: false, dmg: 55, dmgMin: 30, r0: 12, r1: 40, rpm: 150, mag: 6, reserve: 36, reload: 2.6, hip: 1.8, ads: 0.3, recoil: 2.4, recoilX: 0.5, speed: 1.05, sights: ['iron'], noAttach: true },
  rpg:    { name: 'RL-7', type: 'Lanzacohetes', model: 'rpg', proj: 'rpg', auto: false, mag: 1, reserve: 4, reload: 3.0, rpm: 30, hip: 0, ads: 0, recoil: 3, recoilX: 0.3, speed: 0.95, sights: ['iron'], noAttach: true },
  vmg:    { name: 'Ametralladora montada', type: 'Vehículo', model: 'none', auto: true, dmg: 22, dmgMin: 16, r0: 30, r1: 80, rpm: 650, mag: 9999, reserve: 0, reload: 0, hip: 0.9, ads: 0.9, recoil: 0.15, recoilX: 0.15, speed: 1, sights: ['iron'] },
};

export const SIGHTS = {
  iron:   { name: 'Miras de hierro', zoom: 1.2 },
  reddot: { name: 'Punto rojo', zoom: 1.35 },
  holo:   { name: 'Holográfica', zoom: 1.4 },
  acog:   { name: 'ACOG 4x', zoom: 3.2, scope: 'acog' },
  x8:     { name: 'Mira 8x', zoom: 6, scope: 'x8' },
};

export const BARRELS = {
  none:       { name: 'Sin accesorio' },
  suppressor: { name: 'Silenciador', dmgMult: 0.92, rangeMult: 0.8, recoilMult: 0.9, silent: true },
  comp:       { name: 'Compensador', recoilMult: 0.75, hipMult: 1.1 },
  heavy:      { name: 'Cañón pesado', rangeMult: 1.3, hipMult: 1.15, adsMult: 0.85 },
};

export const GRIPS = {
  none:     { name: 'Sin empuñadura' },
  vertical: { name: 'Empuñadura vertical', recoilMult: 0.8 },
  angled:   { name: 'Empuñadura angular', hipMult: 0.75 },
  laser:    { name: 'Láser táctico', hipMult: 0.82, adsMult: 1.1 },
};

export const CLASSES = {
  assault:  { name: 'Asalto', icon: '✚', primaries: ['ar74', 'ar416'], gadget: 'medkit', desc: 'Primera línea. Su botiquín cura a todo el equipo cercano.' },
  engineer: { name: 'Ingeniero', icon: '⚙', primaries: ['cb5', 'smg9'], gadget: 'rpg', desc: 'Cazador de vehículos con el lanzacohetes RL-7.' },
  support:  { name: 'Apoyo', icon: '▣', primaries: ['lmg249', 'sg12'], gadget: 'ammo', desc: 'Fuego de supresión. Reabastece munición y granadas.' },
  recon:    { name: 'Reconocimiento', icon: '◎', primaries: ['sr338', 'dmr14'], gadget: 'beacon', desc: 'Tirador a distancia. Su baliza le deja reaparecer donde quiera.' },
};

export const SECONDARIES = ['p9', 'r44'];

export const GADGETS = {
  medkit: { name: 'Botiquín', cooldown: 20 },
  ammo:   { name: 'Caja de munición', cooldown: 20 },
  beacon: { name: 'Baliza de despliegue', cooldown: 15 },
  rpg:    { name: 'Lanzacohetes RL-7' },
};

export const PROJ = {
  rpg:   { speed: 75, gravity: 3, dmg: 110, vdmg: 330, radius: 4.5, life: 4 },
  shell: { speed: 170, gravity: 7, dmg: 160, vdmg: 300, radius: 5.5, life: 3 },
  gren:  { speed: 19, gravity: 18, dmg: 115, vdmg: 70, radius: 6.5, fuse: 2.8, life: 4, bounce: true },
};

export const VEHICLES = {
  jeep: { name: 'Jeep', hp: 450, maxSpeed: 22, reverse: 8, accel: 11, turn: 1.7, radius: 2.3, hx: 1.05, hy: 0.85, hz: 2.2, camDist: 7.5, camH: 2.6, seats: ['Conductor', 'Ametrallador'], bulletMult: 0.25 },
  tank: { name: 'Tanque', hp: 1300, maxSpeed: 10.5, reverse: 5, accel: 5, turn: 0.75, radius: 3.4, hx: 1.8, hy: 1.2, hz: 3.3, camDist: 11, camH: 3.6, seats: ['Conductor (cañón)', 'Ametrallador'], cannonReload: 3.6, bulletMult: 0, ammoTypes: ['he', 'ap'], aps: true, smoke: true },
};

// Munición del cañón del tanque (el servidor decide efectos). 'he' = comportamiento clásico del proyectil 'shell'
// (es la munición por defecto: un cliente antiguo que no conoce los tipos sigue funcionando con ella).
//  he: daño de área, vulnerable al APS.  ap (sabot/APFSDS): más daño directo a vehículos, SIN área, el APS no la intercepta.
export const TANK_AMMO = {
  he: { name: 'HE (explosiva)', vdmg: 300, dmg: 160, radius: 5.5, speed: 170, gravity: 7, life: 3, reload: 3.6, rounds: 24 },
  ap: { name: 'Sabot / AP', vdmg: 520, dmg: 110, radius: 0, noArea: true, speed: 230, gravity: 3.5, life: 3, reload: 4.4, rounds: 10 },
};
export const TANK_DEFAULT_AMMO = 'he';
export const TANK_SWITCH_TIME = 1.5;   // s para cambiar de tipo de munición (bloquea el cañón)
// Protección activa: intercepta cohetes y proyectiles HE enemigos que se acercan (no AP ni granadas)
export const TANK_APS = { range: 16, cooldown: 12, charges: 4, intercepts: ['rpg', 'shell'] };
// Humo defensivo: nube que impide apuntar al tanque desde lejos (disparos y bots)
export const TANK_SMOKE = { cooldown: 20, charges: 3, radius: 9, duration: 14, blockRange: 35 };


export const WEAPON_LABEL = {
  roadkill: 'Atropello', gren: 'Granada', rpg: 'RL-7', shell: 'Cañón de tanque',
  vmg: 'Ametralladora', suicide: 'Suicidio', vehicle: 'Explosión de vehículo', fall: 'Caída',
};
export function weaponLabel(id) { return WEAPON_LABEL[id] || (WEAPONS[id] ? WEAPONS[id].name : id); }

export function attachMods(lo) {
  const m = { recoilMult: 1, hipMult: 1, adsMult: 1, dmgMult: 1, rangeMult: 1, silent: false };
  for (const a of [BARRELS[lo?.barrel], GRIPS[lo?.grip]]) {
    if (!a) continue;
    for (const k of ['recoilMult', 'hipMult', 'adsMult', 'dmgMult', 'rangeMult']) if (a[k]) m[k] *= a[k];
    if (a.silent) m.silent = true;
  }
  return m;
}

export function damageAt(w, dist, mods) {
  const rm = mods?.rangeMult || 1;
  const r0 = w.r0 * rm, r1 = w.r1 * rm;
  let d;
  if (dist <= r0) d = w.dmg;
  else if (dist >= r1) d = w.dmgMin;
  else d = w.dmg + (w.dmgMin - w.dmg) * (dist - r0) / (r1 - r0);
  return d * (mods?.dmgMult || 1);
}

export function validLoadout(lo) {
  const c = CLASSES[lo?.cls];
  if (!c) return null;
  const pri = c.primaries.includes(lo.pri) ? lo.pri : c.primaries[0];
  const W = WEAPONS[pri];
  const sec = SECONDARIES.includes(lo.sec) ? lo.sec : SECONDARIES[0];
  const sight = W.sights.includes(lo.sight) ? lo.sight : W.sights[0];
  const barrel = BARRELS[lo.barrel] ? lo.barrel : 'none';
  const grip = GRIPS[lo.grip] ? lo.grip : 'none';
  return { cls: lo.cls, pri, sec, sight, barrel, grip };
}
