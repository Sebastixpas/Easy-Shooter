// Perfiles, desbloqueos, loadouts y registro de partidas
import { transaction } from './database.js';
import { sessionAccountId } from './auth.js';
import { AppError } from './errors.js';
import { WEAPONS, CLASSES, validLoadout } from '../../shared/weapons.js';
import {
  MAX_LEVEL, levelFromXp, rankName, rankIndex, xpForLevel, matchXp, matchCredits,
  unlockedForLevel, unlocksBetween, loadoutProblems, restrictLoadout, unlocksAtLevel,
  weaponMasteryLevel, weaponMasteryPoints, masteryNextAt, masteryRewardsFor, masteryItems,
  vehicleMasteryLevel, vehicleNextAt, vehicleXp, MASTERY_MAX,
} from '../../shared/progression.js';
import { VEHICLES } from '../../shared/weapons.js';

const LB = { xp: 'p.xp', kills: 'p.kills', score: 'p.score', wins: 'p.wins' };
export const LOADOUT_FIELDS = ['pri', 'sec', 'sight', 'barrel', 'grip'];

// ───────────── Cuenta por token ─────────────
// -> { id, username, level, xp } | null
export function getAccountByToken(db, token, now = Date.now()) {
  const id = sessionAccountId(db, token, now);
  if (id == null) return null;
  const row = db.prepare(`SELECT a.id, a.username, p.level, p.xp FROM accounts a
    JOIN profiles p ON p.account_id = a.id WHERE a.id = ?`).get(id);
  return row ? { id: row.id, username: row.username, level: row.level, xp: row.xp } : null;
}

// ───────────── Perfil ─────────────
export function getProfile(db, accountId) {
  const a = db.prepare('SELECT id, username, created_at, last_login FROM accounts WHERE id = ?').get(accountId);
  const p = db.prepare('SELECT * FROM profiles WHERE account_id = ?').get(accountId);
  if (!a || !p) return null;
  const lv = levelFromXp(p.xp);
  const classes = db.prepare('SELECT class_id, xp, kills, deaths, seconds FROM class_stats WHERE account_id = ? ORDER BY seconds DESC').all(accountId)
    .map((c) => ({ class_id: c.class_id, name: CLASSES[c.class_id]?.name || c.class_id, xp: c.xp, kills: c.kills, deaths: c.deaths, seconds: c.seconds }));
  const weapons = db.prepare('SELECT weapon_id, kills, headshots, shots, hits, seconds FROM weapon_stats WHERE account_id = ? ORDER BY kills DESC').all(accountId)
    .map((w) => ({ ...w, name: WEAPONS[w.weapon_id]?.name || w.weapon_id, accuracy: w.shots ? +(w.hits / w.shots).toFixed(3) : 0 }));
  const recent = db.prepare(`SELECT id, map_id, mode_id, kills, deaths, score, xp_gained, win, ended_at FROM match_history
    WHERE account_id = ? ORDER BY ended_at DESC, id DESC LIMIT 10`).all(accountId).map((m) => ({ ...m, win: !!m.win }));
  return {
    id: a.id, username: a.username, created_at: a.created_at, last_login: a.last_login,
    xp: p.xp, level: lv.level, max_level: MAX_LEVEL,
    rank: rankName(lv.level), rank_index: rankIndex(lv.level),
    xp_into_level: lv.xpIntoLevel, xp_to_next: lv.xpToNext,
    xp_level_floor: xpForLevel(lv.level), xp_next_level: lv.level >= MAX_LEVEL ? null : xpForLevel(lv.level + 1),
    next_unlocks: lv.level >= MAX_LEVEL ? [] : unlocksAtLevel(lv.level + 1),
    kills: p.kills, deaths: p.deaths, headshots: p.headshots, matches: p.matches, wins: p.wins,
    score: p.score, play_seconds: p.play_seconds, credits: p.credits,
    kd: p.deaths ? +(p.kills / p.deaths).toFixed(2) : p.kills,
    classes, weapons, recent_matches: recent,
  };
}

