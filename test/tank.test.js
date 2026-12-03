import test from 'node:test';
import assert from 'node:assert/strict';
import { mkGame, join } from './helpers-game.js';
import { TANK_AMMO, TANK_APS, TANK_SMOKE, TANK_SWITCH_TIME } from '../shared/weapons.js';
import { terrainHeight } from '../shared/world.js';

// Prepara: tanquista (equipo 0) dentro del tanque y un tanque enemigo a distancia
function setup(mode = 'conquest_small') {
  const g = mkGame(mode);
  const a = join(g, 'Tanquista', 0);
  a.p.alive = true; a.p.hp = 100; a.p.loadout = { cls: 'assault', pri: 'ar74', sec: 'p9' };
  const tank = g.vehicles.find((v) => v.type === 'tank' && v.team === 0);
  tank.seats[0] = a.p.id; a.p.vehicle = { id: tank.id, seat: 0 };
  a.p.x = tank.x; a.p.z = tank.z; a.p.y = tank.y + 1;
  return { g, a, tank };
}
const cleanRl = (c) => { c.p.rl = {}; };
const enemyTank = (g, tank) => {
  const e = g.vehicles.find((v) => v.type === 'tank' && v.team === 1) || (() => {
    const o = g.vehicles.find((v) => v.type === 'tank' && v !== tank); return o;
  })();
  return e;
};

test('munición por defecto HE y cambio con "ammo" (validado, con recarga de cambio)', () => {
  const { g, a, tank } = setup();
  try {
    assert.equal(tank.ammoType, 'he');
    assert.equal(tank.rounds.he, TANK_AMMO.he.rounds);
    a.msg({ t: 'ammo', type: 'nope' });
    assert.equal(tank.ammoType, 'he');
    cleanRl(a); a.msg({ t: 'ammo', type: 'ap' });
    assert.equal(tank.ammoType, 'ap');
    assert.ok(a.last('tank').ammo === 'ap');
    // el artillero (asiento 1) no puede cambiarla
    const gun = join(g, 'Art', 0);
    gun.p.alive = true; tank.seats[1] = gun.p.id; gun.p.vehicle = { id: tank.id, seat: 1 };
    gun.msg({ t: 'ammo', type: 'he' }); cleanRl(gun);
    assert.equal(tank.ammoType, 'ap');
    // fuera del tanque no hace nada
    const o = join(g, 'O', 0); o.p.alive = true;
    o.msg({ t: 'ammo', type: 'he' }); o.msg({ t: 'aps' }); o.msg({ t: 'smoke' });
    assert.equal(g.smokes.length, 0);
  } finally { g.destroy(); }
});

test('el cañón consume munición real, respeta la recarga y se agota', () => {
  const { g, a, tank } = setup();
  try {
    const fire = () => a.msg({ t: 'proj', k: 'shell', o: [tank.x, tank.y + 2, tank.z], d: [0, 0.05, -1] });
    fire();
    assert.equal(g.projectiles.length, 1);
    assert.equal(tank.rounds.he, TANK_AMMO.he.rounds - 1);
    assert.equal(g.projectiles[0].def.radius, TANK_AMMO.he.radius);
    fire();   // aún en recarga
    assert.equal(g.projectiles.length, 1);
    tank.cannonReady = 0; tank.rounds.he = 0;   // se agotó HE: pasa a AP, sin disparar
    fire();
    assert.equal(g.projectiles.length, 1);
    assert.equal(tank.ammoType, 'ap');
    tank.cannonReady = 0; tank.rounds.ap = 0;
    fire();
    assert.equal(g.projectiles.length, 1);
    assert.equal(a.last('tank_err').r, 'no_rounds');
    // un cliente antiguo (solo 'proj shell') usa HE por defecto en un tanque nuevo
    tank.hp = 0;
  } finally { g.destroy(); }
});

