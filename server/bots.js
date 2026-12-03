// Bots: capturan banderas, buscan enemigos con línea de visión y disparan con precisión limitada.
import { moveCharacter, raycast, terrainHeight } from '../shared/world.js';
import { PL } from '../shared/constants.js';
import { WEAPONS, CLASSES, SECONDARIES, VEHICLES, damageAt } from '../shared/weapons.js';

const NAMES = ['Halcón', 'Lobo', 'Cóndor', 'Puma', 'Jaguar', 'Toro', 'Cobra', 'Rayo', 'Trueno', 'Sombra', 'Fantasma',
  'Coyote', 'Tiburón', 'Águila', 'Zorro', 'Oso', 'Víbora', 'Pantera', 'Bisonte', 'Martillo', 'Centella', 'Tornado',
  'Cuervo', 'Lince', 'Escorpión', 'Titán', 'Huracán', 'Fénix'];
const CLASS_IDS = Object.keys(CLASSES);
const rnd = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };

export function createBot(game, team) {
  const used = new Set([...game.players.values()].map((p) => p.name));
  let name;
  for (let i = 0; i < 20; i++) {
    name = `${pick(NAMES)}-${Math.floor(rnd(10, 99))}`;
    if (!used.has(name)) break;
  }
  const p = game.newPlayer(name, team, true);
  p.deadUntil = performance.now() / 1000 + rnd(0.2, 2.5);
  p.brain = {
    goal: null, flag: null, nextThink: 0, target: null, targetDist: 999, visible: false,
    reactAt: 0, acquiredAt: 0, nextShot: 0, burst: 0, burstLen: 4, mag: 30, reloadUntil: 0,
    strafeDir: 1, strafeUntil: 0, crouchNow: false, advance: 0, stuck: 0, detourUntil: 0, detourAng: 0,
    waitUntil: 0, vy: 0, onGround: true, vehTarget: null, nextRpg: 0,
  };
  return p;
}

function botDeploy(g, p, t) {
  const cls = pick(CLASS_IDS);
  const C = CLASSES[cls];
  const pri = pick(C.primaries);
  const W = WEAPONS[pri];
  const lo = { cls, pri, sec: pick(SECONDARIES), sight: pick(W.sights), barrel: 'none', grip: 'none' };
  // Aparecer en una bandera propia (preferentemente la más cercana a una disputada) o en la base
  const owned = g.flags.filter((f) => f.owner === p.team);
  let sp = 'base';
  if (owned.length && Math.random() < 0.75) {
    const targets = g.flags.filter((f) => f.owner !== p.team);
    if (targets.length) {
      owned.sort((a, b) => minDist(a, targets) - minDist(b, targets));
      sp = owned[0].id;
    } else sp = pick(owned).id;
  }
  g.onDeploy(p, { ...lo, sp });
  const B = p.brain;
  B.mag = W.mag; B.goal = null; B.target = null; B.reloadUntil = 0; B.vy = 0; B.onGround = true;
  B.stuck = 0; B.detourUntil = 0;
}
function minDist(f, list) { return Math.min(...list.map((o) => Math.hypot(o.x - f.x, o.z - f.z))); }

function pickGoal(g, p) {
  const B = p.brain;
  if (!g.flags.length) {
    // Sin banderas (combate por equipos): buscar al enemigo más cercano o patrullar la zona central
    B.flag = null;
    const foes = [...g.players.values()].filter((e) => e.alive && e.team !== p.team && !e.vehicle);
    if (foes.length && Math.random() < 0.8) {
      foes.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      const e = Math.random() < 0.6 ? foes[0] : foes[Math.floor(Math.random() * foes.length)];
      const a = Math.random() * Math.PI * 2, r = 6 + Math.random() * 10;
      B.goal = { x: e.x + Math.cos(a) * r, z: e.z + Math.sin(a) * r };
    } else {
      const lim = g.world.limit - 30;
      B.goal = { x: (Math.random() * 2 - 1) * lim * 0.7, z: (Math.random() * 2 - 1) * lim * 0.7 };
    }
    return;
  }
  const notOwned = g.flags.filter((f) => f.owner !== p.team);
  let f;
  if (notOwned.length) {
    notOwned.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    f = Math.random() < 0.65 ? notOwned[0] : pick(notOwned);
  } else f = pick(g.flags);
  B.flag = f.id;
  const a = Math.random() * Math.PI * 2, r = Math.random() * f.r * 0.7;
  B.goal = { x: f.x + Math.cos(a) * r, z: f.z + Math.sin(a) * r };
}