// ───────────── Desbloqueos ─────────────
// accountId null = invitado (kit inicial, o todo con GUEST_UNLOCK_ALL=1)
// -> {level, weapons:Set, sights:Set, barrels:Set, grips:Set, vehicles:Set}
// Incluye `mastery` {weaponId: nivel 1-10} (solo cuentas): sus accesorios se validan en shared/progression.js
export function getUnlocked(db, accountId) {
  if (accountId == null) {
    return unlockedForLevel(process.env.GUEST_UNLOCK_ALL === '1' ? MAX_LEVEL : 1);
  }
  const row = db.prepare('SELECT level FROM profiles WHERE account_id = ?').get(accountId);
  const u = unlockedForLevel(row ? row.level : 1);
  u.mastery = getMasteryLevels(db, accountId);
  return u;
}

function getMasteryLevels(db, accountId) {
  const out = {};
  for (const r of db.prepare('SELECT weapon_id, kills, headshots FROM weapon_stats WHERE account_id = ?').all(accountId)) {
    if (WEAPONS[r.weapon_id]) out[r.weapon_id] = weaponMasteryLevel(r);
  }
  return out;
}

// ───────────── Maestría ─────────────
// -> { weapons: [{weaponId,name,kills,headshots,shots,hits,seconds,accuracy,points,level,maxLevel,nextAt,unlocks[]}], vehicles: [{vehicleId,name,kills,seconds,damage,xp,level,maxLevel,nextAt}] }
export function getMastery(db, accountId) {
  const rows = new Map(db.prepare('SELECT weapon_id, kills, headshots, shots, hits, seconds FROM weapon_stats WHERE account_id = ?').all(accountId).map((r) => [r.weapon_id, r]));
  const weapons = [];
  for (const [id, W] of Object.entries(WEAPONS)) {
    const r = rows.get(id) || { kills: 0, headshots: 0, shots: 0, hits: 0, seconds: 0 };
    const level = weaponMasteryLevel(r);
    weapons.push({
      weaponId: id, name: W.name, kills: r.kills, headshots: r.headshots, shots: r.shots, hits: r.hits, seconds: r.seconds,
      accuracy: r.shots ? +(r.hits / r.shots).toFixed(3) : 0,
      points: weaponMasteryPoints(r), level, maxLevel: MASTERY_MAX, nextAt: masteryNextAt(level),
      unlocks: masteryRewardsFor(id).map((u) => ({ ...u, unlocked: level >= u.level })),
    });
  }
  const vrows = new Map(db.prepare('SELECT vehicle_id, kills, seconds, damage, xp FROM vehicle_stats WHERE account_id = ?').all(accountId).map((r) => [r.vehicle_id, r]));
  const vehicles = Object.entries(VEHICLES).map(([id, V]) => {
    const r = vrows.get(id) || { kills: 0, seconds: 0, damage: 0, xp: 0 };
    const level = vehicleMasteryLevel(r.xp);
    return { vehicleId: id, name: V.name, kills: r.kills, seconds: r.seconds, damage: r.damage, xp: r.xp, level, maxLevel: MASTERY_MAX, nextAt: vehicleNextAt(level) };
  });
  return { weapons, vehicles };
}

// ───────────── Loadouts ─────────────
const defaultLoadout = (unlocked, classId) => restrictLoadout(unlocked, { cls: classId });

// -> { assault: {cls,pri,sec,sight,barrel,grip}, engineer: {...}, support, recon } (siempre las 4 clases)
export function getLoadouts(db, accountId) {
  const unlocked = getUnlocked(db, accountId);
  const out = {};
  for (const classId of Object.keys(CLASSES)) out[classId] = defaultLoadout(unlocked, classId);
  if (accountId == null) return out;
  const rows = db.prepare('SELECT class_id, pri, sec, sight, barrel, grip FROM loadouts WHERE account_id = ?').all(accountId);
  for (const r of rows) {
    if (!CLASSES[r.class_id]) continue;
    out[r.class_id] = restrictLoadout(unlocked, { cls: r.class_id, pri: r.pri, sec: r.sec, sight: r.sight, barrel: r.barrel, grip: r.grip }) || out[r.class_id];
  }
  return out;
}

