// Progresión estilo Battlefield 4: curva de XP, rangos y desbloqueos por nivel.
// Módulo puro (sin imports de node): lo pueden usar el cliente y el servidor.
import { WEAPONS, SIGHTS, BARRELS, GRIPS, CLASSES, SECONDARIES, VEHICLES, validLoadout } from './weapons.js';

export const MAX_LEVEL = 100;

// ───────────────────────── Curva de XP ─────────────────────────
// Coste de pasar del nivel k al k+1: 300 + 40·(k-1). Total hasta el nivel 100 = 223 740 XP.
export function xpForLevel(n) {
  n = Math.max(1, Math.min(MAX_LEVEL, Math.floor(n) || 1));
  return 300 * (n - 1) + 20 * (n - 1) * (n - 2);   // XP acumulado necesario para ALCANZAR el nivel n
}
export const MAX_XP = xpForLevel(MAX_LEVEL);

export function levelFromXp(xp) {
  xp = Math.max(0, Math.floor(Number(xp) || 0));
  let level = 1;
  while (level < MAX_LEVEL && xp >= xpForLevel(level + 1)) level++;
  if (level >= MAX_LEVEL) return { level: MAX_LEVEL, xpIntoLevel: 0, xpToNext: 0 };
  const base = xpForLevel(level);
  return { level, xpIntoLevel: xp - base, xpToNext: xpForLevel(level + 1) - xp };
}

// ───────────────────────── Rangos ─────────────────────────
// [nivel mínimo, nombre]
export const RANKS = [
  [1, 'Recluta'], [3, 'Soldado'], [6, 'Cabo'], [10, 'Sargento'], [15, 'Sargento Primero'],
  [20, 'Subteniente'], [27, 'Teniente'], [35, 'Capitán'], [45, 'Mayor'], [55, 'Teniente Coronel'],
  [65, 'Coronel'], [80, 'General de Brigada'], [90, 'General de División'], [100, 'General'],
];
export function rankIndex(level) {
  let idx = 0;
  for (let i = 0; i < RANKS.length; i++) if (level >= RANKS[i][0]) idx = i;
  return idx;
}
export function rankName(level) { return RANKS[rankIndex(level)][1]; }

// ───────────────────────── XP por partida ─────────────────────────
export const MATCH_XP = { scoreMult: 0.5, scoreCap: 5000, win: 500, perMinute: 8, timeCapSeconds: 1800, minSeconds: 30, cap: 4000 };

// score: puntos de la partida; win: bool; seconds: tiempo jugado
export function matchXp({ score = 0, win = false, seconds = 0 } = {}) {
  const t = Math.max(0, Number(seconds) || 0);
  if (t < MATCH_XP.minSeconds) return 0;               // pasar de largo no da XP
  const s = Math.max(0, Math.min(MATCH_XP.scoreCap, Number(score) || 0));
  const timeXp = Math.min(t, MATCH_XP.timeCapSeconds) / 60 * MATCH_XP.perMinute;
  const xp = s * MATCH_XP.scoreMult + timeXp + (win ? MATCH_XP.win : 0);
  return Math.min(MATCH_XP.cap, Math.round(xp));
}

// Créditos (moneda blanda) por partida
export function matchCredits({ xpGained = 0, kills = 0, win = false } = {}) {
  return Math.floor(xpGained / 10) + Math.min(kills, 100) + (win ? 50 : 0);
}

// ───────────────────────── Desbloqueos ─────────────────────────
// Armas ligadas a clase (siempre disponibles): rpg (gadget del Ingeniero) y vmg (vehículos).
export const CLASS_BOUND_WEAPONS = ['vmg', 'rpg'];