function think(g, p, t) {
  const B = p.brain;
  const W = WEAPONS[p.weapon] || WEAPONS.ar74;
  const maxR = W.r1 > 150 ? 160 : 95;
  const ex = p.x, ey = p.y + (p.crouch ? 1.1 : 1.55), ez = p.z;
  const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
  let best = null, bd = 1e9;
  for (const e of g.players.values()) {
    if (!e.alive || e.team === p.team || e.vehicle) continue;
    const dx = e.x - ex, dz = e.z - ez;
    const d = Math.hypot(dx, dz);
    if (d > maxR || d >= bd) continue;
    // campo de visión: lo detecta si está delante, muy cerca, o si está disparando (marcado)
    const dot = (dx * fx + dz * fz) / (d || 1);
    const spotted = t < e.spottedUntil;
    if (e.id !== B.target && dot < 0.1 && d > 14 && !(spotted && d < 60)) continue;
    const cy = e.y + (e.crouch ? 0.8 : 1.2);
    const dy = cy - ey;
    const dl = Math.hypot(dx, dy, dz);
    const tw = raycast(ex, ey, ez, dx / dl, dy / dl, dz / dl, dl, 2);
    if (tw < dl - 0.8) continue;
    best = e; bd = d;
  }
  if (best) {
    if (B.target !== best.id) {
      B.target = best.id;
      B.acquiredAt = t;
      B.reactAt = t + rnd(0.35, 0.75) / Math.max(0.4, g.botSkill);
    }
    B.targetDist = bd; B.visible = true;
  } else {
    B.visible = false;
    if (B.target && t - B.acquiredAt > 4) B.target = null;
  }
  // Ingenieros contra vehículos enemigos ocupados
  B.vehTarget = null;
  if (p.cls === 'engineer' && p.rockets > 0) {
    for (const v of g.vehicles) {
      if (v.destroyed || v.team === p.team || !v.seats.some((s) => s !== null)) continue;
      const d = Math.hypot(v.x - p.x, v.z - p.z);
      if (d > 75 || g.smokeHides(p.x, p.z, v.x, v.z)) continue;
      const vy = v.y + 1.2;
      const dx = v.x - ex, dy = vy - ey, dz = v.z - ez, dl = Math.hypot(dx, dy, dz);
      if (raycast(ex, ey, ez, dx / dl, dy / dl, dz / dl, dl, 2) < dl - 3) continue;
      B.vehTarget = v.id; break;
    }
  }
  // Objetivo de movimiento
  if (!B.goal) pickGoal(g, p);
  const f = g.flags.find((fl) => fl.id === B.flag);
  if (f && f.owner === p.team && Math.abs(f.v) >= 0.999 && Math.random() < 0.3) pickGoal(g, p);
  if (B.flag && !f) pickGoal(g, p);
}