// Valida estrictamente y guarda. Lanza AppError(400) si no es válido, AppError(403) si hay objetos bloqueados.
export function saveLoadout(db, accountId, classId, loadout) {
  if (!CLASSES[classId]) throw new AppError(404, 'Clase desconocida');
  if (!loadout || typeof loadout !== 'object') throw new AppError(400, 'Loadout inválido');
  const asked = { ...loadout, cls: classId };
  const v = validLoadout(asked);
  for (const f of LOADOUT_FIELDS) {
    if (asked[f] !== undefined && asked[f] !== v[f]) {
      throw new AppError(400, `Loadout inválido: '${f}' no admite el valor '${String(asked[f]).slice(0, 24)}' para la clase ${CLASSES[classId].name}`);
    }
  }
  const problems = loadoutProblems(getUnlocked(db, accountId), v);
  if (problems.length) {
    throw new AppError(403, `Loadout bloqueado: ${problems.map((p) => p.message).join('; ')}`, { locked: problems });
  }
  db.prepare(`INSERT INTO loadouts (account_id, class_id, pri, sec, sight, barrel, grip) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(account_id, class_id) DO UPDATE SET pri=excluded.pri, sec=excluded.sec, sight=excluded.sight, barrel=excluded.barrel, grip=excluded.grip`)
    .run(accountId, classId, v.pri, v.sec, v.sight, v.barrel, v.grip);
  return v;
}

// ───────────── Partidas ─────────────
const int = (x, max = 1e9) => Math.max(0, Math.min(max, Math.floor(Number(x) || 0)));