test('AP: más daño directo a vehículos y SIN daño de área; HE: área', () => {
  const { g, a, tank } = setup();
  try {
    assert.ok(TANK_AMMO.ap.vdmg > TANK_AMMO.he.vdmg);
    const target = g.vehicles.find((v) => v !== tank && v.type === 'jeep');
    const victim = join(g, 'Inf', 1);
    victim.p.alive = true; victim.p.hp = 100; victim.p.protUntil = 0;
    const origin = { x: 0, y: 0, z: 0 };
    // explosión AP al lado de un enemigo (2 m): sin daño de área
    victim.p.x = 50; victim.p.z = 50; victim.p.y = terrainHeight(50, 50);
    const mk = (type) => ({ id: 99, kind: 'shell', owner: a.p.id, team: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, born: 0, def: { ...g.projectiles[0]?.def, ...{ speed: 1, gravity: 0, life: 3 }, ...TANK_AMMO[type], noAps: type === 'ap' }, vtype: 'tank' });
    g.explode(mk('ap'), 51, victim.p.y + 1, 50, null, null);
    assert.equal(victim.p.hp, 100, 'AP no daña en área');
    g.explode(mk('he'), 51, victim.p.y + 1, 50, null, null);
    assert.ok(victim.p.hp < 100, 'HE sí daña en área');
    // impacto directo a un vehículo: AP > HE
    target.team = 1; target.hp = 100000; target.destroyed = false;
    const base = target.hp;
    g.explode(mk('he'), target.x, target.y + 1, target.z, target, null);
    const heDmg = base - target.hp;
    target.hp = base;
    g.explode(mk('ap'), target.x, target.y + 1, target.z, target, null);
    const apDmg = base - target.hp;
    assert.equal(apDmg, TANK_AMMO.ap.vdmg);
    assert.equal(heDmg, TANK_AMMO.he.vdmg);
    // el daño inflingido se registra para la maestría del vehículo
    assert.ok(a.p.vstats.tank.damage >= apDmg + heDmg);
  } finally { g.destroy(); }
});

test('APS: intercepta HE/cohetes con cooldown y cargas; no intercepta AP', () => {
  const { g, a, tank } = setup('conquest_large');
  try {
    const foeTank = g.vehicles.find((v) => v.type === 'tank' && v !== tank);
    foeTank.team = 1;
    const crew = join(g, 'Foe', 1); crew.p.alive = true;
    foeTank.seats[0] = crew.p.id; crew.p.vehicle = { id: foeTank.id, seat: 0 };
    const shell = (kind, ap = false) => ({
      id: g.nextProj++, kind, owner: a.p.id, team: 0, born: 0,
      x: foeTank.x + 10, y: foeTank.y + 1.2, z: foeTank.z, vx: -50, vy: 0, vz: 0,
      def: { ...TANK_AMMO.he, speed: 50, gravity: 0, life: 3, noAps: ap },
    });
    const t = performance.now() / 1000;
    const rpg = shell('rpg');
    assert.equal(g.apsIntercept(rpg, t), true);
    assert.ok(g.events.some((e) => e.e === 'aps' && e.v === foeTank.id));
    assert.ok(foeTank.apsReady > t + TANK_APS.cooldown - 1);
    assert.equal(foeTank.apsCharges, TANK_APS.charges - 1);
    // cooldown activo: la segunda pasa
    assert.equal(g.apsIntercept(shell('shell'), t + 1), false);
    // tras el cooldown vuelve a interceptar
    assert.equal(g.apsIntercept(shell('shell'), t + TANK_APS.cooldown + 1), true);
    // AP no se intercepta, ni proyectiles que se alejan, ni APS desactivado, ni granadas
    foeTank.apsReady = 0;
    assert.equal(g.apsIntercept(shell('shell', true), t), false);
    assert.equal(g.apsIntercept(shell('gren'), t), false);
    const away = shell('rpg'); away.vx = 50;
    assert.equal(g.apsIntercept(away, t), false);
    foeTank.apsOn = false;
    assert.equal(g.apsIntercept(shell('rpg'), t), false);
    foeTank.apsOn = true; foeTank.apsCharges = 0;
    assert.equal(g.apsIntercept(shell('rpg'), t), false);
    // proyectil del propio equipo: nunca
    foeTank.apsCharges = 4;
    const own = shell('rpg'); own.team = 1;
    assert.equal(g.apsIntercept(own, t), false);
    // integración: el bucle de proyectiles lo elimina antes de impactar
    g.projectiles = [shell('rpg')]; foeTank.apsReady = 0;
    g.updateProjectiles(0.03, t);
    assert.equal(g.projectiles.length, 0);
    // 'aps' alterna el sistema, con límite de frecuencia
    crew.msg({ t: 'aps', on: false });
    assert.equal(foeTank.apsOn, false);
    crew.msg({ t: 'aps', on: true });   // dentro de 0.4 s → ignorado
    assert.equal(foeTank.apsOn, false);
  } finally { g.destroy(); }
});