function fire(g, p, e, t) {
  const B = p.brain;
  const W = WEAPONS[p.weapon];
  if (!W || t < B.nextShot || t < B.reloadUntil) return;
  if (B.mag <= 0) { B.reloadUntil = t + W.reload; B.mag = W.mag; return; }
  B.mag--;
  B.nextShot = t + (60 / W.rpm) * (W.auto ? 1 : 1.7);
  if (W.auto) {
    B.burst++;
    if (B.burst >= B.burstLen) { B.burst = 0; B.burstLen = 3 + Math.floor(Math.random() * 5); B.nextShot += rnd(0.25, 0.7); }
  }
  const ox = p.x - Math.sin(p.yaw) * 0.6, oy = p.y + (p.crouch ? 1.05 : 1.5), oz = p.z - Math.cos(p.yaw) * 0.6;
  const dist = Math.hypot(e.x - p.x, e.z - p.z);
  let ph = 0.5 * clamp(1 - dist / (W.r1 * 1.6), 0.12, 1);
  if (W.pellets) ph = dist < 14 ? 0.8 : dist < 25 ? 0.35 : 0.05;
  if (p.weapon === 'sr338' || p.weapon === 'dmr14') ph = 0.42;
  if (e.sprint) ph *= 0.7;
  if (e.crouch) ph *= 0.8;
  if (p.sprint) ph *= 0.5;
  ph *= clamp((t - B.acquiredAt) / 1.6, 0.4, 1) * g.botSkill;
  const hit = Math.random() < ph;
  const head = hit && Math.random() < (W.pellets ? 0.05 : 0.12);
  const ty = e.y + (head ? 1.6 : e.crouch ? 0.75 : 1.15);
  let end;
  if (hit) end = [e.x, ty, e.z];
  else {
    const off = rnd(0.7, 2.5);
    const a = Math.random() * Math.PI * 2;
    const tx = e.x + Math.cos(a) * off, tz = e.z + Math.sin(a) * off, tyy = ty + rnd(-0.8, 1.2);
    const dx = tx - ox, dy = tyy - oy, dz = tz - oz, dl = Math.hypot(dx, dy, dz);
    const far = Math.min(300, dl + 40);
    const tw = raycast(ox, oy, oz, dx / dl, dy / dl, dz / dl, far, 1);
    end = [ox + (dx / dl) * tw, oy + (dy / dl) * tw, oz + (dz / dl) * tw];
  }
  const r2 = (v) => Math.round(v * 100) / 100;
  g.ev({ e: 'sh', s: p.id, w: p.weapon, o: [r2(ox), r2(oy), r2(oz)], en: [end.map(r2)], sl: 0 });
  p.spottedUntil = t + 3;
  p.protUntil = 0;
  if (hit && t >= e.protUntil) {
    const pellets = W.pellets ? Math.ceil(W.pellets * rnd(0.4, 0.9)) : 1;
    const dmg = damageAt(W, dist, null) * pellets * (head ? (W.head || 1.8) : 1);
    g.damagePlayer(e, dmg, p, p.weapon, head, [ox, oz]);
  }
}

function fireRpg(g, p, v, t) {
  const B = p.brain;
  if (t < B.nextRpg) return;
  B.nextRpg = t + rnd(3.5, 5.5);
  const ox = p.x, oy = p.y + 1.5, oz = p.z;
  const def = VEHICLES[v.type];
  const lead = 0.4;
  const tx = v.x - Math.sin(v.yaw) * v.speed * lead + rnd(-1.5, 1.5);
  const tz = v.z - Math.cos(v.yaw) * v.speed * lead + rnd(-1.5, 1.5);
  const ty = v.y + def.hy + rnd(-0.5, 0.8);
  const prevW = p.weapon;
  p.weapon = 'rpg';
  g.onProj(p, { k: 'rpg', o: [ox - Math.sin(p.yaw) * 0.5, oy, oz - Math.cos(p.yaw) * 0.5], d: [tx - ox, ty - oy + Math.hypot(tx - ox, tz - oz) * 0.01, tz - oz] });
  setTimeout(() => { if (p.alive && p.weapon === 'rpg') p.weapon = prevW; }, 900);
}