// level = nivel al que se desbloquea. Nivel 1 = kit inicial.
// Clases: la 1.ª arma de cada clase es gratis (ar74, cb5, lmg249, sr338); la 2.ª llega entre nivel 5 y 15.
const LV = {
  weapons: { ar74: 1, cb5: 1, lmg249: 1, sr338: 1, p9: 1, smg9: 5, ar416: 8, r44: 10, sg12: 12, dmr14: 15 },
  sights:  { iron: 1, reddot: 1, holo: 8, acog: 14, x8: 25 },
  barrels: { none: 1, comp: 3, suppressor: 18, heavy: 30 },
  grips:   { none: 1, vertical: 6, angled: 22, laser: 40 },
  vehicles: { jeep: 1, tank: 3 },   // como pasajero siempre se puede subir
};
const SRC = { weapons: WEAPONS, sights: SIGHTS, barrels: BARRELS, grips: GRIPS, vehicles: VEHICLES };

export const UNLOCKS = {};
for (const group of Object.keys(LV)) {
  UNLOCKS[group] = {};
  for (const id of Object.keys(SRC[group])) {
    if (group === 'weapons' && CLASS_BOUND_WEAPONS.includes(id)) continue;
    UNLOCKS[group][id] = { level: LV[group][id] ?? 1, name: SRC[group][id].name };
  }
}

export const KINDS = ['weapon', 'sight', 'barrel', 'grip', 'vehicle'];
const GROUP_OF = { weapon: 'weapons', sight: 'sights', barrel: 'barrels', grip: 'grips', vehicle: 'vehicles' };
export function kindGroup(kind) { return GROUP_OF[kind] || null; }

// Nivel necesario para un objeto (Infinity si no existe)
export function unlockLevel(kind, id) {
  const g = GROUP_OF[kind];
  if (!g) return Infinity;
  if (g === 'weapons' && CLASS_BOUND_WEAPONS.includes(id) && WEAPONS[id]) return 1;
  const u = UNLOCKS[g][id];
  return u ? u.level : Infinity;
}

export function isUnlocked(level, kind, id) {
  if (kind === 'class') return !!CLASSES[id];       // las 4 clases siempre disponibles
  return (Number(level) || 0) >= unlockLevel(kind, id);
}

// Objetos que se desbloquean EXACTAMENTE en ese nivel: [{kind, id, name, level}]
export function unlocksAtLevel(level) {
  const out = [];
  for (const kind of KINDS) {
    for (const [id, u] of Object.entries(UNLOCKS[GROUP_OF[kind]])) {
      if (u.level === level) out.push({ kind, id, name: u.name, level });
    }
  }
  return out;
}

// Objetos desbloqueados al subir de `from` (excluido) a `to` (incluido)
export function unlocksBetween(from, to) {
  const out = [];
  for (let l = from + 1; l <= to; l++) out.push(...unlocksAtLevel(l));
  return out;
}

// Todo el catálogo con su nivel, ordenado por nivel
export function allUnlocks() {
  const out = [];
  for (let l = 1; l <= MAX_LEVEL; l++) out.push(...unlocksAtLevel(l));
  return out;
}

// Conjuntos desbloqueados para un nivel: {level, weapons:Set, sights:Set, barrels:Set, grips:Set, vehicles:Set}
export function unlockedForLevel(level) {
  const res = { level, weapons: new Set(), sights: new Set(), barrels: new Set(), grips: new Set(), vehicles: new Set() };
  for (const [kind, g] of Object.entries(GROUP_OF)) {
    for (const id of Object.keys(UNLOCKS[g])) if (level >= UNLOCKS[g][id].level) res[g].add(id);
  }
  for (const id of CLASS_BOUND_WEAPONS) res.weapons.add(id);
  return res;
}

