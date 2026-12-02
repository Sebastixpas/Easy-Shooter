// Lógica autoritativa de la partida: Dominación con 3 banderas, tickets, vehículos, proyectiles y bots.
import { performance } from 'node:perf_hooks';
import {
  createWorld, activateWorld, terrainHeight, collideCircle, raycast, rayPlayer, rayVehicle, insideBox,
} from '../shared/world.js';
import {
  PL, RESPAWN_TIME, SPAWN_PROTECT, ROUND_END_TIME, TICK_RATE, SNAP_RATE,
} from '../shared/constants.js';
import { getMapDef } from '../shared/maps.js';
import { getMode } from '../shared/modes.js';
import { levelFromXp, rankName, restrictLoadout } from '../shared/progression.js';
import { getAccountByToken, getUnlocked, recordMatch, getProfile } from './db/index.js';
import {
  WEAPONS, CLASSES, VEHICLES, PROJ, GADGETS, attachMods, damageAt, validLoadout,
} from '../shared/weapons.js';
import { createBot, updateBot } from './bots.js';

const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const fin = (v) => typeof v === 'number' && Number.isFinite(v);
const vec3 = (a) => Array.isArray(a) && a.length === 3 && a.every(fin);
const now = () => performance.now() / 1000;

const VEHICLE_PLAN = { none: 'none', light: 'std', heavy: 'heavy' };
const ids = (set) => [...set];
function unlockedMsg(u) {
  return { level: u.level, weapons: ids(u.weapons), sights: ids(u.sights), barrels: ids(u.barrels), grips: ids(u.grips), vehicles: ids(u.vehicles) };
}
function allUnlocked() {
  return null; // null = sin restricciones (bots)
}

// Una sala (partida). opts: { id, name, db, rotation:[{map,mode}], botsPerTeam, botSkill, maxHumans }
export class Game {
  constructor(opts = {}) {
    this.id = opts.id || 'sala';
    this.name = opts.name || 'Sala';
    this.db = opts.db || null;
    this.rotation = opts.rotation?.length ? opts.rotation : [{ map: 'colinas', mode: 'conquest_small' }];
    this.rotIdx = Math.min(this.rotation.length - 1, Math.max(0, opts.startIndex || 0));
    this.botsOverride = opts.botsPerTeam;
    this.botSkill = opts.botSkill ?? 0.8;
    this.maxHumansOverride = opts.maxHumans;
    this.players = new Map();
    this.clients = new Set();
    this.nextId = 1;
    this.projectiles = [];
    this.nextProj = 1;
    this.events = [];
    this.roundOver = false;
    this.winner = -1;
    this.roundRestartAt = 0;
    this.roundStart = now();
    this.idle = true;
    this.loadWorld(this.rotation[this.rotIdx]);
    this.last = now();
    this.timers = [
      setInterval(() => this.tick(), 1000 / TICK_RATE),
      setInterval(() => this.sendSnapshots(), 1000 / SNAP_RATE),
      setInterval(() => this.sendRoster(), 1000),
    ];
  }

  // Carga (o recarga) mapa + modo. Reinicia banderas, vehículos y tickets.
  loadWorld(entry) {
    this.mapDef = getMapDef(entry.map);
    this.mode = getMode(entry.mode);
    this.world = createWorld(entry.map, this.mode.layout, VEHICLE_PLAN[this.mode.vehicles] || 'none');
    activateWorld(this.world);
    this.map = this.world;
    this.vehicles = this.world.vehicleSpawns.map((sp, i) => this.makeVehicle(i + 1, sp));
    this.flags = this.mode.flags ? this.world.flags.map((f) => ({ ...f, owner: -1, v: 0 })) : [];
    this.tickets = [this.mode.tickets, this.mode.tickets];
    this.projectiles = [];
  }
  get botsPerTeam() { return this.botsOverride ?? this.mode.bots; }
  get maxHumans() { return this.maxHumansOverride ?? this.mode.maxHumans; }
  mapInfo() {
    return { id: this.mapDef.id, name: this.mapDef.name, layout: this.mode.layout, vehiclePlan: this.world.vehiclePlan, limit: this.world.limit, style: this.mapDef.style };
  }
  modeInfo() { return { id: this.mode.id, name: this.mode.name, flags: this.mode.flags, tickets: this.mode.tickets }; }
  nextEntry() { return this.rotation[(this.rotIdx + 1) % this.rotation.length]; }
  destroy() { for (const t of this.timers) clearInterval(t); }

  // ------------------------------------------------------------ util
  status() {
    return {
      id: this.id, name: this.name,
      map: { id: this.mapDef.id, name: this.mapDef.name }, mode: { id: this.mode.id, name: this.mode.name },
      humans: this.humanCount(), maxHumans: this.maxHumans,
      bots: [...this.players.values()].filter((p) => p.bot).length,
      tickets: this.tickets.map(Math.ceil), ticketMax: this.mode.tickets,
      roundOver: this.roundOver, next: { map: getMapDef(this.nextEntry().map).name, mode: getMode(this.nextEntry().mode).name },
      flags: this.flags.map((f) => ({ id: f.id, owner: f.owner })),
    };
  }
  full() { return this.humanCount() >= this.maxHumans; }
  humanCount() { let n = 0; for (const p of this.players.values()) if (!p.bot) n++; return n; }
  send(p, obj) {
    if (p && p.ws && p.ws.readyState === 1) p.ws.send(JSON.stringify(obj));
  }
  ev(e) { this.events.push(e); }
  vehById(id) { return this.vehicles.find((v) => v.id === id); }

  makeVehicle(id, s) {
    const def = VEHICLES[s.type];
    return {
      id, type: s.type, spawn: s, team: s.team,
      x: s.x, y: terrainHeight(s.x, s.z), z: s.z, yaw: s.yaw, pitch: 0, roll: 0,
      ty: 0, gp: 0, my: s.yaw, mp: 0, hp: def.hp, seats: [null, null], speed: 0,
      destroyed: false, respawnAt: 0, lastDmg: 0, cannonReady: 0, lastVst: 0,
    };
  }
  resetVehicle(v) {
    const s = v.spawn;
    Object.assign(v, {
      team: s.team, x: s.x, y: terrainHeight(s.x, s.z), z: s.z, yaw: s.yaw, pitch: 0, roll: 0,
      ty: 0, gp: 0, my: s.yaw, mp: 0, hp: VEHICLES[v.type].hp, speed: 0, destroyed: false, lastDmg: 0,
    });
    for (let i = 0; i < v.seats.length; i++) {
      const p = this.players.get(v.seats[i]);
      if (p) p.vehicle = null;
      v.seats[i] = null;
    }
  }