export function updateBot(g, p, dt, t) {
  const B = p.brain;
  if (!p.alive) {
    if (!g.roundOver && t >= p.deadUntil) botDeploy(g, p, t);
    return;
  }
  if (g.roundOver) { p.sprint = false; return; }
  if (t >= B.nextThink) { B.nextThink = t + rnd(0.22, 0.34); think(g, p, t); }

  const e = B.target ? g.players.get(B.target) : null;
  const engaging = e && e.alive && !e.vehicle && B.visible;
  let mx = 0, mz = 0, speed = PL.walk;

  if (engaging && B.targetDist < 60) {
    const ang = Math.atan2(e.x - p.x, e.z - p.z);
    if (t > B.strafeUntil) {
      B.strafeDir = Math.random() < 0.5 ? -1 : 1;
      B.strafeUntil = t + rnd(0.7, 1.8);
      B.crouchNow = Math.random() < (p.weapon === 'sr338' ? 0.7 : 0.3);
      B.advance = Math.random() < 0.4 ? 1 : Math.random() < 0.5 ? 0 : -0.5;
    }
    mx = Math.cos(ang) * B.strafeDir + Math.sin(ang) * B.advance * 0.6;
    mz = -Math.sin(ang) * B.strafeDir + Math.cos(ang) * B.advance * 0.6;
    speed = B.crouchNow ? PL.crouchSpeed : PL.walk * 0.8;
    p.crouch = B.crouchNow; p.sprint = false;
  } else {
    p.crouch = false;
    if (!B.goal) pickGoal(g, p);
    const dx = B.goal.x - p.x, dz = B.goal.z - p.z;
    const d = Math.hypot(dx, dz);
    if (!g.flags.length && t > (B.goalAt || 0) + 6) { B.goalAt = t; pickGoal(g, p); }
    if (d < 2.5) {
      const f = g.flags.find((fl) => fl.id === B.flag);
      if (f && f.owner !== p.team) {
        // quedarse dentro de la zona capturando
        if (t > B.waitUntil) {
          B.waitUntil = t + rnd(1.5, 4);
          const a = Math.random() * Math.PI * 2, r = Math.random() * f.r * 0.6;
          B.goal = { x: f.x + Math.cos(a) * r, z: f.z + Math.sin(a) * r };
        }
        mx = 0; mz = 0;
      } else pickGoal(g, p);
    } else {
      mx = dx / d; mz = dz / d;
      speed = d > 25 ? PL.sprint : PL.walk;
      p.sprint = d > 25;
    }
    if (t < B.detourUntil) {
      const c = Math.cos(B.detourAng), s = Math.sin(B.detourAng);
      const nx = mx * c - mz * s, nz = mx * s + mz * c;
      mx = nx; mz = nz;
      if (!mx && !mz) { mx = Math.cos(B.detourAng); mz = Math.sin(B.detourAng); }
    }
  }
  const ml = Math.hypot(mx, mz);
  if (ml > 1) { mx /= ml; mz /= ml; }
  const vx = mx * speed, vz = mz * speed;
  const st = { x: p.x, y: p.y, z: p.z, vy: B.vy, onGround: B.onGround };
  moveCharacter(st, vx, vz, dt, PL.radius, p.crouch ? PL.crouchHeight : PL.height);
  const moved = Math.hypot(st.x - p.x, st.z - p.z);
  const expected = Math.hypot(vx, vz) * dt;
  if (expected > 0.01 && moved < expected * 0.35) B.stuck += dt; else B.stuck = Math.max(0, B.stuck - dt * 0.5);
  if (B.stuck > 0.45) {
    B.stuck = 0;
    // varios desvíos seguidos sin avanzar: dar media vuelta fuerte y elegir otro objetivo
    if (!B.detourAnchor || Math.hypot(p.x - B.detourAnchor.x, p.z - B.detourAnchor.z) > 5) { B.detourAnchor = { x: p.x, z: p.z }; B.detours = 0; }
    B.detours = (B.detours || 0) + 1;
    const hard = B.detours >= 3;
    B.detourUntil = t + rnd(0.8, 1.8) * (hard ? 1.8 : 1);
    B.detourAng = (Math.random() < 0.5 ? -1 : 1) * (hard ? rnd(2.3, 3.0) : rnd(1.1, 2.0));
    if (st.onGround && (hard || Math.random() < 0.35)) st.vy = PL.jump;
    if (B.detours >= 5) { B.detours = 0; pickGoal(g, p); }
  }
  p.x = st.x; p.y = st.y; p.z = st.z; B.vy = st.vy; B.onGround = st.onGround;
  if (p.y < terrainHeight(p.x, p.z) - 3) p.y = terrainHeight(p.x, p.z);

  // Apuntado
  let desYaw = p.yaw, desPitch = 0, turn = 6;
  const vt = B.vehTarget ? g.vehById(B.vehTarget) : null;
  if (engaging) {
    desYaw = Math.atan2(-(e.x - p.x), -(e.z - p.z));
    const dy = (e.y + 1.2) - (p.y + 1.5);
    desPitch = Math.atan2(dy, Math.hypot(e.x - p.x, e.z - p.z));
    turn = 9;
  } else if (vt) {
    desYaw = Math.atan2(-(vt.x - p.x), -(vt.z - p.z));
    turn = 6;
  } else if (Math.hypot(vx, vz) > 0.1) {
    desYaw = Math.atan2(-vx, -vz);
  }
  const dyaw = wrap(desYaw - p.yaw);
  p.yaw = wrap(p.yaw + clamp(dyaw, -turn * dt, turn * dt));
  p.pitch += clamp(desPitch - p.pitch, -3 * dt, 3 * dt);

  if (engaging && t >= B.reactAt && Math.abs(dyaw) < 0.2) fire(g, p, e, t);
  else if (!engaging && vt && Math.abs(dyaw) < 0.15) fireRpg(g, p, vt, t);
  else if (!engaging && t > B.reloadUntil && B.mag < (WEAPONS[p.weapon]?.mag || 30) * 0.4) {
    B.reloadUntil = t + (WEAPONS[p.weapon]?.reload || 2);
    B.mag = WEAPONS[p.weapon]?.mag || 30;
  }
}