// ───────────────────────── Maestría por arma y por vehículo ─────────────────────────
// Maestría de arma: niveles 1-10 según puntos = bajas + bajas a la cabeza (un headshot cuenta doble).
// MASTERY_POINTS[n-1] = puntos necesarios para ALCANZAR el nivel n.
export const MASTERY_MAX = 10;
export const MASTERY_POINTS = [0, 10, 25, 50, 90, 140, 210, 300, 420, 600];
// Accesorios que se desbloquean PARA ESA ARMA al alcanzar el nivel de maestría (además del nivel global de cuenta).
export const MASTERY_REWARDS = [
  { level: 2, kind: 'grip', id: 'vertical' },
  { level: 3, kind: 'barrel', id: 'comp' },
  { level: 4, kind: 'sight', id: 'holo' },
  { level: 6, kind: 'sight', id: 'acog' },
  { level: 7, kind: 'barrel', id: 'suppressor' },
  { level: 8, kind: 'grip', id: 'angled' },
  { level: 9, kind: 'barrel', id: 'heavy' },
  { level: 10, kind: 'grip', id: 'laser' },
];
// Maestría de vehículo: XP acumulado con el vehículo (bajas, destrucciones). Sin accesorios: solo progreso/prestigio.
export const VEHICLE_MASTERY_XP = [0, 300, 800, 1500, 2500, 4000, 6000, 9000, 13000, 18000];

const masteryLvl = (table, v) => {
  v = Math.max(0, Math.floor(Number(v) || 0));
  let l = 1;
  for (let i = 1; i < table.length; i++) if (v >= table[i]) l = i + 1;
  return l;
};
export function weaponMasteryPoints({ kills = 0, headshots = 0 } = {}) {
  return Math.max(0, Math.floor(Number(kills) || 0)) + Math.max(0, Math.floor(Number(headshots) || 0));
}
export function weaponMasteryLevel(stats) { return masteryLvl(MASTERY_POINTS, weaponMasteryPoints(stats)); }
// Puntos totales que hacen falta para el siguiente nivel (null si ya está al máximo)
export function masteryNextAt(level) { return level >= MASTERY_MAX ? null : MASTERY_POINTS[level]; }
export function vehicleMasteryLevel(xp) { return masteryLvl(VEHICLE_MASTERY_XP, xp); }
// XP de maestría de vehículo por partida (lo calcula SIEMPRE el servidor a partir de lo medido)
export function vehicleXp({ kills = 0, seconds = 0, damage = 0 } = {}) {
  const k = Math.max(0, Math.floor(Number(kills) || 0));
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const d = Math.max(0, Math.floor(Number(damage) || 0));
  return k * 40 + Math.floor(s / 30) * 2 + Math.floor(d / 50);
}
export function vehicleNextAt(level) { return level >= MASTERY_MAX ? null : VEHICLE_MASTERY_XP[level]; }

// Recompensas de maestría aplicables a un arma: [{level, kind, id, name}]
export function masteryRewardsFor(weaponId) {
  const W = WEAPONS[weaponId];
  if (!W || CLASS_BOUND_WEAPONS.includes(weaponId)) return [];
  const out = [];
  for (const r of MASTERY_REWARDS) {
    if (r.kind === 'sight') { if (!W.sights.includes(r.id)) continue; } else if (W.noAttach) continue;
    const src = r.kind === 'sight' ? SIGHTS : r.kind === 'barrel' ? BARRELS : GRIPS;
    out.push({ ...r, name: src[r.id].name });
  }
  return out;
}
// Nivel de maestría mínimo con el que ese arma puede usar ese accesorio (Infinity si no hay vía por maestría)
export function masteryLevelFor(weaponId, kind, id) {
  const r = masteryRewardsFor(weaponId).find((x) => x.kind === kind && x.id === id);
  return r ? r.level : Infinity;
}
// Accesorios por maestría ya conseguidos: {sights:[], barrels:[], grips:[]}
export function masteryItems(weaponId, level) {
  const out = { sights: [], barrels: [], grips: [] };
  for (const r of masteryRewardsFor(weaponId)) if (level >= r.level) out[r.kind + 's'].push(r.id);
  return out;
}
// ¿Puede `weaponId` llevar este accesorio? (nivel global O maestría del arma). unlocked.mastery = {weaponId: nivel}
export function attachmentAllowed(unlocked, weaponId, kind, id) {
  const g = GROUP_OF[kind];
  if (unlocked[g].has(id)) return true;
  const ml = unlocked.mastery ? unlocked.mastery[weaponId] : 0;
  return !!ml && ml >= masteryLevelFor(weaponId, kind, id);
}