  newPlayer(name, team, bot) {
    const p = {
      id: this.nextId++, name, team, bot, ws: null, joined: true,
      alive: false, hp: 0, x: this.world.bases[team].x, y: 0, z: this.world.bases[team].z, yaw: this.world.bases[team].yaw, pitch: 0,
      crouch: false, sprint: false, weapon: 'none', cls: 'assault', loadout: null,
      kills: 0, deaths: 0, score: 0, deadUntil: 0, lastDmg: 0, protUntil: 0, sq: 0, lastSt: 0,
      lastShot: {}, grenades: 2, rockets: 0, lastGren: 0, lastRpg: 0, gadgetReady: 0,
      beacon: null, vehicle: null, spottedUntil: 0, brain: null,
      account: null, unlocked: null, rs: now(), headshots: 0, weaponKills: {}, classSec: {}, recorded: false,
    };
    p.y = terrainHeight(p.x, p.z);
    this.players.set(p.id, p);
    return p;
  }

  // ------------------------------------------------------------ conexión
  addClient(ws) {
    const client = { ws, player: null };
    this.clients.add(client);
    return client;
  }
  removeClient(client) {
    this.clients.delete(client);
    const p = client.player;
    if (!p) return;
    activateWorld(this.world);
    this.leaveVehicle(p, false);
    this.finishAccount(p, false);
    this.players.delete(p.id);
    this.ev({ e: 'msg', m: `${p.name} salió de la partida` });
  }

  teamHumans() {
    const n = [0, 0];
    for (const p of this.players.values()) if (!p.bot) n[p.team]++;
    return n;
  }

  balanceBots() {
    const humans = this.teamHumans();
    for (let t = 0; t < 2; t++) {
      const want = Math.max(0, this.botsPerTeam - humans[t]);
      const bots = [...this.players.values()].filter((p) => p.bot && p.team === t);
      if (bots.length < want) {
        createBot(this, t);
      } else if (bots.length > want) {
        const victim = bots.find((b) => !b.alive) || bots[0];
        this.leaveVehicle(victim, false);
        this.players.delete(victim.id);
      }
    }
  }