// Registra el resultado de una partida (transacción). -> {xpGained, creditsGained, xp, level, prevLevel, levelUp, newUnlocks, rank, credits}
export function recordMatch(db, accountId, m = {}, now = Date.now()) {
  const kills = int(m.kills, 1000), deaths = int(m.deaths, 1000), score = int(m.score, 1e6);
  const headshots = Math.min(int(m.headshots, 1000), kills);
  const seconds = int(m.seconds, 6 * 3600);
  const win = !!m.win;
  const mapId = m.mapId == null ? null : String(m.mapId).slice(0, 32);
  const modeId = m.modeId == null ? null : String(m.modeId).slice(0, 32);

  return transaction(db, () => {
    const p = db.prepare('SELECT xp, level, credits FROM profiles WHERE account_id = ?').get(accountId);
    if (!p) throw new AppError(404, 'Cuenta no encontrada');
    const xpGained = matchXp({ score, win, seconds });
    const creditsGained = matchCredits({ xpGained, kills, win });
    const xp = p.xp + xpGained;
    const level = levelFromXp(xp).level;
    const prevLevel = p.level;

    db.prepare(`UPDATE profiles SET xp = ?, level = ?, kills = kills + ?, deaths = deaths + ?, headshots = headshots + ?,
      matches = matches + 1, wins = wins + ?, score = score + ?, play_seconds = play_seconds + ?, credits = credits + ? WHERE account_id = ?`)
      .run(xp, level, kills, deaths, headshots, win ? 1 : 0, score, seconds, creditsGained, accountId);

    db.prepare('INSERT INTO match_history (account_id, map_id, mode_id, kills, deaths, score, xp_gained, win, ended_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(accountId, mapId, modeId, kills, deaths, score, xpGained, win ? 1 : 0, now);

    // estadísticas por clase: segundos reales; XP repartido en proporción; kills/muertes explícitos (classStats) o a la clase más jugada
    const classSeconds = {};
    for (const [c, s] of Object.entries(m.classSeconds || {})) if (CLASSES[c] && int(s, 6 * 3600) > 0) classSeconds[c] = int(s, 6 * 3600);
    const classStats = {};
    for (const [c, s] of Object.entries(m.classStats || {})) if (CLASSES[c] && s) classStats[c] = { kills: int(s.kills, 1000), deaths: int(s.deaths, 1000) };
    const totalCs = Object.values(classSeconds).reduce((a, b) => a + b, 0);
    const mainClass = Object.entries(classSeconds).sort((a, b) => b[1] - a[1])[0]?.[0];
    const upClass = db.prepare(`INSERT INTO class_stats (account_id, class_id, xp, kills, deaths, seconds) VALUES (?,?,?,?,?,?)
      ON CONFLICT(account_id, class_id) DO UPDATE SET xp = xp + excluded.xp, kills = kills + excluded.kills, deaths = deaths + excluded.deaths, seconds = seconds + excluded.seconds`);
    const classIds = new Set([...Object.keys(classSeconds), ...Object.keys(classStats)]);
    for (const c of classIds) {
      const cxp = totalCs ? Math.round(xpGained * (classSeconds[c] || 0) / totalCs) : 0;
      const ck = classStats[c] ? classStats[c].kills : (Object.keys(classStats).length ? 0 : (c === mainClass ? kills : 0));
      const cd = classStats[c] ? classStats[c].deaths : (Object.keys(classStats).length ? 0 : (c === mainClass ? deaths : 0));
      upClass.run(accountId, c, cxp, ck, cd, classSeconds[c] || 0);
    }

    // estadísticas por arma
    const ws = {};
    const slot = (id) => (ws[id] ||= { kills: 0, headshots: 0, shots: 0, hits: 0, seconds: 0 });
    for (const [id, n] of Object.entries(m.weaponKills || {})) if (WEAPONS[id]) slot(id).kills += int(n, 1000);
    for (const [id, s] of Object.entries(m.weaponStats || {})) {
      if (!WEAPONS[id] || !s) continue;
      const w = slot(id);
      if (!(m.weaponKills && id in m.weaponKills)) w.kills += int(s.kills, 1000);
      w.headshots += int(s.headshots, 1000); w.shots += int(s.shots, 1e6); w.hits += int(s.hits, 1e6); w.seconds += int(s.seconds, 6 * 3600);
    }
    const upW = db.prepare(`INSERT INTO weapon_stats (account_id, weapon_id, kills, headshots, shots, hits, seconds) VALUES (?,?,?,?,?,?,?)
      ON CONFLICT(account_id, weapon_id) DO UPDATE SET kills = kills + excluded.kills, headshots = headshots + excluded.headshots,
      shots = shots + excluded.shots, hits = hits + excluded.hits, seconds = seconds + excluded.seconds`);
    const masteryBefore = {};
    for (const id of Object.keys(ws)) {
      const b = db.prepare('SELECT kills, headshots FROM weapon_stats WHERE account_id = ? AND weapon_id = ?').get(accountId, id);
      masteryBefore[id] = weaponMasteryLevel(b || {});
    }
    for (const [id, w] of Object.entries(ws)) upW.run(accountId, id, w.kills, w.headshots, w.shots, w.hits, w.seconds);
    const masteryUps = [];
    for (const id of Object.keys(ws)) {
      const a = db.prepare('SELECT kills, headshots FROM weapon_stats WHERE account_id = ? AND weapon_id = ?').get(accountId, id);
      const lv = weaponMasteryLevel(a);
      if (lv > masteryBefore[id]) {
        masteryUps.push({ weaponId: id, name: WEAPONS[id].name, from: masteryBefore[id], to: lv,
          unlocks: masteryRewardsFor(id).filter((r) => r.level > masteryBefore[id] && r.level <= lv) });
      }
    }

    // estadísticas por vehículo (el XP de vehículo siempre se calcula aquí, nunca viene del cliente)
    const upV = db.prepare(`INSERT INTO vehicle_stats (account_id, vehicle_id, kills, seconds, damage, xp) VALUES (?,?,?,?,?,?)
      ON CONFLICT(account_id, vehicle_id) DO UPDATE SET kills = kills + excluded.kills, seconds = seconds + excluded.seconds,
      damage = damage + excluded.damage, xp = xp + excluded.xp`);
    for (const [id, s] of Object.entries(m.vehicleStats || {})) {
      if (!VEHICLES[id] || !s) continue;
      const vs = { kills: int(s.kills, 1000), seconds: int(s.seconds, 6 * 3600), damage: int(s.damage, 1e6) };
      if (!vs.kills && !vs.seconds && !vs.damage) continue;
      upV.run(accountId, id, vs.kills, vs.seconds, vs.damage, vehicleXp(vs));
    }

    // nuevos desbloqueos
    const newUnlocks = level > prevLevel ? unlocksBetween(prevLevel, level).map(({ kind, id, name }) => ({ kind, id, name })) : [];
    const insU = db.prepare('INSERT OR IGNORE INTO unlocks (account_id, kind, item_id, unlocked_at) VALUES (?,?,?,?)');
    for (const u of newUnlocks) insU.run(accountId, u.kind, u.id, now);

    return {
      xpGained, creditsGained, xp, level, prevLevel, levelUp: level > prevLevel, newUnlocks,
      rank: rankName(level), credits: p.credits + creditsGained, masteryUps,
    };
  });
}

// ───────────── Jugadores (público) ─────────────
// Lista paginada de todas las cuentas. Nunca expone correo ni hashes.
export function listPlayers(db, { q = '', by = 'xp', limit = 24, offset = 0 } = {}) {
  const col = LB[by] || LB.xp;
  limit = Math.max(1, Math.min(100, Math.floor(Number(limit)) || 24));
  offset = Math.max(0, Math.floor(Number(offset)) || 0);
  const like = `%${String(q || '').replace(/[%_\\]/g, (c) => '\\' + c).slice(0, 16)}%`;
  const where = q ? "WHERE a.username LIKE ? ESCAPE '\\'" : '';
  const args = q ? [like] : [];
  const total = db.prepare(`SELECT COUNT(*) AS n FROM accounts a ${where}`).get(...args).n;
  const rows = db.prepare(`SELECT a.username, a.created_at, p.level, p.xp, p.kills, p.deaths, p.headshots, p.score, p.wins, p.matches, p.play_seconds
    FROM accounts a JOIN profiles p ON p.account_id = a.id ${where}
    ORDER BY ${col} DESC, a.id ASC LIMIT ? OFFSET ?`).all(...args, limit, offset);
  return {
    total, offset, limit,
    players: rows.map((r, i) => ({
      position: offset + i + 1, username: r.username, level: r.level, rank: rankName(r.level), xp: r.xp,
      kills: r.kills, deaths: r.deaths, kd: r.deaths ? +(r.kills / r.deaths).toFixed(2) : r.kills,
      headshots: r.headshots, score: r.score, wins: r.wins, matches: r.matches, play_seconds: r.play_seconds, created_at: r.created_at,
    })),
  };
}

// Perfil público por nombre de usuario (sin correo ni datos privados)
export function getPublicProfile(db, username) {
  if (typeof username !== 'string' || username.length > 16) return null;
  const a = db.prepare('SELECT id FROM accounts WHERE username = ?').get(username);
  if (!a) return null;
  const p = getProfile(db, a.id);
  if (!p) return null;
  const pos = db.prepare('SELECT COUNT(*) + 1 AS n FROM profiles WHERE xp > ?').get(p.xp).n;
  const { id, last_login, credits, ...pub } = p;
  return { ...pub, position: pos };
}

// ───────────── Clasificación ─────────────
export function getLeaderboard(db, by = 'xp', limit = 20) {
  const col = LB[by] || LB.xp;
  limit = Math.max(1, Math.min(100, Math.floor(Number(limit)) || 20));
  return db.prepare(`SELECT a.username, p.level, p.xp, p.kills, p.deaths, p.score, p.wins, p.matches
    FROM profiles p JOIN accounts a ON a.id = p.account_id
    ORDER BY ${col} DESC, a.id ASC LIMIT ?`).all(limit)
    .map((r, i) => ({ position: i + 1, username: r.username, level: r.level, rank: rankName(r.level), xp: r.xp, kills: r.kills, deaths: r.deaths, score: r.score, wins: r.wins, matches: r.matches }));
}

// Enlaza las funciones a una DB: const store = bindStore(db); store.getUnlocked(id) …
export function bindStore(db) {
  return {
    getAccountByToken: (token) => getAccountByToken(db, token),
    getProfile: (id) => getProfile(db, id),
    getUnlocked: (id) => getUnlocked(db, id),
    getLoadouts: (id) => getLoadouts(db, id),
    saveLoadout: (id, classId, lo) => saveLoadout(db, id, classId, lo),
    recordMatch: (id, m) => recordMatch(db, id, m),
    getMastery: (id) => getMastery(db, id),
    getLeaderboard: (by, limit) => getLeaderboard(db, by, limit),
  };
}