// ───────────────────────── Loadouts y desbloqueos ─────────────────────────
// La mira por defecto de un arma (primera de su lista) siempre se puede usar: así el Reconocimiento
// puede jugar con el SR-338 y su mira 8x desde el nivel 1 aunque la 8x suelta se desbloquee más tarde.
export function sightAllowed(unlocked, weaponId, sightId) {
  const W = WEAPONS[weaponId];
  if (!W) return false;
  return W.sights[0] === sightId || attachmentAllowed(unlocked, weaponId, 'sight', sightId);
}

function problem(kind, id, level, name, weaponId) {
  let message = `${name} se desbloquea en el nivel ${level}`;
  const ml = weaponId ? masteryLevelFor(weaponId, kind, id) : Infinity;
  if (ml !== Infinity) message += ` (o con maestría ${ml} del ${WEAPONS[weaponId].name})`;
  return { kind, id, name, level, message };
}

// Lista de objetos bloqueados que usa el loadout (ya normalizado con validLoadout). [] = todo correcto.
export function loadoutProblems(unlocked, lo) {
  const out = [];
  if (!unlocked.weapons.has(lo.pri)) out.push(problem('weapon', lo.pri, unlockLevel('weapon', lo.pri), WEAPONS[lo.pri].name));
  if (!unlocked.weapons.has(lo.sec)) out.push(problem('weapon', lo.sec, unlockLevel('weapon', lo.sec), WEAPONS[lo.sec].name));
  if (!sightAllowed(unlocked, lo.pri, lo.sight)) out.push(problem('sight', lo.sight, unlockLevel('sight', lo.sight), SIGHTS[lo.sight].name, lo.pri));
  if (!attachmentAllowed(unlocked, lo.pri, 'barrel', lo.barrel)) out.push(problem('barrel', lo.barrel, unlockLevel('barrel', lo.barrel), BARRELS[lo.barrel].name, lo.pri));
  if (!attachmentAllowed(unlocked, lo.pri, 'grip', lo.grip)) out.push(problem('grip', lo.grip, unlockLevel('grip', lo.grip), GRIPS[lo.grip].name, lo.pri));
  return out;
}

// Convierte cualquier loadout en uno válido Y permitido (lo bloqueado se sustituye por lo básico).
// Devuelve null si la clase no existe. Úsalo en el servidor al recibir el loadout de un jugador.
export function restrictLoadout(unlocked, lo) {
  const v = validLoadout(lo);
  if (!v) return null;
  const cls = CLASSES[v.cls];
  const pri = unlocked.weapons.has(v.pri) ? v.pri : (cls.primaries.find((p) => unlocked.weapons.has(p)) || cls.primaries[0]);
  const sec = unlocked.weapons.has(v.sec) ? v.sec : (SECONDARIES.find((s) => unlocked.weapons.has(s)) || SECONDARIES[0]);
  const base = validLoadout({ ...v, pri, sec });
  let sight = base.sight;
  if (!sightAllowed(unlocked, pri, sight)) {
    sight = WEAPONS[pri].sights.find((s) => sightAllowed(unlocked, pri, s)) || WEAPONS[pri].sights[0];
  }
  return {
    cls: v.cls, pri, sec, sight,
    barrel: attachmentAllowed(unlocked, pri, 'barrel', base.barrel) ? base.barrel : 'none',
    grip: attachmentAllowed(unlocked, pri, 'grip', base.grip) ? base.grip : 'none',
  };
}