  onMessage(client, m) {
    const p = client.player;
    activateWorld(this.world);
    if (m.t === 'join') {
      if (p) return;
      let account = null;
      if (this.db && typeof m.token === 'string' && m.token.length <= 128) {
        try { account = getAccountByToken(this.db, m.token); } catch { account = null; }
      }
      if (account) {
        for (const o of this.players.values()) {
          if (o.account && o.account.id === account.id) { this.send({ ws: client.ws }, { t: 'dup' }); return; }
        }
      }
      const name = account ? account.username : (String(m.name || 'Soldado').replace(/[<>&"]/g, '').trim().slice(0, 16) || 'Soldado');
      const h = this.teamHumans();
      const team = h[0] < h[1] ? 0 : h[1] < h[0] ? 1 : (Math.random() < 0.5 ? 0 : 1);
      if (this.idle) this.wake();
      const np = this.newPlayer(name, team, false);
      np.ws = client.ws;
      np.deadUntil = now();
      np.account = account;
      np.unlocked = this.db ? getUnlocked(this.db, account ? account.id : null) : null;
      client.player = np;
      this.send(np, this.welcomeMsg(np));
      this.ev({ e: 'msg', m: `${name} se unió a ${team === 0 ? 'EE.UU.' : 'RUSIA'}` });
      this.sendRoster();
      return;
    }
    if (!p) return;
    switch (m.t) {
      case 'deploy': return this.onDeploy(p, m);
      case 'st': return this.onState(p, m);
      case 'vst': return this.onVehicleState(p, m);
      case 'shot': return this.onShot(p, m);
      case 'proj': return this.onProj(p, m);
      case 'enter': return this.onEnter(p);
      case 'exit': return this.leaveVehicle(p, true);
      case 'seat': return this.onSeat(p);
      case 'gadget': return this.onGadget(p);
      case 'suicide': if (p.alive) this.kill(p, p, 'suicide', false); return;
      case 'team': return this.onTeamSwitch(p);
      case 'ping': return this.send(p, { t: 'pong', c: m.c });
      case 'chat': {
        const txt = String(m.m || '').replace(/[<>&]/g, '').slice(0, 100);
        if (txt) this.ev({ e: 'chat', s: p.id, m: txt });
        return;
      }
    }
  }

  accountInfo(p) {
    if (!p.account || !this.db) return null;
    let prof = null;
    try { prof = getProfile(this.db, p.account.id); } catch { prof = null; }
    if (!prof) return null;
    return { username: prof.username, level: prof.level, xp: prof.xp, xpIntoLevel: prof.xp_into_level, xpToNext: prof.xp_to_next, rank: prof.rank, credits: prof.credits };
  }
  welcomeMsg(p) {
    return {
      t: 'welcome', id: p.id, team: p.team, tickets: this.tickets[p.team], ticketMax: this.mode.tickets,
      map: this.mapInfo(), mode: this.modeInfo(), room: { id: this.id, name: this.name },
      account: this.accountInfo(p), unlocked: p.unlocked ? unlockedMsg(p.unlocked) : null,
    };
  }
  // Sala vacía: sin bots ni simulación. Al llegar el primer humano se arranca en un mapa de la rotación.
  goIdle() {
    this.idle = true;
    for (const p of [...this.players.values()]) if (p.bot) this.players.delete(p.id);
    this.projectiles = [];
    this.events = [];
  }
  wake() {
    this.idle = false;
    this.rotIdx = Math.floor(Math.random() * this.rotation.length);
    this.loadWorld(this.rotation[this.rotIdx]);
    this.roundOver = false; this.winner = -1; this.roundStart = now(); this.last = now();
  }

  onTeamSwitch(p) {
    if (p.alive) return;
    const h = this.teamHumans();
    const other = 1 - p.team;
    if (h[other] > h[p.team]) return this.send(p, { t: 'msg', m: 'Ese equipo ya tiene más jugadores' });
    p.team = other; p.beacon = null;
    this.send(p, { t: 'teamset', team: other });
    this.sendRoster();
  }

  // ------------------------------------------------------------ despliegue
  spawnPoint(team, where, p) {
    let base = null;
    const f = this.flags.find((fl) => fl.id === where);
    if (f && f.owner === team) base = { x: f.x, z: f.z, r: 9, yaw: null };
    if (where === 'beacon' && p && p.beacon) base = { x: p.beacon.x, z: p.beacon.z, r: 1.5, yaw: null };
    if (!base) {
      const B = this.world.bases[team];
      base = { x: B.x, z: B.z + (team === 0 ? 8 : -8), r: 13, yaw: B.yaw };
    }
    let x = base.x, z = base.z, found = false;
    for (let i = 0; i < 20; i++) {
      const a = Math.random() * Math.PI * 2, rad = base.r * Math.sqrt(Math.random());
      const cx = base.x + Math.cos(a) * rad, cz = base.z + Math.sin(a) * rad;
      if (!insideBox(cx, cz, terrainHeight(cx, cz), 0.6)) { x = cx; z = cz; found = true; break; }
    }
    // Ningún punto libre en el radio: buscar en anillos crecientes (nunca aparecer dentro de un edificio)
    for (let rad = base.r + 2; !found && rad <= base.r + 40; rad += 3) {
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2 + rad;
        const cx = base.x + Math.cos(a) * rad, cz = base.z + Math.sin(a) * rad;
        if (!insideBox(cx, cz, terrainHeight(cx, cz), 0.6)) { x = cx; z = cz; found = true; break; }
      }
    }
    // Mirar hacia la bandera enemiga más cercana o hacia el centro
    let yaw = base.yaw;
    if (yaw === null) {
      const targets = this.flags.filter((fl) => fl.owner !== team);
      const tgt = targets.length ? targets.reduce((a, b) => (Math.hypot(a.x - x, a.z - z) < Math.hypot(b.x - x, b.z - z) ? a : b)) : { x: 0, z: 0 };
      yaw = Math.atan2(-(tgt.x - x), -(tgt.z - z));
      if (!Number.isFinite(yaw)) yaw = this.world.bases[team].yaw;
    }
    return { x, y: terrainHeight(x, z), z, yaw };
  }

  onDeploy(p, m) {
    const t = now();
    if (p.alive || t < p.deadUntil - 0.2 || this.roundOver) return;
    const raw = { cls: m.cls, pri: m.pri, sec: m.sec, sight: m.sight, barrel: m.barrel, grip: m.grip };
    const lo = p.unlocked ? restrictLoadout(p.unlocked, raw) : validLoadout(raw);
    if (!lo) return;
    p.loadout = lo; p.cls = lo.cls;
    p.alive = true; p.hp = PL.maxHp; p.lastDmg = 0; p.protUntil = t + SPAWN_PROTECT;
    p.weapon = lo.pri; p.grenades = 2; p.rockets = lo.cls === 'engineer' ? WEAPONS.rpg.mag + WEAPONS.rpg.reserve : 0;
    p.sq++; p.lastSt = t; p.crouch = false; p.sprint = false;
    const sp = String(m.sp || 'base');
    let veh = null;
    if (sp.startsWith('v:')) {
      const v = this.vehById(Number(sp.slice(2)));
      if (v && !v.destroyed && v.team === p.team) {
        const seat = v.seats.findIndex((s, i) => s === null && this.canSeat(p, v, i));
        if (seat >= 0) veh = { v, seat };
      }
    }
    if (veh) {
      const { v, seat } = veh;
      v.seats[seat] = p.id; p.vehicle = { id: v.id, seat };
      p.x = v.x; p.y = v.y + 1; p.z = v.z; p.yaw = v.yaw;
      if (seat === 0) v.lastVst = t;
      this.send(p, { t: 'spawn', p: [p.x, p.y, p.z], yaw: v.yaw, sq: p.sq, lo, veh: { id: v.id, seat } });
    } else {
      const s = this.spawnPoint(p.team, sp, p);
      p.x = s.x; p.y = s.y; p.z = s.z; p.yaw = s.yaw; p.pitch = 0;
      this.send(p, { t: 'spawn', p: [r2(s.x), r2(s.y), r2(s.z)], yaw: r3(s.yaw), sq: p.sq, lo });
    }
  }

  // ------------------------------------------------------------ estado de cliente
  onState(p, m) {
    if (!p.alive || m.sq !== p.sq) return;
    const t = now();
    if (fin(m.yaw)) p.yaw = m.yaw;
    if (fin(m.pitch)) p.pitch = clamp(m.pitch, -1.5, 1.5);
    if (p.vehicle) {
      const v = this.vehById(p.vehicle.id);
      if (v && p.vehicle.seat === 1) { v.my = p.yaw; v.mp = p.pitch; }
      p.lastSt = t;
      return;
    }
    if (!vec3(m.p)) return;
    const [x, y, z] = m.p;
    const dt = clamp(t - p.lastSt, 0.03, 1.5);
    const hd = Math.hypot(x - p.x, z - p.z);
    if (hd > 9.5 * dt + 2.2) {
      this.send(p, { t: 'corr', p: [r2(p.x), r2(p.y), r2(p.z)], sq: p.sq });
      p.lastSt = t;
      return;
    }
    p.x = clamp(x, -this.world.limit - 1, this.world.limit + 1);
    p.z = clamp(z, -this.world.limit - 1, this.world.limit + 1);
    p.y = clamp(y, terrainHeight(p.x, p.z) - 1, terrainHeight(p.x, p.z) + 40);
    p.crouch = !!m.cr; p.sprint = !!m.sp;
    const lo = p.loadout;
    if (lo && [lo.pri, lo.sec, p.cls === 'engineer' ? 'rpg' : null].includes(m.w)) p.weapon = m.w;
    p.lastSt = t;
  }

  onVehicleState(p, m) {
    if (!p.alive || !p.vehicle || p.vehicle.seat !== 0 || m.sq !== p.sq) return;
    const v = this.vehById(p.vehicle.id);
    if (!v || v.destroyed || v.id !== m.id || !vec3(m.p)) return;
    const def = VEHICLES[v.type];
    const t = now();
    const dt = clamp(t - v.lastVst, 0.03, 1.5);
    const [x, y, z] = m.p;
    const hd = Math.hypot(x - v.x, z - v.z);
    v.lastVst = t;
    if (hd > def.maxSpeed * 1.4 * dt + 3) {
      this.send(p, { t: 'vcorr', id: v.id, p: [r2(v.x), r2(v.y), r2(v.z)], yaw: v.yaw });
      return;
    }
    v.x = clamp(x, -this.world.limit, this.world.limit); v.z = clamp(z, -this.world.limit, this.world.limit);
    v.y = clamp(y, terrainHeight(v.x, v.z) - 1, terrainHeight(v.x, v.z) + 3);
    for (const k of ['yaw', 'pitch', 'roll', 'ty', 'gp']) if (fin(m[k])) v[k] = m[k];
    v.speed = fin(m.spd) ? clamp(m.spd, -def.reverse - 1, def.maxSpeed + 1) : 0;
    p.yaw = v.yaw;
  }

  // ------------------------------------------------------------ disparos
  onShot(p, m) {
    if (!p.alive || this.roundOver) return;
    const t = now();
    const wid = m.w;
    const w = WEAPONS[wid];
    if (!w || w.proj) return;
    const lo = p.loadout;
    let allowed;
    if (p.vehicle) allowed = wid === 'vmg' && p.vehicle.seat === 1;
    else allowed = lo && (wid === lo.pri || wid === lo.sec);
    if (!allowed || !vec3(m.o)) return;
    const minI = (60 / w.rpm) * 0.7;
    if (t - (p.lastShot[wid] || 0) < minI) return;
    p.lastShot[wid] = t;
    const [ox, oy, oz] = m.o;
    const range = p.vehicle ? 8 : 4;
    if (Math.hypot(ox - p.x, oy - (p.y + 1.4), oz - p.z) > range) return;
    const mods = p.vehicle ? {} : attachMods(lo);
    if (!mods.silent) p.spottedUntil = t + 3;
    p.protUntil = 0;
    const pellets = w.pellets || 1;
    const ends = Array.isArray(m.en) ? m.en.filter(vec3).slice(0, pellets).map((e) => e.map(r2)) : [];
    this.ev({ e: 'sh', s: p.id, w: wid, o: m.o.map(r2), en: ends, sl: mods.silent ? 1 : 0 });

    if (!Array.isArray(m.hits)) return;
    const hits = m.hits.slice(0, pellets);
    let totalVeh = new Map();
    for (const h of hits) {
      if (!h) continue;
      if (fin(h.v)) {
        const v = this.vehById(h.v);
        if (!v || v.destroyed) continue;
        const occupied = v.seats.some((s) => s !== null);
        if (v.team === p.team && occupied) continue;
        const def = VEHICLES[v.type];
        const dist = Math.hypot(v.x - ox, v.z - oz);
        const dmg = damageAt(w, dist, mods) * def.bulletMult;
        if (dmg > 0) totalVeh.set(v, (totalVeh.get(v) || 0) + dmg);
        continue;
      }
      const target = this.players.get(h.i);
      if (!target || !target.alive || target.team === p.team || target.vehicle) continue;
      if (t < target.protUntil) continue;
      const head = !!h.h;
      const ty = target.y + (head ? (target.crouch ? 1.05 : 1.6) : (target.crouch ? 0.7 : 1.1));
      const dx = target.x - ox, dy = ty - oy, dz = target.z - oz;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > 450) continue;
      const tw = raycast(ox, oy, oz, dx / dist, dy / dist, dz / dist, dist, 1);
      if (tw < dist - 1.2) continue; // bloqueado por pared
      const dmg = damageAt(w, dist, mods) * (head ? (w.head || 1.8) : 1);
      this.damagePlayer(target, dmg, p, wid, head, [ox, oz]);
    }
    for (const [v, dmg] of totalVeh) this.damageVehicle(v, dmg, p, wid);
  }

  onProj(p, m) {
    if (!p.alive || this.roundOver || !vec3(m.o) || !vec3(m.d)) return;
    const t = now();
    const kind = m.k;
    const P = PROJ[kind];
    if (!P) return;
    let [ox, oy, oz] = m.o;
    const len = Math.hypot(...m.d);
    if (len < 0.1) return;
    const d = m.d.map((c) => c / len);
    if (kind === 'gren') {
      if (p.vehicle || p.grenades <= 0 || t - p.lastGren < 0.8) return;
      p.grenades--; p.lastGren = t;
    } else if (kind === 'rpg') {
      if (p.vehicle || p.cls !== 'engineer' || p.rockets <= 0 || t - p.lastRpg < 2.2) return;
      p.rockets--; p.lastRpg = t;
    } else if (kind === 'shell') {
      const v = p.vehicle && this.vehById(p.vehicle.id);
      if (!v || v.type !== 'tank' || p.vehicle.seat !== 0 || t < v.cannonReady) return;
      v.cannonReady = t + VEHICLES.tank.cannonReload;
      if (Math.hypot(ox - v.x, oz - v.z) > 9) return;
    } else return;
    if (kind !== 'shell' && Math.hypot(ox - p.x, oy - (p.y + 1.4), oz - p.z) > 5) return;
    p.protUntil = 0;
    p.spottedUntil = t + 3;
    const q = {
      id: this.nextProj++, kind, owner: p.id, team: p.team,
      x: ox, y: oy, z: oz, vx: d[0] * P.speed, vy: d[1] * P.speed, vz: d[2] * P.speed,
      born: t,
    };
    this.projectiles.push(q);
    this.ev({ e: 'fire', k: kind, s: p.id, o: [r2(ox), r2(oy), r2(oz)] });
  }

  // ------------------------------------------------------------ daño
  damagePlayer(target, dmg, attacker, wid, head, from) {
    if (!target.alive || dmg <= 0 || this.roundOver) return;
    target.hp -= dmg;
    target.lastDmg = now();
    if (target.ws) this.send(target, { t: 'hurt', d: Math.round(dmg), f: from ? from.map(r2) : null });
    const killed = target.hp <= 0;
    if (attacker && attacker !== target && attacker.ws) this.send(attacker, { t: 'hitc', k: killed ? 1 : 0, h: head ? 1 : 0 });
    if (killed) this.kill(target, attacker, wid, head);
  }

  damageVehicle(v, dmg, attacker, wid) {
    if (v.destroyed || dmg <= 0 || this.roundOver) return;
    v.hp -= dmg;
    v.lastDmg = now();
    if (attacker && attacker.ws) this.send(attacker, { t: 'hitc', k: v.hp <= 0 ? 1 : 0, h: 0, v: 1 });
    for (const sid of v.seats) {
      const occ = this.players.get(sid);
      if (occ && occ.ws) this.send(occ, { t: 'vhurt', d: Math.round(dmg) });
    }
    if (v.hp <= 0) {
      v.hp = 0; v.destroyed = true; v.respawnAt = now() + 25; v.speed = 0;
      this.ev({ e: 'vx', id: v.id, p: [r2(v.x), r2(v.y + 1), r2(v.z)] });
      if (attacker && attacker.team !== v.team) {
        attacker.score += 150;
        if (attacker.ws) this.send(attacker, { t: 'pts', n: 150, r: `${VEHICLES[v.type].name} destruido` });
      }
      for (let i = 0; i < v.seats.length; i++) {
        const occ = this.players.get(v.seats[i]);
        v.seats[i] = null;
        if (occ) { occ.vehicle = null; this.kill(occ, attacker, wid, false); }
      }
    }
  }

  kill(victim, killer, wid, head) {
    if (!victim.alive) return;
    const t = now();
    victim.alive = false; victim.hp = 0; victim.deaths++;
    victim.deadUntil = t + RESPAWN_TIME;
    this.leaveVehicle(victim, false);
    if (!this.roundOver) this.tickets[victim.team] = Math.max(0, this.tickets[victim.team] - 1);
    if (killer && killer !== victim && killer.team !== victim.team) {
      killer.kills++;
      if (head) killer.headshots++;
      killer.weaponKills[wid] = (killer.weaponKills[wid] || 0) + 1;
      const pts = 100 + (head ? 25 : 0);
      killer.score += pts;
      if (killer.ws) this.send(killer, { t: 'pts', n: pts, r: head ? 'Disparo a la cabeza' : 'Baja enemiga', k: victim.name });
    }
    this.ev({ e: 'k', a: killer ? killer.id : -1, v: victim.id, w: wid, h: head ? 1 : 0 });
    if (victim.ws) {
      this.send(victim, {
        t: 'dead', by: killer ? killer.id : -1, w: wid,
        p: killer && killer !== victim ? [r2(killer.x), r2(killer.y), r2(killer.z)] : null,
        hp: killer && killer !== victim && killer.alive ? Math.ceil(killer.hp) : 0,
      });
    }
  }

  // ------------------------------------------------------------ vehículos
  canSeat(p, v, seat) { return seat !== 0 || !p.unlocked || p.unlocked.vehicles.has(v.type); }

  onEnter(p) {
    if (!p.alive || p.vehicle) return;
    let best = null, bd = 1e9;
    for (const v of this.vehicles) {
      if (v.destroyed) continue;
      const d = Math.hypot(p.x - v.x, p.z - v.z);
      const def = VEHICLES[v.type];
      if (d > def.radius + 3.5 || d >= bd) continue;
      if (!v.seats.some((s, i) => s === null && this.canSeat(p, v, i))) continue;
      const occupied = v.seats.some((s) => s !== null);
      if (occupied && v.team !== p.team) continue;
      best = v; bd = d;
    }
    if (!best) return;
    const seat = best.seats[0] === null && this.canSeat(p, best, 0) ? 0 : 1;
    if (best.seats[seat] !== null) return;
    this.putInVehicle(p, best, seat);
  }

  putInVehicle(p, v, seat) {
    v.seats[seat] = p.id;
    p.vehicle = { id: v.id, seat };
    p.crouch = false; p.sprint = false;
    if (seat === 0) { v.team = p.team; v.lastVst = now(); }
    if (seat === 1) { v.my = p.yaw; }
    p.sq++;
    p.protUntil = 0;
    this.send(p, { t: 'veh', id: v.id, seat, sq: p.sq });
  }

  onSeat(p) {
    if (!p.alive || !p.vehicle) return;
    const v = this.vehById(p.vehicle.id);
    if (!v) return;
    const other = 1 - p.vehicle.seat;
    if (v.seats[other] !== null || !this.canSeat(p, v, other)) return;
    v.seats[p.vehicle.seat] = null;
    if (p.vehicle.seat === 0) v.speed = 0;
    this.putInVehicle(p, v, other);
  }

  leaveVehicle(p, notify) {
    if (!p.vehicle) return;
    const v = this.vehById(p.vehicle.id);
    const seat = p.vehicle.seat;
    p.vehicle = null;
    if (!v) return;
    if (v.seats[seat] === p.id) v.seats[seat] = null;
    if (seat === 0) v.speed = 0;
    if (!notify || !p.alive) return;
    const def = VEHICLES[v.type];
    const c = Math.cos(v.yaw), s = Math.sin(v.yaw);
    let pos = null;
    for (const side of [1, -1, 0]) {
      const off = def.radius + 1.0;
      const ex = side === 0 ? v.x + s * (def.hz + 1.5) : v.x + c * off * side;
      const ez = side === 0 ? v.z + c * (def.hz + 1.5) : v.z - s * off * side;
      const st = { x: ex, y: terrainHeight(ex, ez), z: ez };
      collideCircle(st, PL.radius, PL.height);
      if (!insideBox(st.x, st.z, terrainHeight(st.x, st.z))) { pos = st; break; }
    }
    if (!pos) pos = { x: v.x, y: v.y + 2.5, z: v.z };
    pos.y = terrainHeight(pos.x, pos.z);
    p.x = pos.x; p.y = pos.y; p.z = pos.z;
    p.sq++; p.lastSt = now();
    this.send(p, { t: 'exitv', p: [r2(p.x), r2(p.y), r2(p.z)], yaw: r3(v.yaw), sq: p.sq });
  }

  updateVehicles(dt, t) {
    for (const v of this.vehicles) {
      if (v.destroyed) {
        if (t >= v.respawnAt) this.resetVehicle(v);
        continue;
      }
      const def = VEHICLES[v.type];
      const driver = this.players.get(v.seats[0]);
      if (!driver) v.speed *= Math.max(0, 1 - 3 * dt);
      if (t - v.lastDmg > 8 && v.hp < def.hp) v.hp = Math.min(def.hp, v.hp + def.hp * 0.03 * dt);
      for (const sid of v.seats) {
        const occ = this.players.get(sid);
        if (occ) { occ.x = v.x; occ.y = v.y + 1; occ.z = v.z; }
      }
      // atropellos
      if (driver && Math.abs(v.speed) > 5 && !this.roundOver) {
        for (const pl of this.players.values()) {
          if (!pl.alive || pl.vehicle || pl.team === v.team) continue;
          if (Math.abs(pl.y - v.y) > 2.5) continue;
          if (Math.hypot(pl.x - v.x, pl.z - v.z) < def.radius + 0.5) this.kill(pl, driver, 'roadkill', false);
        }
      }
    }
  }

  // ------------------------------------------------------------ proyectiles
  updateProjectiles(dt, t) {
    const keep = [];
    for (const q of this.projectiles) {
      const P = PROJ[q.kind];
      let alive = true;
      const steps = 2;
      const sdt = dt / steps;
      for (let s = 0; s < steps && alive; s++) {
        q.vy -= P.gravity * sdt;
        const mx = q.vx * sdt, my = q.vy * sdt, mz = q.vz * sdt;
        const len = Math.hypot(mx, my, mz);
        if (len < 1e-6) continue;
        const dx = mx / len, dy = my / len, dz = mz / len;
        let hitT = raycast(q.x, q.y, q.z, dx, dy, dz, len, 0.5);
        let hitV = null, hitP = null;
        if (!P.bounce) {
          for (const v of this.vehicles) {
            if (v.destroyed) continue;
            const owner = this.players.get(q.owner);
            if (owner && owner.vehicle && owner.vehicle.id === v.id) continue;
            const tv = rayVehicle(q.x, q.y, q.z, dx, dy, dz, v, VEHICLES[v.type]);
            if (tv < hitT) { hitT = tv; hitV = v; hitP = null; }
          }
          for (const pl of this.players.values()) {
            if (!pl.alive || pl.vehicle || pl.id === q.owner || pl.team === q.team) continue;
            const r = rayPlayer(q.x, q.y, q.z, dx, dy, dz, pl.x, pl.y, pl.z, pl.crouch);
            if (r && r.t < hitT) { hitT = r.t; hitP = pl; hitV = null; }
          }
        }
        if (hitT < len) {
          const hx = q.x + dx * hitT, hy = q.y + dy * hitT, hz = q.z + dz * hitT;
          if (P.bounce) {
            const gy = terrainHeight(hx, hz);
            q.x = hx - dx * 0.15; q.y = Math.max(hy - dy * 0.15, gy + 0.08); q.z = hz - dz * 0.15;
            if (Math.abs(hy - gy) < 0.35) { q.vy = Math.abs(q.vy) * 0.3; q.vx *= 0.55; q.vz *= 0.55; }
            else if (Math.abs(q.vx) > Math.abs(q.vz)) { q.vx = -q.vx * 0.4; q.vz *= 0.7; }
            else { q.vz = -q.vz * 0.4; q.vx *= 0.7; }
          } else {
            this.explode(q, hx - dx * 0.2, hy - dy * 0.2, hz - dz * 0.2, hitV, hitP);
            alive = false;
          }
        } else {
          q.x += mx; q.y += my; q.z += mz;
        }
      }
      if (alive && P.fuse && t - q.born >= P.fuse) { this.explode(q, q.x, q.y + 0.1, q.z, null, null); alive = false; }
      if (alive && t - q.born > P.life) { if (P.fuse) this.explode(q, q.x, q.y, q.z, null, null); alive = false; }
      if (alive && (Math.abs(q.x) > 260 || Math.abs(q.z) > 260 || q.y < -50)) alive = false;
      if (alive) keep.push(q);
    }
    this.projectiles = keep;
  }

  explode(q, x, y, z, directV, directP) {
    const P = PROJ[q.kind];
    const owner = this.players.get(q.owner) || null;
    this.ev({ e: 'ex', p: [r2(x), r2(y), r2(z)], k: q.kind });
    if (this.roundOver) return;
    for (const pl of [...this.players.values()]) {
      if (!pl.alive || pl.vehicle) continue;
      if (pl.team === q.team && pl.id !== q.owner) continue;
      const cy = pl.y + 1.0;
      let d = Math.hypot(pl.x - x, cy - y, pl.z - z);
      if (pl === directP) d = 0;
      if (d > P.radius) continue;
      if (d > 0.5) {
        const t = raycast(x, y, z, (pl.x - x) / d, (cy - y) / d, (pl.z - z) / d, d, 0.5);
        if (t < d - 0.6) continue;
      }
      const dmg = d < 1.2 ? P.dmg : P.dmg * Math.pow(1 - d / P.radius, 0.8);
      if (pl.id === q.owner) this.damagePlayer(pl, dmg * 0.7, pl, q.kind, false, [x, z]);
      else this.damagePlayer(pl, dmg, owner, q.kind, false, [x, z]);
    }
    for (const v of this.vehicles) {
      if (v.destroyed) continue;
      const occupied = v.seats.some((s) => s !== null);
      if (occupied && v.team === q.team) continue;
      const def = VEHICLES[v.type];
      let dmg = 0;
      if (v === directV) dmg = P.vdmg;
      else {
        const d = Math.hypot(v.x - x, v.y + def.hy - y, v.z - z);
        const rr = P.radius + def.radius;
        if (d < rr) dmg = P.vdmg * 0.5 * (1 - d / rr);
      }
      if (dmg > 0) this.damageVehicle(v, dmg, owner, q.kind);
    }
  }

  // ------------------------------------------------------------ equipamiento
  onGadget(p) {
    if (!p.alive || p.vehicle || this.roundOver) return;
    const t = now();
    const g = CLASSES[p.cls].gadget;
    if (g === 'rpg' || t < p.gadgetReady) return;
    p.gadgetReady = t + GADGETS[g].cooldown;
    if (g === 'medkit') {
      for (const pl of this.players.values()) {
        if (!pl.alive || pl.team !== p.team || pl.vehicle) continue;
        if (Math.hypot(pl.x - p.x, pl.z - p.z) > 7) continue;
        pl.hp = PL.maxHp;
        if (pl.ws) this.send(pl, { t: 'healed', by: p.name });
        if (pl !== p) { p.score += 20; }
      }
      this.ev({ e: 'med', p: [r2(p.x), r2(p.y), r2(p.z)] });
    } else if (g === 'ammo') {
      for (const pl of this.players.values()) {
        if (!pl.alive || pl.team !== p.team || pl.vehicle) continue;
        if (Math.hypot(pl.x - p.x, pl.z - p.z) > 7) continue;
        pl.grenades = 2;
        if (pl.cls === 'engineer') pl.rockets = WEAPONS.rpg.mag + WEAPONS.rpg.reserve;
        if (pl.ws) this.send(pl, { t: 'ammo', by: p.name });
        if (pl !== p) p.score += 20;
        if (pl.bot && pl.brain) pl.brain.mag = WEAPONS[pl.weapon]?.mag || 30;
      }
      this.ev({ e: 'amm', p: [r2(p.x), r2(p.y), r2(p.z)] });
    } else if (g === 'beacon') {
      p.beacon = { x: p.x, y: p.y, z: p.z };
      this.send(p, { t: 'beacon', p: [r2(p.x), r2(p.y), r2(p.z)] });
    }
    this.send(p, { t: 'gadget', ready: GADGETS[g].cooldown });
  }

  // ------------------------------------------------------------ banderas y tickets
  updateFlags(dt) {
    for (const f of this.flags) {
      const n = [0, 0];
      const seen = new Set();
      for (const pl of this.players.values()) {
        if (!pl.alive) continue;
        if (Math.hypot(pl.x - f.x, pl.z - f.z) > f.r) continue;
        if (Math.abs(pl.y - terrainHeight(f.x, f.z)) > 10) continue;
        n[pl.team]++;
        seen.add(pl);
      }
      const diff = Math.min(4, n[1]) - Math.min(4, n[0]);
      const prevOwner = f.owner;
      if (diff !== 0) f.v = clamp(f.v + diff * 0.11 * this.mode.capSpeed * dt, -1, 1);
      else if (f.owner >= 0 && n[0] + n[1] === 0) {
        const target = f.owner === 0 ? -1 : 1;
        f.v += clamp(target - f.v, -0.06 * dt, 0.06 * dt);
      } else if (f.owner < 0 && n[0] + n[1] === 0) {
        f.v += clamp(-f.v, -0.04 * dt, 0.04 * dt);
      }
      if (f.owner === 0 && f.v > 0) f.owner = -1;
      if (f.owner === 1 && f.v < 0) f.owner = -1;
      if (f.owner !== 0 && f.v <= -1) f.owner = 0;
      if (f.owner !== 1 && f.v >= 1) f.owner = 1;
      if (f.owner !== prevOwner) {
        if (f.owner >= 0) {
          this.ev({ e: 'cap', f: f.id, tm: f.owner });
          for (const pl of seen) {
            if (pl.team !== f.owner) continue;
            pl.score += 200;
            if (pl.ws) this.send(pl, { t: 'pts', n: 200, r: `Bandera ${f.id} capturada` });
          }
        } else {
          this.ev({ e: 'neu', f: f.id, tm: prevOwner });
          for (const pl of seen) {
            if (pl.team === prevOwner) continue;
            pl.score += 50;
            if (pl.ws) this.send(pl, { t: 'pts', n: 50, r: `Bandera ${f.id} neutralizada` });
          }
        }
      }
    }
  }

  updateTickets(dt) {
    if (this.flags.length) {
      const n = this.flags.length, maj = Math.floor(n / 2) + 1;
      const owned = [0, 0];
      for (const f of this.flags) if (f.owner >= 0) owned[f.owner]++;
      for (let t = 0; t < 2; t++) {
        const o = 1 - t;
        if (owned[t] > owned[o] && owned[t] >= maj) {
          const frac = n === maj ? (owned[t] === n ? 1 : 0) : (owned[t] - maj) / (n - maj);
          const rate = 1 / 3.5 + (1 / 1.2 - 1 / 3.5) * frac;
          this.tickets[o] = Math.max(0, this.tickets[o] - dt * rate);
        }
      }
    }
    for (let t = 0; t < 2; t++) {
      if (this.tickets[t] <= 0 && !this.roundOver) this.endRound(1 - t);
    }
  }

  endRound(winner) {
    this.roundOver = true;
    this.winner = winner;
    this.roundRestartAt = now() + ROUND_END_TIME;
    const best = [...this.players.values()].sort((a, b) => b.score - a.score)[0];
    const nx = this.nextEntry();
    this.ev({ e: 'end', w: winner, mvp: best ? best.id : -1, in: ROUND_END_TIME, next: { map: getMapDef(nx.map).name, mode: getMode(nx.mode).name } });
    for (const p of this.players.values()) if (!p.bot) this.finishAccount(p, p.team === winner);
  }

  // Guarda la partida de un jugador con cuenta y le envía su resultado de XP
  finishAccount(p, win) {
    if (p.recorded || !p.account || !this.db) return;
    p.recorded = true;
    const seconds = Math.max(0, Math.round(now() - p.rs));
    try {
      const res = recordMatch(this.db, p.account.id, {
        mapId: this.mapDef.id, modeId: this.mode.id, kills: p.kills, deaths: p.deaths, score: Math.round(p.score),
        headshots: p.headshots, win, seconds, weaponKills: p.weaponKills,
        classSeconds: Object.fromEntries(Object.entries(p.classSec).map(([k, v]) => [k, Math.round(v)])),
      });
      p.unlocked = getUnlocked(this.db, p.account.id);
      p.account.level = res.level;
      if (p.ws) {
        const lv = levelFromXp(res.xp);
        this.send(p, { t: 'result', xpGained: res.xpGained, creditsGained: res.creditsGained, xp: res.xp, level: res.level, prevLevel: res.prevLevel,
          levelUp: res.levelUp, newUnlocks: res.newUnlocks, rank: res.rank || rankName(res.level), credits: res.credits,
          xpIntoLevel: lv.xpIntoLevel, xpToNext: lv.xpToNext, unlocked: unlockedMsg(p.unlocked) });
      }
    } catch (e) { console.error('No se pudo guardar la partida de', p.name, e.message); }
  }

  resetRound() {
    // Siguiente mapa de la rotación (si solo hay uno, se repite)
    this.rotIdx = (this.rotIdx + 1) % this.rotation.length;
    this.loadWorld(this.rotation[this.rotIdx]);
    this.roundOver = false; this.winner = -1;
    const t = now();
    this.roundStart = t;
    for (const p of this.players.values()) {
      p.alive = false; p.vehicle = null; p.deadUntil = t + 1; p.beacon = null;
      p.kills = 0; p.deaths = 0; p.score = 0;
      p.rs = t; p.headshots = 0; p.weaponKills = {}; p.classSec = {}; p.recorded = false;
      p.x = this.world.bases[p.team].x; p.z = this.world.bases[p.team].z; p.y = terrainHeight(p.x, p.z);
      p.sq++;
      if (p.brain) { p.brain.goal = null; p.brain.flag = null; p.brain.target = null; }
    }
    {
      for (const p of this.players.values()) {
        if (p.ws) this.send(p, { t: 'newmap', map: this.mapInfo(), mode: this.modeInfo(), tickets: this.mode.tickets, ticketMax: this.mode.tickets });
      }
    }
    this.ev({ e: 'round' });
  }

  // ------------------------------------------------------------ bucle
  tick() {
    const t = now();
    if (this.humanCount() === 0) { if (!this.idle) this.goIdle(); this.last = t; return; }
    activateWorld(this.world);
    const dt = Math.min(0.1, t - this.last);
    this.last = t;
    if (this.roundOver && t >= this.roundRestartAt) this.resetRound();
    this.balanceBots();
    for (const p of this.players.values()) {
      if (p.bot) updateBot(this, p, dt, t);
      if (p.alive && !this.roundOver) {
        if (!p.bot) p.classSec[p.cls] = (p.classSec[p.cls] || 0) + dt;
        if (p.hp < PL.maxHp && t - p.lastDmg > PL.regenDelay) p.hp = Math.min(PL.maxHp, p.hp + PL.regenRate * dt);
        if (!p.bot && !p.vehicle && p.y < terrainHeight(p.x, p.z) - 5) this.kill(p, p, 'fall', false);
      }
    }
    this.updateVehicles(dt, t);
    this.updateProjectiles(dt, t);
    if (!this.roundOver) { this.updateFlags(dt); this.updateTickets(dt); }
    if (this.events.length) {
      const msg = JSON.stringify({ t: 'ev', l: this.events });
      this.events = [];
      for (const p of this.players.values()) if (p.ws && p.ws.readyState === 1) p.ws.send(msg);
    }
  }

  sendSnapshots() {
    if (this.idle) return;
    activateWorld(this.world);
    const t = now();
    const pl = [];
    for (const p of this.players.values()) {
      pl.push([
        p.id, p.team, r2(p.x), r2(p.y), r2(p.z), r3(p.yaw), r3(p.pitch),
        (p.alive ? 1 : 0) | (p.crouch ? 2 : 0) | (p.sprint ? 4 : 0) | (t < p.spottedUntil ? 8 : 0) | (t < p.protUntil ? 16 : 0),
        p.weapon, p.vehicle ? p.vehicle.id : -1,
      ]);
    }
    const veh = this.vehicles.map((v) => [
      v.id, v.type, v.team, r2(v.x), r2(v.y), r2(v.z), r3(v.yaw), r3(v.pitch), r3(v.roll),
      r3(v.ty), r3(v.gp), r3(v.my), r3(v.mp), Math.ceil(v.hp),
      v.seats[0] ?? -1, v.seats[1] ?? -1, v.destroyed ? 1 : 0, r2(v.speed),
    ]);
    const pr = this.projectiles.map((q) => [q.id, q.kind, r2(q.x), r2(q.y), r2(q.z)]);
    const fl = this.flags.map((f) => [f.owner, r3(f.v)]);
    const body = JSON.stringify({ pl, veh, pr, fl, tk: this.tickets.map(Math.ceil), ro: this.roundOver ? 1 : 0 }).slice(1);
    const tm = r3(t);
    for (const p of this.players.values()) {
      if (!p.ws || p.ws.readyState !== 1 || p.ws.bufferedAmount > 256 * 1024) continue;
      const veh = p.vehicle ? this.vehById(p.vehicle.id) : null;
      const extra = [Math.ceil(p.hp), p.alive ? 1 : 0, p.grenades, p.rockets,
        Math.max(0, Math.ceil((p.deadUntil - t) * 10) / 10), veh && veh.type === 'tank' ? Math.max(0, r2(veh.cannonReady - t)) : 0];
      p.ws.send(`{"t":"s","tm":${tm},"you":${JSON.stringify(extra)},${body}`);
    }
  }

  sendRoster() {
    if (this.idle) return;
    const list = [...this.players.values()].map((p) => [p.id, p.name, p.team, p.bot ? 1 : 0, p.kills, p.deaths, p.score, p.cls]);
    const msg = JSON.stringify({ t: 'roster', l: list, beaconIds: [] });
    for (const p of this.players.values()) if (p.ws && p.ws.readyState === 1) p.ws.send(msg);
  }
}