test('humo: cooldown, cargas, evento y oculta al tanque a tiradores lejanos', () => {
  const { g, a, tank } = setup();
  try {
    a.msg({ t: 'smoke' });
    assert.equal(g.smokes.length, 1);
    assert.equal(tank.smokeCharges, TANK_SMOKE.charges - 1);
    assert.ok(g.events.some((e) => e.e === 'smk'));
    cleanRl(a); a.msg({ t: 'smoke' });
    assert.equal(g.smokes.length, 1, 'cooldown');
    assert.equal(a.last('tank_err').r, 'cooldown');
    assert.equal(g.smokeHides(tank.x + 80, tank.z, tank.x, tank.z), true);
    assert.equal(g.smokeHides(tank.x + 10, tank.z, tank.x, tank.z), false);
    assert.equal(g.smokeHides(tank.x + 80, tank.z, tank.x + 200, tank.z), false);
    tank.smokeReady = 0; tank.smokeCharges = 0; cleanRl(a); a.msg({ t: 'smoke' });
    assert.equal(g.smokes.length, 1);
    assert.equal(a.last('tank_err').r, 'no_charges');
    // reaparecer el tanque restaura munición y cargas
    g.resetVehicle(tank);
    assert.equal(tank.smokeCharges, TANK_SMOKE.charges);
    assert.equal(tank.rounds.ap, TANK_AMMO.ap.rounds);
    assert.equal(tank.ammoType, 'he');
  } finally { g.destroy(); }
});

test('uso real de vehículo: bajas y daño con el cañón/ametralladora se anotan', () => {
  const { g, a, tank } = setup();
  try {
    const foe = join(g, 'Foe', 1); foe.p.alive = true; foe.p.hp = 10; foe.p.protUntil = 0;
    g.kill(foe.p, a.p, 'shell', false, 'tank');
    assert.equal(a.p.vstats.tank.kills, 1);
    // sin vehículo, un kill con el arma normal no cuenta
    const foe2 = join(g, 'Foe2', 1); foe2.p.alive = true;
    const inf = join(g, 'Inf', 0); inf.p.alive = true;
    g.kill(foe2.p, inf.p, 'ar74', false);
    assert.equal(inf.p.vstats.tank, undefined);
    // tiempo conduciendo: solo con movimiento
    tank.speed = 5;
    g.updateVehicles(1, performance.now() / 1000);
    assert.ok(a.p.vstats.tank.seconds >= 1);
    tank.speed = 0; const before = a.p.vstats.tank.seconds;
    g.updateVehicles(1, performance.now() / 1000);
    assert.equal(a.p.vstats.tank.seconds, before, 'parado y sin disparar no suma');
  } finally { g.destroy(); }
});

test('snapshot del tanquista: campos antiguos intactos + campos nuevos opcionales', () => {
  const { g, a, tank } = setup();
  try {
    g.idle = false;
    a.p.ws.bufferedAmount = 0;
    g.sendSnapshots();
    const s = a.last('s');
    assert.equal(s.you.length, 12);
    assert.equal(s.you[6], 'he');
    assert.deepEqual(s.you[7], [TANK_AMMO.he.rounds, TANK_AMMO.ap.rounds]);
    const o = join(g, 'Pie', 1); o.p.alive = true;
    g.sendSnapshots();
    assert.equal(o.last('s').you.length, 6);
  } finally { g.destroy(); }
});
