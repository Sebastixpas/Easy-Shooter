// WARPATH · Total Dominion — cliente
import * as THREE from 'three';
import {
  initWorld, getMap, terrainHeight, moveCharacter, raycast, rayPlayer, rayVehicle, collideCircle, dirFromAngles, FLAGS, BASES,
} from '/shared/world.js';
import { PL, TEAMS, SNAP_RATE } from '/shared/constants.js';
import { WEAPONS, CLASSES, SIGHTS, VEHICLES, TANK_AMMO, GADGETS, attachMods, weaponLabel } from '/shared/weapons.js';
import * as R from './render.js';
import * as FX from './effects.js';
import { makeSoldier, animateSoldier, makeBeacon, textSprite, M } from './models.js';
import { modelsReady } from './assets.js';
import { makeVehicle } from './vehicles.js';
import { I, initInput, consume, endFrame, setEnabled, isTouch, setAdsToggle, syncAdsButton, setBindings } from './input.js';
import * as H from './hud.js';
import * as A from './audio.js';
import { normalizeSettings, PRESETS } from '/shared/preferences.js';
import { bindMatchSettings } from './match-settings.js';

const $ = H.$;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, k) => a + (b - a) * k;
const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const lerpAngle = (a, b, k) => a + wrap(b - a) * k;
const D2R = Math.PI / 180;
const r2 = (v) => Math.round(v * 100) / 100;
const nowS = () => performance.now() / 1000;

// ------------------------------------------------------------------ ajustes
let cachedSettings;
try { cachedSettings = JSON.parse(localStorage.getItem('ldf_settings') || 'null'); } catch {}
const settings = normalizeSettings(cachedSettings || (isTouch ? PRESETS.movil : PRESETS.equilibrado));
const saveSettings = async () => {
  try { localStorage.setItem('ldf_settings', JSON.stringify(settings)); } catch {}
  const token = lsGet('es_token');
  if (!token) return;
  try {
    const response = await fetch('/api/settings', {method:'PUT', headers:{'Content-Type':'application/json', Authorization:`Bearer ${token}`}, body:JSON.stringify({settings})});
    if (!response.ok) throw new Error('sync');
  } catch { H.notify('Ajustes guardados en este equipo; no se sincronizaron.'); }
};

// ------------------------------------------------------------------ estado
const S = {
  ws: null, id: -1, team: 0, name: '', joined: false, w: null, map: null, mode: null, ticketMax: 300, room: null, pendingResult: null,
  alive: false, hp: 100, sq: 0, prot: false,
  me: { x: 0, y: 0, z: 0, vx: 0, vz: 0, vy: 0, onGround: true, yaw: 0, pitch: 0, crouch: false, sprint: false },
  lo: null, ads: 0, vehicle: null, myVeh: null, camYaw: 0, camPitch: 0.1,
  remotes: new Map(), vehs: new Map(), roster: new Map(), flags: [], tickets: [300, 300],
  serverOffset: null, deadAt: 0, deadUntilLocal: 0, killerPos: null, roundOver: false,
  lastSend: 0, beacon: null, beaconMesh: null, shake: 0, lastSnapAt: 0, deadRemain: 0, cannonCd: 0,
  squads: [], squadMark: null,
  you: [100, 0, 2, 0, 0, 0],
  flinchP: 0, flinchR: 0, kickP: 0, bobT: 0, stepAcc: 0, lean: 0, wasGround: true, lastVy: 0, enclosure: 0, lastHurtAt: 0, whizAt: 0,
};
const W = { slots: {}, cur: 'primary', reloadUntil: 0, nextShot: 0, needRelease: false, bloom: 0, swapUntil: 0, grenades: 2, gadgetReady: 0, clicked: false };

// ------------------------------------------------------------------ inicio
const canvas = $('c');
R.initRender(canvas, settings.quality, settings);
FX.initEffects(settings.quality, settings);
A.setVolume(settings.vol);
A.setVolumes({ fx: settings.sfx, amb: settings.amb, music: settings.music });
setAdsToggle(settings.adsToggle);
setBindings(settings.bindings);
$('loading')?.classList.add('hidden');

// requestPointerLock puede rechazar (p. ej. si el usuario salió del bloqueo hace <1 s): se ignora sin ruido en consola
function lockPointer() {
  if (isTouch) return;
  try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch { /* sin bloqueo */ }
}
initInput(canvas, {
  requestLock: () => { if (S.alive) lockPointer(); },
  onUnlock: () => { if (S.alive && !H.deployOpen() && $('chatBox').classList.contains('hidden')) showPause(true); },
  onPause: () => showPause(true),
});

const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const qs = new URLSearchParams(location.search);
const IS_LOCAL = qs.get('local') === '1' && !!window.EASY_SERVER?.localPlay;
// Salida al menú: en partida local vuelve al lanzador local; online, a la lista de servidores.
const exitToMenu = () => { location.href = IS_LOCAL ? '/launcher/local.html' : '/app/#/servers'; };
if (IS_LOCAL) { const home = document.getElementById('homeLink'); if (home) { home.href = '/launcher/local.html'; home.textContent = '← Volver al menú local'; } }
if ($('nameIn')) $('nameIn').value = lsGet('ldf_name') || lsGet('es_name') || '';

// Arranque de la partida (botón JUGAR, evento es:play o autoplay)
function startPlay(name, room) {
  if (S.ws && S.ws.readyState <= 1) return;     // ya conectando / conectado
  name = String(name || '').trim().slice(0, 16) || 'Soldado' + Math.floor(Math.random() * 900 + 100);
  try { localStorage.setItem('ldf_name', name); } catch {}
  A.initAudio();
  if (isTouch) {
    try { document.documentElement.requestFullscreen?.().then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {}); } catch {}
  }
  connect(name, room || qs.get('room') || '');
}
if ($('playBtn')) {
  $('playBtn').onclick = () => startPlay($('nameIn')?.value, '');
  $('nameIn')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('playBtn').click(); });
}
window.addEventListener('es:play', (e) => { const d = e.detail || {}; startPlay(d.name, d.room); });
{
  let auto = qs.get('autoplay') === '1';
  try { if (sessionStorage.getItem('es_autoplay')) auto = true; } catch {}
  if (auto) {
    const nm = (qs.get('local') === '1' && qs.get('name')) || lsGet('es_name') || 'Soldado' + Math.floor(Math.random() * 900 + 100);
    setTimeout(() => startPlay(nm, qs.get('room') || ''), 0);
  }
}

function loginMsg(text) {
  if ($('loginMsg')) $('loginMsg').textContent = text;
  else if (text && !/^Conectando/.test(text)) { alert(text); exitToMenu(); }
}
function connect(name, room) {
  loginMsg('Conectando…');
  S.name = name;
  // Partida local o en red privada: el destino lo fija la app de escritorio, nunca la URL de la página.
  const localMode = IS_LOCAL;
  const socketUrl = new URL('/', localMode ? qs.get('target') : (window.EASY_SERVER?.baseUrl || location.origin));
  socketUrl.protocol = socketUrl.protocol === 'https:' ? 'wss:' : 'ws:';
  if (room) socketUrl.searchParams.set('room', room);
  if (!localMode && window.EASY_SERVER?.version) socketUrl.searchParams.set('clientVersion', window.EASY_SERVER.version);
  const ws = new WebSocket(socketUrl);
  S.ws = ws;
  ws.onopen = () => {
    const token = localMode ? null : lsGet('es_token');   // sin cuenta ni progreso en partidas locales
    const j = { t: 'join', name };
    if (token) j.token = token;
    ws.send(JSON.stringify(j));
  };
  ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } onMsg(m); };
  ws.onclose = (e) => {
    if (S.dup) return;
    if (e.code === 4406) { location.href = '/app/'; return; }
    if (S.joined) { alert('Se perdió la conexión con el servidor.'); location.reload(); }
    else loginMsg('No se pudo conectar al servidor.');
  };
}
const send = (o) => { if (S.ws && S.ws.readyState === 1) S.ws.send(JSON.stringify(o)); };

// ------------------------------------------------------------------ pantallas
function deployCtx() {
  const allies=[];
  for(const r of S.remotes.values()) {
    const st=r.buf.at(-1);
    if(r.team===S.team&&r.alive&&st) allies.push({id:r.id,x:st.x,z:st.z,name:playerName(r.id)});
  }
  return { id:S.id, team:S.team, tickets:S.tickets, squads:S.squads, mark:activeSquadMark(), allies, send, flags:S.flags, flagDefs:FLAGS, bases:BASES, beacon:S.beacon, vehicles:[...S.vehs.values()].filter(v=>v.cur).map(v=>({id:v.id,type:v.type,team:v.team,x:v.cur.x,z:v.cur.z,seats:v.seats,destroyed:v.destroyed})) };
}
function openDeploy() {
  $('death').classList.add('hidden');
  showPause(false);
  H.openDeploy(deployCtx());
  A.setMusic('menu');
  setEnabled(false);
  if (document.pointerLockElement) document.exitPointerLock();
  $('touch').classList.add('hidden');
}
$('deployBtn').onclick = () => {
  A.initAudio(); A.playUi('deploy');
  const lo = H.currentLoadout();
  send({ t: 'deploy', ...lo });
  lockPointer();
};
$('teamBtn').onclick = () => send({ t: 'team' });
function ensurePauseInfo() {
  if ($('x-pauseinfo')) return;
  const t = document.querySelector('#pause .pTitle'); if (!t) return;
  const d = document.createElement('div'); d.id = 'x-pauseinfo'; d.className = 'x-pauseinfo';
  d.style.cssText = 'text-align:center;font-size:12px;color:var(--dim);letter-spacing:.1em;text-transform:uppercase';
  t.after(d);
  d.textContent = S.map ? `${S.map.name} · ${S.mode?.name || ''}${S.room ? ' · Sala ' + (S.room.name || S.room.id) : ''}` : '';
}
function showPause(v) {
  if (v && (!S.alive || H.deployOpen() || !$('roundEnd').classList.contains('hidden'))) return;
  ensurePauseInfo();
  $('pause').classList.toggle('hidden', !v);
  setEnabled(!v && S.alive);
}
$('resumeBtn').onclick = () => { showPause(false); lockPointer(); };
$('redeployBtn').onclick = () => { showPause(false); send({ t: 'suicide' }); };
const applyHudSettings = () => {
  $('hud').style.setProperty('--hs',settings.hudScale);
  $('fps').classList.toggle('hidden',!settings.showFps);
};
applyHudSettings();
bindMatchSettings(settings, next => {
  if (JSON.stringify(settings) === JSON.stringify(next)) return;
  Object.assign(settings,next);
  const {needsReload}=R.applyGraphics(settings);
  FX.applyGraphics(settings);
  A.setVolume(settings.vol); A.setVolumes({fx:settings.sfx,amb:settings.amb,music:settings.music});
  setAdsToggle(settings.adsToggle); setBindings(settings.bindings); applyHudSettings();
  if(needsReload) H.notify('El suavizado se aplicará al volver a abrir la partida.');
  void saveSettings();
}, $);
// Chat
$('chatIn').addEventListener('keydown', (e) => {
  e.stopPropagation();
  if (e.key === 'Enter') { const t = $('chatIn').value.trim(); if (t) send({ t: 'chat', m: t }); closeChat(); }
  if (e.key === 'Escape') closeChat();
});
function openChat() { $('chatBox').classList.remove('hidden'); $('chatIn').value = ''; setEnabled(false); setTimeout(() => $('chatIn').focus(), 0); }
function closeChat() {
  const was = !$('chatBox').classList.contains('hidden');
  $('chatBox').classList.add('hidden'); $('chatIn').blur();
  if (was) setEnabled(S.alive && !H.deployOpen() && $('pause').classList.contains('hidden') && $('roundEnd').classList.contains('hidden'));
}
// Orientación en móvil
function checkRotate() { $('rotateHint').classList.toggle('hidden', !(isTouch && innerHeight > innerWidth)); }
window.addEventListener('resize', checkRotate); checkRotate();

// ------------------------------------------------------------------ red: mensajes
function playerName(id) { return S.roster.get(id)?.name || (id === S.id ? S.name : '?'); }
function rosterInfo(id) { const r = S.roster.get(id); return r ? { id, name: r.name, team: r.team } : { id, name: '?', team: 0 }; }

// Construye (o reconstruye) el mundo de la sala y reinicia el estado local dependiente del mapa
function setRoom(map, mode, ticketMax) {
  clearWorldState();
  const w = initWorld(map.id, map.layout, map.vehiclePlan);
  S.w = w; S.map = map; S.mode = mode; S.ticketMax = ticketMax || mode?.tickets || 300;
  R.applyTheme(w.theme);
  R.buildWorld(w);
  A.setEnvironment(map.id);
  H.buildStaticMap(w);
  S.flags = w.flags.map(() => [-1, 0]);
  H.setRoomInfo({ map, mode, ticketMax: S.ticketMax, hasFlags: !!mode?.flags && w.flags.length > 0, room: S.room?.name || S.room?.id || '' });
  H.setTickets(S.tickets, S.ticketMax);
}
function clearWorldState() {
  S.pendingResult = null;
  for (const r of S.remotes.values()) removeRemote(r);
  S.remotes.clear();
  for (const v of S.vehs.values()) R.scene.remove(v.parts.group);
  S.vehs.clear();
  S.vehicle = null; S.myVeh = null; A.setEngine(false); A.stopVehicleSounds();
  S.beacon = null; removeBeacon();
  S.alive = false; S.flags = []; S.killerPos = null;
  FX.clearEffects(); R.destroyWorld();
  $('tbSeat')?.classList.add('hidden');
}

const activeSquadMark = () => S.squadMark?.until>nowS() ? S.squadMark : null;
function onMsg(m) {
  switch (m.t) {
    case 'welcome':
      S.id = m.id; S.team = m.team; S.joined = true; H.setMyTeam(S.team);
      if (m.account?.username) S.name = m.account.username;
      S.room = m.room || null;
      setRoom(m.map, m.mode, m.ticketMax ?? m.mode?.tickets);
      S.tickets = [m.tickets, m.tickets];
      H.setAccount(m.account);
      H.setUnlocked(m.unlocked);
      $('login')?.classList.add('hidden');
      $('hud').classList.remove('hidden');
      openDeploy();
      break;
    case 'newmap':
      S.alive = false;
      setRoom(m.map, m.mode, m.ticketMax ?? m.mode?.tickets);
      S.tickets = [m.tickets, m.tickets];
      break;
    case 'result':
      S.pendingResult = m;
      if (m.unlocked) H.setUnlocked(m.unlocked);
      { const a = H.getAccount(); if (a) H.setAccount({ ...a, level: m.level, xp: m.xp, xpIntoLevel: m.xpIntoLevel, xpToNext: m.xpToNext, rank: m.rank, credits: m.credits }); }
      if (!$('roundEnd').classList.contains('hidden')) H.showResult(m);
      break;
    case 'dup':
      S.dup = true;
      try { sessionStorage.removeItem('es_autoplay'); } catch {}
      try { S.ws.close(); } catch {}
      alert('Esta cuenta ya está conectada en la sala. Vuelves al menú.');
      exitToMenu();
      break;
    case 'full': loginMsg('El servidor está lleno.'); break;
    case 'teamset': S.team = m.team; H.setMyTeam(S.team); S.beacon = null; removeBeacon(); H.openDeploy(deployCtx()); H.notify(`Ahora estás en ${TEAMS[m.team].name}`); break;
    case 's': onSnap(m); break;
    case 'squads':
      S.squads=m.l;
      if(!S.squads.some(s=>s.n===S.squadMark?.sq&&s.m.includes(S.id))) S.squadMark=null;
      if(H.deployOpen()) H.refreshSquads(deployCtx());
      break;
    case 'squad_mark':
      S.squadMark=m.clear?null:{x:m.x,z:m.z,sq:m.sq,until:nowS()+m.ttl};
      break;
    case 'squad_err':
      H.notify(({spawn_blocked:'Aparición en escuadrón no segura; se usó la base.',squad_full:'El escuadrón está lleno.',not_leader:'Solo el líder puede marcar.'})[m.r] || 'No se pudo completar la acción de escuadrón.');
      break;
    case 'tank_err':
      H.notify(m.r==='no_rounds'?'Esa munición se agotó.':m.r==='no_charges'?'No quedan cargas.':'Sistema en recarga.');
      break;
    case 'ev': for (const e of m.l) onEvent(e); break;
    case 'roster':
      S.roster.clear();
      for (const [id, name, team, bot, kills, deaths, score, cls, squad] of m.l) S.roster.set(id, { id, name, team, bot, kills, deaths, score, cls, squad });
      break;
    case 'spawn': onSpawn(m); break;
    case 'dead': onDead(m); break;
    case 'hurt': {
      const dmg = m.d || 10;
      A.playHurt(S.hp);
      let rel = 0;
      if (m.f) {
        const a = Math.atan2(-(m.f[0] - S.me.x), -(m.f[1] - S.me.z));
        rel = -(wrap(a - viewYaw()));
        H.damageDir(rel, dmg);
      } else H.damageDir(0, dmg);
      S.shake = Math.max(S.shake, 0.12 + Math.min(0.3, dmg / 120));
      // empujón de la cámara: el golpe ladea la vista hacia el lado del que viene el disparo
      S.flinchP += Math.min(0.05, dmg * 0.0014); S.flinchR += (m.f ? Math.sin(rel) : (Math.random() - 0.5)) * Math.min(0.06, dmg * 0.0016);
      break;
    }
    case 'vhurt': S.shake = Math.max(S.shake, 0.35); A.playHurt(S.hp); H.damageDir(0, m.d || 20); break;
    case 'hitc':
      H.hitmarker(m.k ? 'kill' : m.h ? 'head' : 'hit', !!m.v);
      A.playHit(m.k ? 'kill' : m.h ? 'head' : 'hit', !!m.v);
      break;
    case 'pts': H.pointsFeed(m.n, m.r, m.k); break;
    case 'healed': H.notify(`Curado por ${m.by}`); A.playTone(660, 0.3, 0.25); break;
    case 'ammo':
      for (const k of Object.keys(W.slots)) { const sl = W.slots[k]; sl.reserve = WEAPONS[sl.id].reserve; }
      H.notify(`Munición recibida de ${m.by}`);
      break;
    case 'gadget': W.gadgetReady = nowS() + m.ready; break;
    case 'beacon': S.beacon = { x: m.p[0], y: m.p[1], z: m.p[2] }; placeBeacon(); H.notify('Baliza de despliegue colocada'); break;
    case 'corr': if (m.sq === S.sq) { S.me.x = m.p[0]; S.me.y = m.p[1]; S.me.z = m.p[2]; S.me.vy = 0; } break;
    case 'vcorr': if (S.myVeh && S.myVeh.id === m.id) { S.myVeh.x = m.p[0]; S.myVeh.y = m.p[1]; S.myVeh.z = m.p[2]; S.myVeh.yaw = m.yaw; S.myVeh.speed = 0; } break;
    case 'veh': enterVehicleLocal(m.id, m.seat, m.sq); break;
    case 'exitv':
      exitVehicleLocal();
      S.sq = m.sq; S.me.x = m.p[0]; S.me.y = m.p[1]; S.me.z = m.p[2]; S.me.vy = 0; S.me.yaw = m.yaw;
      break;
    case 'msg': H.notify(m.m); break;
    case 'pong': break;
  }
}

function onSpawn(m) {
  S.alive = true; S.sq = m.sq; S.hp = 100;
  S.me.x = m.p[0]; S.me.y = m.p[1]; S.me.z = m.p[2]; S.me.vx = S.me.vz = S.me.vy = 0;
  S.me.yaw = m.yaw; S.me.pitch = 0; S.me.crouch = false; S.me.onGround = true;
  setupLoadout(m.lo);
  H.closeDeploy(); A.setMusic('off');
  $('death').classList.add('hidden');
  $('touch').classList.toggle('hidden', !isTouch);
  setEnabled(true);
  I.ads = false; I.fire = false; syncAdsButton();
  if (m.veh) enterVehicleLocal(m.veh.id, m.veh.seat, m.sq);
  else exitVehicleLocal();
}

function onDead(m) {
  S.alive = false;
  exitVehicleLocal();
  setEnabled(false);
  I.fire = false; I.ads = false; syncAdsButton();
  $('touch').classList.add('hidden');
  $('scope').classList.add('hidden');
  S.deadAt = nowS();
  S.killerPos = m.p; closeChat(); A.playDeath(); A.stopVehicleSounds();
  S.flinchP = S.flinchR = S.kickP = 0;
  const killer = m.by >= 0 && m.by !== S.id ? playerName(m.by) : null;
  $('dthBy').innerHTML = killer
    ? `Te eliminó <b>${H.esc(killer)}</b> con ${H.esc(weaponLabel(m.w))}${m.hp ? ` · le quedaba ${m.hp} de salud` : ''}`
    : (m.w === 'suicide' ? 'Reapareciendo…' : `Muerte: ${H.esc(weaponLabel(m.w))}`);
  $('death').classList.remove('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
  setTimeout(() => { if (!S.alive && !S.roundOver) openDeploy(); }, m.w === 'suicide' ? 300 : 2600);
}

function setupLoadout(lo) {
  S.lo = lo;
  const P = WEAPONS[lo.pri], Sx = WEAPONS[lo.sec];
  W.slots = { primary: { id: lo.pri, mag: P.mag, reserve: P.reserve }, secondary: { id: lo.sec, mag: Sx.mag, reserve: Sx.reserve } };
  if (lo.cls === 'engineer') W.slots.gadget = { id: 'rpg', mag: 1, reserve: WEAPONS.rpg.reserve };
  W.cur = 'primary'; W.reloadUntil = 0; W.nextShot = 0; W.bloom = 0; W.swapUntil = nowS() + 0.4; W.grenades = 2;
  updateViewWeapon();
}
function curSlot() { return W.slots[W.cur]; }
function curDef() { return WEAPONS[curSlot()?.id] || WEAPONS.ar74; }
function curSight() { return W.cur === 'primary' ? S.lo.sight : 'iron'; }
function curMods() { return W.cur === 'primary' ? attachMods(S.lo) : attachMods(null); }
// Espera a los modelos GLB (máx. 1.5 s) antes del primer arma en primera persona; luego no vuelve a esperar
let modelsWaited = false;
const modelsGate = Promise.race([modelsReady, new Promise((r) => setTimeout(r, 1500))]).then(() => { modelsWaited = true; });
function updateViewWeapon() {
  if (!S.lo) return;
  if (!modelsWaited) { modelsGate.then(updateViewWeapon); return; }
  const sl = curSlot();
  if (W.cur === 'primary') R.setViewWeapon(sl.id, S.lo.sight, S.lo.barrel, S.lo.grip);
  else R.setViewWeapon(sl.id, 'iron', 'none', 'none');
}
function switchTo(slot) {
  if (!W.slots[slot] || W.cur === slot) return;
  W.cur = slot; W.reloadUntil = 0; W.swapUntil = nowS() + 0.45; W.needRelease = true;
  R.VMS.swap = 1; A.playSwap();
  updateViewWeapon();
}

// ------------------------------------------------------------------ snapshots e interpolación
function serverNow() { return nowS() + (S.serverOffset || 0); }

function onSnap(m) {
  if (!S.w) return;
  const t = nowS();
  const off = m.tm - t;
  if (S.serverOffset === null || Math.abs(off - S.serverOffset) > 0.5) S.serverOffset = off;
  else S.serverOffset = S.serverOffset * 0.95 + off * 0.05;
  S.you = m.you;
  S.hp = m.you[0];
  W.grenades = m.you[2];
  S.deadRemain = m.you[4];
  S.cannonCd = m.you[5];
  if (W.slots.gadget) {
    const sl = W.slots.gadget;
    const total = m.you[3];
    if (sl.mag + sl.reserve > total) { sl.reserve = Math.max(0, total - sl.mag); if (sl.mag > total) sl.mag = total; }
    else if (sl.mag + sl.reserve < total) sl.reserve = total - sl.mag;
  }
  S.flags = m.fl; S.tickets = m.tk; S.roundOver = !!m.ro;
  const seen = new Set();
  for (const a of m.pl) {
    const id = a[0];
    if (id === S.id) { S.prot = !!(a[7] & 16); if (S.team !== a[1]) { S.team = a[1]; H.setMyTeam(S.team); } continue; }
    seen.add(id);
    let r = S.remotes.get(id);
    if (!r || r.team !== a[1]) {
      if (r) removeRemote(r);
      r = { id, team: a[1], buf: [], soldier: null, tag: null, spot: null, lastPos: null, speed: 0 };
      S.remotes.set(id, r);
    }
    r.buf.push({ t: m.tm, x: a[2], y: a[3], z: a[4], yaw: a[5], pitch: a[6] });
    if (r.buf.length > 10) r.buf.shift();
    r.flags = a[7]; r.alive = !!(a[7] & 1); r.crouch = !!(a[7] & 2); r.spotted = !!(a[7] & 8);
    r.weapon = a[8]; r.veh = a[9];
  }
  for (const [id, r] of S.remotes) if (!seen.has(id)) { removeRemote(r); S.remotes.delete(id); }
  if (S.remotes.size > 80) { for (const [id, r] of S.remotes) if (!r.alive) { removeRemote(r); S.remotes.delete(id); } }
  for (const a of m.veh) {
    const [id, type, team, x, y, z, yaw, pitch, roll, ty, gp, my, mp, hp, s0, s1, destroyed, speed] = a;
    let v = S.vehs.get(id);
    if (!v || v.team !== team) {
      if (v) R.scene.remove(v.parts.group);
      v = { id, type, team, buf: [], parts: makeVehicle(type, team), cur: null };
      R.scene.add(v.parts.group);
      S.vehs.set(id, v);
    }
    v.buf.push({ t: m.tm, x, y, z, yaw, pitch, roll, ty, gp, my, mp, speed });
    if (v.buf.length > 10) v.buf.shift();
    if (!v.destroyed && destroyed) v.buf = [v.buf[v.buf.length - 1]];
    v.hp = hp; v.seats = [s0, s1]; v.destroyed = !!destroyed;
  }
  const alive = new Set();
  for (const [id, kind, x, y, z] of m.pr) { alive.add(id); FX.syncProjectile(id, kind, x, y, z); }
  FX.pruneProjectiles(alive);
  if (S.w) { H.setTickets(m.tk, S.ticketMax); H.setFlagsHud(m.fl, S.team); }
  if (H.deployOpen()) H.refreshDeploy(deployCtx());
}

function sample(buf, rt) {
  if (!buf.length) return null;
  if (rt <= buf[0].t) return buf[0];
  for (let i = buf.length - 1; i >= 0; i--) {
    if (buf[i].t <= rt) {
      const a = buf[i], b = buf[i + 1];
      if (!b) return a;
      const k = (rt - a.t) / (b.t - a.t || 1);
      const o = {};
      for (const key in a) {
        if (key === 't') continue;
        o[key] = (key === 'yaw' || key === 'ty' || key === 'my') ? lerpAngle(a[key], b[key], k) : lerp(a[key], b[key], k);
      }
      return o;
    }
  }
  return buf[buf.length - 1];
}

function disposeSprite(sp) {
  if (!sp) return;
  if (sp.parent) sp.parent.remove(sp);
  sp.material?.map?.dispose(); sp.material?.dispose();
}
// Libera lo que es propio de cada soldado (texturas de nombre, marcador, fogonazo); la geometría/materiales base son compartidos
function removeRemote(r) {
  if (!r.soldier) return;
  R.scene.remove(r.soldier.group);
  disposeSprite(r.tag); r.tag = null;
  if (r.spot) { r.spot.geometry.dispose(); r.spot.material.dispose(); r.spot = null; }
  const f = r.soldier.flash;
  if (f) { f.geometry?.dispose(); f.material?.dispose(); }
  r.soldier = null;
}

function ensureSoldier(r) {
  if (r.soldier) return;
  r.soldier = makeSoldier(r.team);
  R.scene.add(r.soldier.group);
  if (r.team === S.team) {
    const name = playerName(r.id);
    r.tag = textSprite(name, '#9cc4ff', 40);
    r.tag.scale.multiplyScalar(0.45);
    r.tag.position.y = 2.25;
    r.tagName = name;
    r.soldier.group.add(r.tag);
  } else {
    r.spot = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), M(0xff3030, true));
    r.spot.position.y = 2.25; r.spot.scale.y = 1.6;
    r.spot.material = new THREE.MeshBasicMaterial({ color: 0xff3030, depthTest: false });
    r.spot.renderOrder = 9;
    r.soldier.group.add(r.spot);
  }
}

function updateRemotes(dt) {
  const rt = serverNow() - 0.1;
  for (const r of S.remotes.values()) {
    const st = sample(r.buf, rt);
    const show = r.alive && r.veh < 0 && st;
    if (!show) { if (r.soldier) r.soldier.group.visible = false; continue; }
    ensureSoldier(r);
    const g = r.soldier.group;
    if (r.tag && r.tagName !== playerName(r.id) && playerName(r.id) !== '?') {
      disposeSprite(r.tag); r.tag = null;
      const name = playerName(r.id);
      r.tag = textSprite(name, '#9cc4ff', 40); r.tag.scale.multiplyScalar(0.45); r.tag.position.y = 2.25; r.tagName = name; g.add(r.tag);
    }
    const wasHidden = !g.visible;
    g.visible = true;
    const px = g.position.x, pz = g.position.z;
    g.position.set(st.x, st.y, st.z);
    g.rotation.y = st.yaw;
    const sp = wasHidden ? 0 : Math.hypot(st.x - px, st.z - pz) / Math.max(dt, 0.001);
    r.speed = lerp(r.speed, Math.min(sp, 9), 0.2);
    animateSoldier(r.soldier, r.speed, dt, r.crouch, st.pitch);
    r.soldier.rpg.visible = r.weapon === 'rpg';
    r.soldier.gun.visible = r.weapon !== 'rpg';
    if (r.spot) r.spot.visible = r.spotted;
    if (r.tag) {
      const d = Math.hypot(st.x - S.me.x, st.z - S.me.z);
      r.tag.visible = d < 70;
    }
    if (r.flashT > 0) { r.flashT -= dt; r.soldier.flash.visible = r.flashT > 0; r.soldier.flash.rotation.z = Math.random() * 3; }
  }
}

function updateVehicles(dt, t) {
  const rt = serverNow() - 0.1;
  for (const v of S.vehs.values()) {
    const P = v.parts;
    if (v.destroyed) { P.group.visible = false; continue; }
    P.group.visible = true;
    let st;
    const mine = S.myVeh && S.myVeh.id === v.id;
    if (mine) st = S.myVeh;
    else st = sample(v.buf, rt);
    if (!st) continue;
    v.cur = st;
    P.group.position.set(st.x, st.y, st.z);
    P.group.rotation.set(st.pitch, st.yaw, st.roll, 'YXZ');
    let mgYaw = st.my, mgPitch = st.mp;
    if (S.vehicle && S.vehicle.id === v.id && S.vehicle.seat === 1) { mgYaw = S.me.yaw; mgPitch = S.me.pitch; }
    if (P.turret) { P.turret.rotation.y = st.ty; P.gun.rotation.x = st.gp; }
    if (P.mg) {
      P.mg.rotation.y = wrap(mgYaw - st.yaw - (P.turret ? st.ty : 0));
      P.mgP.rotation.x = clamp(mgPitch, -0.4, 0.6);
    }
    // humo si está dañado
    const hpk = v.hp / VEHICLES[v.type].hp;
    if (hpk < 0.5) {
      const rate = hpk < 0.25 ? 14 : 7;
      if (Math.random() < dt * rate) FX.smokePuff([st.x + Math.sin(st.yaw) * 1.2, st.y + 1.8, st.z + Math.cos(st.yaw) * 1.2], hpk < 0.25 ? 1.4 : 0.8, true);
      if (hpk < 0.25 && Math.random() < dt * 9) FX.flamePuff([st.x, st.y + 1.5, st.z], 0.8);
    }
    // sonido del motor de vehículos ajenos
    if (!mine && (v.seats[0] >= 0)) {
      const sp = A.spatial(st.x, st.z, listener());
      const prev = v.prevPos || (v.prevPos = { x: st.x, z: st.z });
      const spd = Math.hypot(st.x - prev.x, st.z - prev.z) / Math.max(dt, 0.001);
      prev.x = st.x; prev.z = st.z;
      v.snd = lerp(v.snd || 0, Math.min(1, spd / VEHICLES[v.type].maxSpeed), 0.1);
      engineList.push({ id: v.id, d: sp.d, pan: sp.pan, ratio: v.snd, tank: v.type === 'tank' });
    }
  }
  A.updateVehicleSounds(engineList);
  engineList.length = 0;
}
const engineList = [];

// ------------------------------------------------------------------ superficies (impactos y pasos)
const BOX_SURF = { bld: 'concrete', hangar: 'metal', container: 'metal', car: 'metal', crane: 'metal', rock: 'rock', tree: 'wood', crate: 'crate', wall: 'concrete', sand: 'sand' };
function groundSurface() {
  switch (S.map?.id) {
    case 'dunas': return 'sand';
    case 'nieve': return 'snow';
    case 'ciudad': return 'concrete';
    case 'puerto': return 'concrete';
    default: return 'grass';
  }
}
function boxAtPoint(x, y, z, m = 0.35) {
  const w = getMap();
  if (!w) return null;
  for (const b of w.boxes) if (x > b.x0 - m && x < b.x1 + m && z > b.z0 - m && z < b.z1 + m && y > b.y0 - m && y < b.y1 + m) return b;
  return null;
}
function surfaceAtPoint(p) {
  const b = boxAtPoint(p[0], p[1], p[2]);
  if (b && p[1] > terrainHeight(p[0], p[2]) + 0.2) return BOX_SURF[b.k] || 'concrete';
  return groundSurface() === 'concrete' ? (S.map?.id === 'ciudad' ? 'concrete' : 'dirt') : groundSurface();
}
function stepSurface(x, y, z) {
  if (y > terrainHeight(x, z) + 0.35) { const b = boxAtPoint(x, y - 0.05, z, 0.05); if (b) return b.k === 'container' || b.k === 'hangar' || b.k === 'car' || b.k === 'crane' ? 'metal' : b.k === 'crate' || b.k === 'tree' ? 'wood' : b.k === 'rock' ? 'rock' : 'concrete'; }
  const g = groundSurface();
  if (S.map?.id === 'colinas' && Math.abs(Math.sin(x * 0.07) * Math.cos(z * 0.05)) < 0.3) return 'dirt';
  return g;
}
const unit3 = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
function nearPlayer(p) {
  for (const r of S.remotes.values()) {
    const g = r.soldier?.group;
    if (!g || !g.visible || !r.alive) continue;
    const pp = g.position;
    if (Math.abs(pp.x - p[0]) < 0.6 && Math.abs(pp.z - p[2]) < 0.6 && p[1] > pp.y - 0.1 && p[1] < pp.y + 2) return true;
  }
  return false;
}
// zumbido de bala: distancia mínima del segmento disparo→fin a mi cabeza
function whizCheck(o, en, shooter) {
  if (!S.alive || shooter === S.id) return;
  const t = nowS();
  if (t - S.whizAt < 0.08) return;
  const hx = S.me.x, hy = S.me.y + eyeHeight() - 0.1, hz = S.me.z;
  const dx = en[0] - o[0], dy = en[1] - o[1], dz = en[2] - o[2], len2 = dx * dx + dy * dy + dz * dz;
  if (len2 < 4) return;
  let k = ((hx - o[0]) * dx + (hy - o[1]) * dy + (hz - o[2]) * dz) / len2;
  if (k < 0.02 || k > 1) return;
  const cx = o[0] + dx * k, cy = o[1] + dy * k, cz = o[2] + dz * k;
  const d = Math.hypot(cx - hx, cy - hy, cz - hz);
  if (d > 3.2 || Math.hypot(cx - o[0], cz - o[2]) < 4) return;
  S.whizAt = t;
  // lado por el que pasa
  const rel = Math.atan2(-(cx - hx), -(cz - hz)) - viewYaw();
  A.playWhiz(Math.max(-1, Math.min(1, -Math.sin(wrap(rel)))), 1 - d / 3.2);
  if (d < 1.2) { S.shake = Math.max(S.shake, 0.08); H.suppress(1 - d / 1.2); }
}

// ------------------------------------------------------------------ eventos del servidor
function listener() { return { x: S.me.x, z: S.me.z, yaw: viewYaw() }; }
function onEvent(e) {
  switch (e.e) {
    case 'sh': {
      if (e.s === S.id) return;
      const L = listener();
      const sp = A.spatial(e.o[0], e.o[2], L);
      const model = WEAPONS[e.w]?.model || 'ar';
      A.playShot(model, sp.d, sp.pan, e.sl);
      const r = S.remotes.get(e.s);
      if (r) r.flashT = 0.06;
      const shooter = S.roster.get(e.s);
      const color = shooter && shooter.team !== S.team ? 0xffb070 : 0xfff0b8;
      if (sp.d < 160 && !e.sl) FX.flashLight(e.o[0], e.o[1], e.o[2], 0xffc070, sp.d < 40 ? 22 : 10, 0.06, 16);
      for (const en of e.en.slice(0, 3)) {
        if (Math.random() < (e.en.length > 1 ? 0.4 : 0.7)) FX.tracer(e.o, en, color);
        if (sp.d < 140) {
          const dir = unit3(en[0] - e.o[0], en[1] - e.o[1], en[2] - e.o[2]);
          const surf = nearPlayer(en) ? 'flesh' : surfaceAtPoint(en);
          FX.impact(en, surf, dir);
          if (sp.d < 70 && Math.random() < 0.6) { const si = A.spatial(en[0], en[2], L); A.playImpact(surf, si.d, si.pan); }
        }
        whizCheck(e.o, en, e.s);
      }
      break;
    }
    case 'k': {
      const killer = e.a >= 0 ? rosterInfo(e.a) : null;
      const victim = rosterInfo(e.v);
      H.killfeed(killer, victim, e.w, e.h, S.id);
      if (e.v !== S.id && S.remotes.has(e.v)) { const rv = S.remotes.get(e.v); const g = rv.soldier?.group; if (g && g.visible) { const pp = g.position; FX.impact([pp.x, pp.y + 1.2, pp.z], 'flesh', [0, 1, 0], 1.6); } }
      break;
    }
    case 'ex': {
      const L = listener();
      const sp = A.spatial(e.p[0], e.p[2], L);
      FX.explosion(e.p, e.k === 'gren' ? 0.8 : e.k === 'shell' ? 1.25 : 1);
      A.playExplosion(sp.d, sp.pan, e.k !== 'gren');
      if (sp.d < 40) { const k = (40 - sp.d) / 40; S.shake = Math.max(S.shake, k * k * 1.2 + 0.1); S.flinchP += k * 0.05; }
      break;
    }
    case 'vx': {
      const L = listener();
      const sp = A.spatial(e.p[0], e.p[2], L);
      FX.explosion(e.p, 2);
      FX.addFire(e.p, 18, 1.3);
      A.playExplosion(sp.d, sp.pan, true, 1.2);
      if (sp.d < 55) { const k = (55 - sp.d) / 55; S.shake = Math.max(S.shake, k * 1.4 + 0.15); S.flinchP += k * 0.06; }
      break;
    }
    case 'fire': {
      if (e.s === S.id && e.k !== 'gren') return;
      const sp = A.spatial(e.o[0], e.o[2], listener());
      A.playLaunch(e.k, sp.d, sp.pan);
      if (e.k !== 'gren') { for (let i = 0; i < 6; i++) FX.smokePuff([e.o[0], e.o[1], e.o[2]], 0.8, false); FX.muzzleFlash({ x: e.o[0], y: e.o[1], z: e.o[2] }, 0xffa050, 2); }
      break;
    }
    case 'cap': {
      const mine = e.tm === S.team;
      H.notify(`Bandera ${e.f} capturada por ${TEAMS[e.tm].name}`, mine ? '' : 'bad');
      A.playCapture(mine);
      break;
    }
    case 'neu': {
      const lost = e.tm === S.team;
      H.notify(`${lost ? 'Perdimos' : 'Neutralizada'} la bandera ${e.f}`, lost ? 'bad' : '');
      break;
    }
    case 'med': FX.ringPulse(e.p, 0x40ff70); A.playTone(740, 0.35, 0.2); break;
    case 'amm': FX.ringPulse(e.p, 0xffd040); A.playClick(); break;
    case 'msg': H.chatLine('•', 0, e.m); break;
    case 'chat': { const r = S.roster.get(e.s); H.chatLine(r?.name || '?', r?.team ?? 0, e.m); break; }
    case 'end': {
      const won = e.w === S.team;
      H.renderScoreboard(S.roster, S.id, false);
      H.showRoundEnd({ won, teamName: TEAMS[e.w]?.name || '?', mvp: playerName(e.mvp), secs: e.in, next: e.next, roster: S.roster, myId: S.id });
      if (S.pendingResult) H.showResult(S.pendingResult);
      setEnabled(false); I.fire = false;
      $('pause').classList.add('hidden'); closeChat();
      $('scope').classList.add('hidden');
      A.setEngine(false); A.setMusic(won ? 'win' : 'lose'); A.playStinger(won);
      if (document.pointerLockElement) document.exitPointerLock();
      break;
    }
    case 'round':
      H.hideRoundEnd(); S.pendingResult = null;
      S.alive = false; S.beacon = null; removeBeacon();
      exitVehicleLocal();
      openDeploy();
      H.notify('¡Nueva ronda!', 'big');
      break;
  }
}

function placeBeacon() {
  removeBeacon();
  S.beaconMesh = makeBeacon(S.team);
  S.beaconMesh.position.set(S.beacon.x, S.beacon.y, S.beacon.z);
  R.scene.add(S.beaconMesh);
}
function removeBeacon() { if (S.beaconMesh) { R.scene.remove(S.beaconMesh); S.beaconMesh = null; } }

// ------------------------------------------------------------------ vehículos (local)
function enterVehicleLocal(id, seat, sq) {
  const v = S.vehs.get(id);
  S.vehicle = { id, seat };
  S.sq = sq;
  I.ads = false; syncAdsButton();
  const cur = v?.cur || (v && sample(v.buf, serverNow() - 0.1)) || { x: S.me.x, y: S.me.y, z: S.me.z, yaw: S.me.yaw, pitch: 0, roll: 0, ty: 0, gp: 0 };
  if (seat === 0) {
    S.myVeh = { id, type: v?.type || 'jeep', x: cur.x, y: cur.y, z: cur.z, yaw: cur.yaw, pitch: cur.pitch || 0, roll: cur.roll || 0, ty: cur.ty || 0, gp: cur.gp || 0, speed: 0 };
    S.camYaw = cur.yaw; S.camPitch = 0.12;
  } else {
    S.myVeh = null;
    S.me.yaw = cur.yaw; S.me.pitch = 0;
  }
  A.setEngine(true, 0, v?.type === 'tank');
  $('tbSeat').classList.toggle('hidden', !isTouch);
}
function exitVehicleLocal() {
  if (!S.vehicle) return;
  S.vehicle = null; S.myVeh = null;
  A.setEngine(false);
  $('tbSeat').classList.add('hidden');
}
function nearestEnterable() {
  let best = null, bd = 1e9;
  for (const v of S.vehs.values()) {
    if (v.destroyed || !v.cur) continue;
    const def = VEHICLES[v.type];
    const d = Math.hypot(v.cur.x - S.me.x, v.cur.z - S.me.z);
    if (d > def.radius + 3.2 || d >= bd) continue;
    const free = v.seats.findIndex((s, i) => s < 0 && (i !== 0 || H.canDrive(v.type)));
    if (free < 0) continue;
    const occupied = v.seats.some((s) => s >= 0);
    if (occupied && v.team !== S.team) continue;
    best = { v, seat: free }; bd = d;
  }
  return best;
}

function updateDriver(dt, t) {
  const v = S.myVeh;
  const def = VEHICLES[v.type];
  const sens = settings.sens * (isTouch ? 0.0042 : 0.0022);
  S.camYaw = wrap(S.camYaw - I.lookDX * sens);
  S.camPitch = clamp(S.camPitch - I.lookDY * sens * (settings.invert ? -1 : 1), -0.45, 0.7);
  const thr = I.my, steer = I.mx;
  const maxF = def.maxSpeed * (v.type === 'jeep' && I.sprint ? 1.15 : 1);
  if (thr > 0.05) v.speed += def.accel * thr * dt * (v.speed < 0 ? 2.5 : 1);
  else if (thr < -0.05) v.speed += def.accel * thr * dt * (v.speed > 0 ? 2.5 : 1);
  else v.speed *= Math.max(0, 1 - 1.3 * dt);
  // pendientes
  const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
  v.speed -= Math.sin(v.pitch) * 9 * dt;
  v.speed = clamp(v.speed, -def.reverse, maxF);
  if (v.type === 'tank') v.yaw = wrap(v.yaw - steer * def.turn * dt);
  else {
    const f = clamp(Math.abs(v.speed) / 6, 0, 1);
    v.yaw = wrap(v.yaw - steer * def.turn * dt * f * Math.sign(v.speed || 1));
  }
  const s = { x: v.x + fx * v.speed * dt, y: v.y, z: v.z + fz * v.speed * dt };
  if (collideCircle(s, def.radius * 0.85, 2.2)) v.speed *= 0.7;
  for (const o of S.vehs.values()) {
    if (o.id === v.id || o.destroyed || !o.cur) continue;
    const od = VEHICLES[o.type];
    const dx = s.x - o.cur.x, dz = s.z - o.cur.z, d = Math.hypot(dx, dz), min = def.radius * 0.8 + od.radius * 0.8;
    if (d < min && d > 0.01) { s.x += dx / d * (min - d); s.z += dz / d * (min - d); v.speed *= 0.6; }
  }
  const lim = S.w.limit;
  v.x = clamp(s.x, -lim, lim); v.z = clamp(s.z, -lim, lim);
  const rx = Math.cos(v.yaw), rz = -Math.sin(v.yaw);
  const hF = terrainHeight(v.x + fx * def.hz, v.z + fz * def.hz), hB = terrainHeight(v.x - fx * def.hz, v.z - fz * def.hz);
  const hR = terrainHeight(v.x + rx * def.hx, v.z + rz * def.hx), hL = terrainHeight(v.x - rx * def.hx, v.z - rz * def.hx);
  const targetY = Math.max(terrainHeight(v.x, v.z), (hF + hB + hR + hL) / 4);
  v.y = lerp(v.y, targetY, Math.min(1, dt * 15));
  v.pitch = lerp(v.pitch, Math.atan2(hF - hB, 2 * def.hz), Math.min(1, dt * 8));
  v.roll = lerp(v.roll, Math.atan2(hR - hL, 2 * def.hx), Math.min(1, dt * 8));
  S.me.x = v.x; S.me.y = v.y + 1; S.me.z = v.z;
  A.setEngine(true, Math.abs(v.speed) / def.maxSpeed, v.type === 'tank');
  // torreta del tanque: apunta adonde mira la cámara
  if (v.type === 'tank') {
    const veh = S.vehs.get(v.id);
    const cam = R.camera;
    const [dx, dy, dz] = dirFromAngles(S.camYaw, S.camPitch);
    const tt = raycast(cam.position.x, cam.position.y, cam.position.z, dx, dy, dz, 350, 2);
    S.vehicleRange = tt < 350 ? tt : null;
    const aim = [cam.position.x + dx * tt, cam.position.y + dy * tt, cam.position.z + dz * tt];
    S.aimPoint = aim;
    if (veh) {
      veh.parts.group.updateMatrixWorld(true);
      const piv = veh.parts.gun.getWorldPosition(new THREE.Vector3());
      const wx = aim[0] - piv.x, wy = aim[1] - piv.y, wz = aim[2] - piv.z;
      const desYaw = Math.atan2(-wx, -wz);
      const desPitch = Math.atan2(wy, Math.hypot(wx, wz)) - v.pitch;
      const dty = wrap(desYaw - v.yaw - v.ty);
      v.ty = wrap(v.ty + clamp(dty, -1.3 * dt, 1.3 * dt));
      v.gp = clamp(v.gp + clamp(desPitch - v.gp, -0.8 * dt, 0.8 * dt), -0.15, 0.35);
      if (I.fire && S.cannonCd <= 0 && !S.roundOver && (!S.you[7] || S.you[7][S.you[6] === 'ap' ? 1 : 0] > 0)) {
        const mz = veh.parts.muzzle.getWorldPosition(new THREE.Vector3());
        const dir = mz.clone().sub(piv).normalize();
        send({ t: 'proj', k: 'shell', o: [r2(mz.x), r2(mz.y), r2(mz.z)], d: [dir.x, dir.y, dir.z].map((c) => Math.round(c * 1000) / 1000) });
        S.cannonCd = TANK_AMMO[S.you[6]]?.reload || VEHICLES.tank.cannonReload;
        A.playLaunch('shell', 0, 0);
        S.shake = Math.max(S.shake, 0.6); S.flinchP += 0.03;
        FX.muzzleFlash(mz, 0xffa050, 3.5);
        for (let i = 0; i < 12; i++) FX.smokePuff([mz.x + dir.x * 1.5, mz.y + dir.y * 1.5, mz.z + dir.z * 1.5], 0.7, false);
        FX.impact([mz.x, mz.y, mz.z], 'dirt', [0, 1, 0], 1.5);
      }
    }
  } else {
    if (consume('jump')) A.playHorn(); // claxon
  }
  if (S.cannonCd > 0) S.cannonCd -= dt;
}

function updateGunner(dt, t) {
  const sens = settings.sens * (isTouch ? 0.0042 : 0.0022);
  S.me.yaw = wrap(S.me.yaw - I.lookDX * sens);
  S.me.pitch = clamp(S.me.pitch - I.lookDY * sens * (settings.invert ? -1 : 1), -0.4, 0.6);
  const v = S.vehs.get(S.vehicle.id);
  if (!v || !v.cur) return;
  S.me.x = v.cur.x; S.me.y = v.cur.y + 1; S.me.z = v.cur.z;
  const w = WEAPONS.vmg;
  if (I.fire && t >= W.nextShot && !S.roundOver) {
    W.nextShot = t + 60 / w.rpm;
    v.parts.group.updateMatrixWorld(true);
    const mz = v.parts.mgMuzzle.getWorldPosition(new THREE.Vector3());
    const cam = R.camera;
    const [dx, dy, dz] = dirFromAngles(S.me.yaw, S.me.pitch);
    const tt = raycast(cam.position.x, cam.position.y, cam.position.z, dx, dy, dz, 400, 2);
    const ax = cam.position.x + dx * tt - mz.x, ay = cam.position.y + dy * tt - mz.y, az = cam.position.z + dz * tt - mz.z;
    const yaw = Math.atan2(-ax, -az), pitch = Math.atan2(ay, Math.hypot(ax, az));
    fireBullets('vmg', w, mz, yaw, pitch, w.hip, mz);
    A.playShot('lmg', 0, 0, false);
    FX.muzzleFlash(mz, 0xffc070, 1.2);
    S.me.pitch += w.recoil * D2R * 0.5;
    S.shake = Math.max(S.shake, 0.08);
  }
}

// ------------------------------------------------------------------ disparo
const tmpMuzzle = new THREE.Vector3(), tmpEject = new THREE.Vector3();
function fireBullets(wid, w, eye, baseYaw, basePitch, spreadDeg, muzzle) {
  const pellets = w.pellets || 1;
  const hits = [], ends = [];
  for (let p = 0; p < pellets; p++) {
    const a = Math.random() * Math.PI * 2, rr = spreadDeg * D2R * Math.sqrt(Math.random());
    const [dx, dy, dz] = dirFromAngles(baseYaw + Math.cos(a) * rr, basePitch + Math.sin(a) * rr);
    const maxT = 450;
    let t = raycast(eye.x, eye.y, eye.z, dx, dy, dz, maxT, 1);
    let hit = null;
    for (const r of S.remotes.values()) {
      if (!r.alive || r.team === S.team || r.veh >= 0 || !r.soldier || !r.soldier.group.visible) continue;
      const pp = r.soldier.group.position;
      if (Math.abs(pp.x - eye.x) > t + 2 && Math.abs(pp.z - eye.z) > t + 2) continue;
      const res = rayPlayer(eye.x, eye.y, eye.z, dx, dy, dz, pp.x, pp.y, pp.z, r.crouch);
      if (res && res.t < t) { t = res.t; hit = { i: r.id, h: res.head ? 1 : 0 }; }
    }
    let vehHit = false;
    for (const v of S.vehs.values()) {
      if (v.destroyed || !v.cur) continue;
      if (S.vehicle && S.vehicle.id === v.id) continue;
      const tv = rayVehicle(eye.x, eye.y, eye.z, dx, dy, dz, v.cur, VEHICLES[v.type]);
      if (tv < t) {
        t = tv;
        const occupied = v.seats.some((s) => s >= 0);
        hit = (v.team !== S.team || !occupied) ? { v: v.id } : null;
        vehHit = true;
      }
    }
    const end = [eye.x + dx * t, eye.y + dy * t, eye.z + dz * t];
    ends.push(end.map(r2));
    if (hit) hits.push(hit);
    if (t < maxT) {
      if (hit && hit.i) FX.impact(end, 'flesh', [dx, dy, dz]);
      else {
        const surf = vehHit ? 'metal' : surfaceAtPoint(end);
        FX.impact(end, surf, [dx, dy, dz], pellets > 1 ? 0.7 : 1);
        if (p < 2) { const L = listener(); const si = A.spatial(end[0], end[2], L); if (si.d < 80) A.playImpact(surf, si.d, si.pan); }
      }
    }
    if (p < 4 && (pellets === 1 || Math.random() < 0.6)) FX.tracer([muzzle.x, muzzle.y, muzzle.z], end, 0xfff0b8);
  }
  send({ t: 'shot', w: wid, o: [r2(eye.x), r2(eye.y), r2(eye.z)], en: ends, hits });
}

function eyeHeight() { return S.me.crouch ? PL.crouchEye : PL.eye; }

function currentSpread(w, mods, moving) {
  let s = S.ads > 0.6 ? w.ads * mods.adsMult : w.hip * mods.hipMult;
  s += moving * (S.ads > 0.6 ? 0.25 : 1.1);
  if (!S.me.onGround) s += 3;
  if (S.me.crouch) s *= 0.75;
  return s + W.bloom;
}

function updateWeapons(dt, t, moving) {
  const sl = curSlot();
  if (!sl) return;
  const w = WEAPONS[sl.id];
  const mods = curMods();
  // recarga
  if (W.reloadUntil && t >= W.reloadUntil) {
    const need = w.mag - sl.mag, take = Math.min(need, sl.reserve);
    sl.mag += take; sl.reserve -= take; W.reloadUntil = 0;
  }
  const startReload = () => {
    if (W.reloadUntil || sl.mag >= w.mag || sl.reserve <= 0) return;
    W.reloadUntil = t + w.reload; W.reloadStart = t; W.reloadDur = w.reload;
    const m = w.model;
    A.playReload(m === 'shotgun' ? 'shotgun' : m === 'revolver' ? 'revolver' : m === 'rpg' ? 'rpg' : m === 'sniper' || m === 'dmr' ? 'bolt' : 'mag', w.reload);
  };
  if (consume('reload')) startReload();
  if (consume('swap')) {
    const order = ['primary', 'secondary'].concat(W.slots.gadget ? ['gadget'] : []);
    switchTo(order[(order.indexOf(W.cur) + 1) % order.length]);
  }
  if (consume('primary')) switchTo('primary');
  if (consume('secondary')) switchTo('secondary');
  if (consume('gadgetWeapon') && W.slots.gadget) switchTo('gadget');
  if (consume('gadget')) {
    if (S.lo.cls === 'engineer') switchTo(W.cur === 'gadget' ? 'primary' : 'gadget');
    else if (t >= W.gadgetReady) { send({ t: 'gadget' }); W.gadgetReady = t + 1; }
    else H.notify(`${GADGETS[CLASSES[S.lo.cls].gadget].name}: ${Math.ceil(W.gadgetReady - t)} s`);
  }
  if (consume('grenade')) {
    if (W.grenades > 0) {
      const [dx, dy, dz] = dirFromAngles(S.me.yaw, S.me.pitch + 0.22);
      const ey = S.me.y + eyeHeight();
      send({ t: 'proj', k: 'gren', o: [r2(S.me.x + dx * 0.5), r2(ey), r2(S.me.z + dz * 0.5)], d: [dx, dy, dz].map((c) => Math.round(c * 1000) / 1000) });
      W.grenades--; R.VMS.swap = 0.6; A.playLaunch('gren', 0, 0); W.throwUntil = t + 0.4;
    } else H.notify('Sin granadas');
  }
  // disparo
  const busy = t < W.swapUntil || W.reloadUntil > 0 || S.me.sprint;
  if (!I.fire) { W.needRelease = false; W.clicked = false; }
  let shots = 0;
  while (I.fire && !busy && t >= W.nextShot && shots < 3 && !S.roundOver) {
    if (!w.auto && W.needRelease && !isTouch) break;
    if (sl.mag <= 0) {
      if (!W.clicked) { A.playClick(); W.clicked = true; }
      startReload();
      break;
    }
    const interval = (60 / w.rpm) * (isTouch && !w.auto ? 1.15 : 1);
    W.nextShot = t - W.nextShot < interval ? W.nextShot + interval : t + interval;
    W.needRelease = true;
    sl.mag--; shots++;
    const eye = { x: S.me.x, y: S.me.y + eyeHeight(), z: S.me.z };
    R.vmMuzzleWorld(tmpMuzzle);
    if (w.proj) {
      const [dx, dy, dz] = dirFromAngles(S.me.yaw, S.me.pitch);
      send({ t: 'proj', k: 'rpg', o: [r2(eye.x + dx * 0.7), r2(eye.y - 0.05), r2(eye.z + dz * 0.7)], d: [dx, dy, dz].map((c) => Math.round(c * 1000) / 1000) });
      A.playLaunch('rpg', 0, 0);
      S.shake = Math.max(S.shake, 0.4); S.flinchP += 0.03;
      FX.muzzleFlash(tmpMuzzle, 0xffa050, 2.5);
      for (let i = 0; i < 8; i++) FX.smokePuff([tmpMuzzle.x - dx * 1.2, tmpMuzzle.y - 0.2, tmpMuzzle.z - dz * 1.2], 0.5, false);
    } else {
      fireBullets(sl.id, w, eye, S.me.yaw, S.me.pitch, currentSpread(w, mods, moving), tmpMuzzle);
      A.playShot(w.model, 0, 0, mods.silent);
      if (!mods.silent) FX.muzzleFlash(tmpMuzzle, 0xffc070, w.model === 'sniper' || w.model === 'shotgun' ? 1.5 : w.model === 'pistol' ? 0.8 : 1);
      FX.muzzleSmoke(tmpMuzzle, w.model === 'sniper' || w.model === 'lmg' ? 1.5 : 1);
      if (w.model !== 'shotgun' || sl.mag > 0) {
        R.vmEjectWorld(tmpEject);
        const rx = Math.cos(S.me.yaw), rz = -Math.sin(S.me.yaw);
        FX.casing(tmpEject, { x: rx, z: rz }, { x: 0, z: 0 }, w.model === 'shotgun' ? 0xc03030 : 0xc9a24a, w.model === 'shotgun' ? 1.8 : w.model === 'sniper' ? 1.5 : 1);
      }
    }
    R.vmFlash();
    const rec = w.recoil * mods.recoilMult * (S.ads > 0.6 ? 0.75 : 1) * (S.me.crouch ? 0.85 : 1);
    // el retroceso se aplica suavizado (kickP): sube la mira y se recupera una parte sola
    const dp = rec * D2R * (0.7 + Math.random() * 0.4);
    S.me.pitch = clamp(S.me.pitch + dp * 0.55, -1.5, 1.5);
    S.kickP += dp * 0.45;
    S.me.yaw += (Math.random() - 0.5) * 2 * w.recoilX * D2R * mods.recoilMult;
    W.bloom = Math.min(6, W.bloom + (S.ads > 0.6 ? w.recoil * 0.12 : w.recoil * 0.5));
    R.VMS.kick = Math.min(1.4, R.VMS.kick + (w.recoil > 1.5 ? 1.2 : 0.8)); R.VMS.kickX = (Math.random() - 0.5) * 2;
    S.shake = Math.max(S.shake, Math.min(0.2, 0.04 + w.recoil * 0.03));
    if (sl.mag === 0 && sl.reserve > 0 && w.proj) { W.reloadUntil = t + w.reload; }
  }
  if (sl.mag === 0 && !I.fire && sl.reserve > 0 && !W.reloadUntil && t > W.nextShot + 0.15) startReload();
  W.bloom = Math.max(0, W.bloom - dt * 7);
}

// ------------------------------------------------------------------ jugador a pie
function updateFoot(dt, t) {
  const me = S.me;
  const w = curDef();
  const sight = SIGHTS[curSight()] || SIGHTS.iron;
  const zoom = 1 + (sight.zoom - 1) * S.ads;
  const sens = settings.sens * (isTouch ? 0.0042 : 0.0022) / zoom;
  me.yaw = wrap(me.yaw - I.lookDX * sens);
  me.pitch = clamp(me.pitch - I.lookDY * sens * (settings.invert ? -1 : 1), -1.45, 1.45);
  if (consume('crouch')) me.crouch = !me.crouch;
  if (consume('jump') && me.onGround) { me.vy = PL.jump; me.crouch = false; }
  const wantSprint = I.sprint && I.my > 0.3 && !me.crouch && !I.fire;
  me.sprint = wantSprint;
  const reloading = W.reloadUntil > 0;
  const adsWanted = I.ads && !me.sprint && !reloading && t >= W.swapUntil;
  S.ads = clamp(S.ads + (adsWanted ? 1 : -1) * dt * 7, 0, 1);
  let speed = me.sprint ? PL.sprint : me.crouch ? PL.crouchSpeed : S.ads > 0.5 ? PL.adsSpeed : PL.walk;
  speed *= w.speed || 1;
  const fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw), rx = Math.cos(me.yaw), rz = -Math.sin(me.yaw);
  let wx = rx * I.mx + fx * I.my, wz = rz * I.mx + fz * I.my;
  const wl = Math.hypot(wx, wz);
  if (wl > 1) { wx /= wl; wz /= wl; }
  const acc = me.onGround ? 12 : 2.5;
  me.vx = lerp(me.vx, wx * speed, Math.min(1, acc * dt));
  me.vz = lerp(me.vz, wz * speed, Math.min(1, acc * dt));
  const h = me.crouch ? PL.crouchHeight : PL.height;
  moveCharacter(me, me.vx, me.vz, dt, PL.radius, h);
  // empujar fuera de los vehículos
  for (const v of S.vehs.values()) {
    if (v.destroyed || !v.cur) continue;
    const r = VEHICLES[v.type].radius * 0.85;
    const dx = me.x - v.cur.x, dz = me.z - v.cur.z, d = Math.hypot(dx, dz);
    if (d < r && d > 0.01 && Math.abs(me.y - v.cur.y) < 2.5) { me.x += dx / d * (r - d); me.z += dz / d * (r - d); }
  }
  const hspeed = Math.hypot(me.vx, me.vz);
  const moving = hspeed / PL.walk;
  R.VMS.bob += dt * hspeed * 1.6 * (me.onGround ? 1 : 0);
  S.bobT += dt * hspeed * 1.25 * (me.onGround ? 1 : 0);
  R.VMS.sprint = lerp(R.VMS.sprint, me.sprint ? 1 : 0, dt * 8);
  R.VMS.ads = S.ads;
  R.VMS.crouch = lerp(R.VMS.crouch, me.crouch ? 1 : 0, dt * 8);
  R.VMS.swayX = lerp(R.VMS.swayX, clamp(-I.lookDX * 0.0006, -0.04, 0.04), dt * 10);
  R.VMS.swayY = lerp(R.VMS.swayY, clamp(I.lookDY * 0.0006, -0.04, 0.04), dt * 10);
  S.lean = lerp(S.lean, clamp(I.mx * (hspeed / PL.walk), -1, 1), dt * 7);
  // pasos según superficie (cada ciclo de bob) y aterrizaje
  if (me.onGround && hspeed > 1.2 && !me.crouch || (me.onGround && hspeed > 1.6)) {
    S.stepAcc += dt * hspeed;
    const stride = me.sprint ? 2.5 : me.crouch ? 1.9 : 2.0;
    if (S.stepAcc >= stride) { S.stepAcc = 0; A.playStep(stepSurface(me.x, me.y, me.z), me.sprint ? 1.3 : me.crouch ? 0.45 : 0.85); }
  } else if (!me.onGround) S.stepAcc = 0;
  if (me.onGround && !S.wasGround) {
    const hard = clamp(-S.lastVy / 14, 0, 1.4);
    if (hard > 0.15) { A.playLand(stepSurface(me.x, me.y, me.z), hard); R.VMS.land = Math.min(1, hard); S.flinchP -= hard * 0.03; S.shake = Math.max(S.shake, hard * 0.15); }
  }
  S.wasGround = me.onGround; S.lastVy = me.vy;
  updateWeapons(dt, t, moving);
  R.VMS.kick = Math.max(0, R.VMS.kick - dt * 9);
  R.VMS.kickX *= Math.max(0, 1 - dt * 8);
  R.VMS.land = Math.max(0, R.VMS.land - dt * 5);
  R.VMS.swap = Math.max(0, R.VMS.swap - dt * (W.cur === 'gadget' ? 2.5 : 3));
  R.VMS.reload = lerp(R.VMS.reload, W.reloadUntil > 0 ? 1 : 0, dt * 9);
  R.VMS.reloadT = W.reloadUntil > 0 ? clamp((t - (W.reloadStart || t)) / (W.reloadDur || 2), 0, 1) : 0;
  // el retroceso almacenado sube la mira de forma suave
  if (S.kickP !== 0) { const take = S.kickP * Math.min(1, dt * 22); S.kickP -= take; me.pitch = clamp(me.pitch + take, -1.45, 1.45); }
  // cámara: sacudidas por golpes se recuperan solas
  S.flinchP = lerp(S.flinchP, 0, Math.min(1, dt * 9)); S.flinchR = lerp(S.flinchR, 0, Math.min(1, dt * 7));
  return zoom;
}

// ------------------------------------------------------------------ cámara
function viewYaw() { return S.myVeh ? S.camYaw : S.me.yaw; }
function updateCamera(dt, t, zoom) {
  const cam = R.camera;
  let fov = settings.fov;
  const shake = S.shake;
  S.shake = Math.max(0, S.shake - dt * 1.8);
  const sx = (Math.random() - 0.5) * shake * 0.06, sy = (Math.random() - 0.5) * shake * 0.06;
  if (!S.alive) {
    // cámara espectador
    if (S.killerPos && t - S.deadAt < 6) {
      const k = S.killerPos;
      cam.position.lerp(new THREE.Vector3(S.me.x, S.me.y + 3.5, S.me.z), 0.1);
      cam.lookAt(k[0], k[1] + 1.2, k[2]);
    } else {
      const a = t * 0.04;
      const rad = S.w ? S.w.limit * 0.7 : 140;
      cam.position.set(Math.cos(a) * rad, 70, Math.sin(a) * rad);
      cam.lookAt(0, 0, 0);
    }
    cam.fov = 70;
  } else if (S.myVeh) {
    const def = VEHICLES[S.myVeh.type];
    const v = S.myVeh;
    const [dx, dy, dz] = dirFromAngles(S.camYaw, S.camPitch);
    const tx = v.x, ty = v.y + def.camH, tz = v.z;
    let cx = tx - dx * def.camDist, cy = ty - dy * def.camDist + 1, cz = tz - dz * def.camDist;
    const g = terrainHeight(cx, cz) + 0.6;
    if (cy < g) cy = g;
    cam.position.set(cx + sx, cy + sy, cz);
    cam.rotation.set(S.camPitch, S.camYaw, 0);
  } else if (S.vehicle && S.vehicle.seat === 1) {
    const v = S.vehs.get(S.vehicle.id);
    if (v) {
      v.parts.group.updateMatrixWorld(true);
      const p = v.parts.mg.getWorldPosition(new THREE.Vector3());
      const [dx, dy, dz] = dirFromAngles(S.me.yaw, S.me.pitch);
      cam.position.set(p.x - dx * 2.4 + sx, p.y + 1.0 + sy, p.z - dz * 2.4);
      cam.rotation.set(S.me.pitch, S.me.yaw, 0);
    }
  } else {
    cam.position.set(S.me.x + sx, S.me.y + lerp(cam.userData.eye ?? PL.eye, eyeHeight(), 1) + sy, S.me.z);
    cam.userData.eye = lerp(cam.userData.eye ?? PL.eye, eyeHeight(), Math.min(1, dt * 12));
    // balanceo de cabeza al caminar/correr (se atenúa al apuntar)
    const hs = Math.hypot(S.me.vx, S.me.vz), bobK = S.me.onGround ? Math.min(1, hs / PL.sprint) * (1 - S.ads * 0.8) : 0;
    const bobY = Math.sin(S.bobT * 2) * 0.028 * bobK * (S.me.sprint ? 1.5 : 1);
    const bobX = Math.cos(S.bobT) * 0.014 * bobK;
    const yawS = S.me.yaw;
    cam.position.y = S.me.y + cam.userData.eye + sy + bobY;
    cam.position.x += Math.cos(yawS) * bobX; cam.position.z += -Math.sin(yawS) * bobX;
    // inclinación lateral al moverse de lado + golpes recibidos + temblor
    const roll = -S.lean * 0.012 + S.flinchR + (Math.random() - 0.5) * shake * 0.02 + Math.sin(S.bobT) * 0.004 * bobK;
    cam.rotation.set(S.me.pitch + S.flinchP + (Math.random() - 0.5) * shake * 0.012, S.me.yaw, roll);
    fov = settings.fov / zoom;
    if (S.me.sprint) fov += 5;
    fov += S.kickFov || 0;
  }
  S.kickFov = lerp(S.kickFov || 0, 0, Math.min(1, dt * 10));
  if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = lerp(cam.fov, fov, Math.min(1, dt * 14)); cam.updateProjectionMatrix(); }
  R.followSun(cam.position.x, cam.position.z);
}


const info_hasFlags = () => !!S.mode?.flags && FLAGS.length > 0;
// Marcadores 3D proyectados: banderas, enemigos detectados ("spotted"), baliza
const _mk = new THREE.Vector3();
let lastMarkers = 0;
function drawWorldMarkers(t) {
  if (t - lastMarkers < 0.033) return;
  lastMarkers = t;
  if (!S.alive) { H.drawMarkers([]); return; }
  const out = [];
  const proj = (x, y, z, kind, label, color) => {
    _mk.set(x, y, z).project(R.camera);
    const dist = Math.hypot(x - S.me.x, z - S.me.z);
    out.push({ sx: (_mk.x + 1) / 2 * innerWidth, sy: (1 - _mk.y) / 2 * innerHeight, behind: _mk.z > 1, kind, label, color, dist });
  };
  if (info_hasFlags()) FLAGS.forEach((f, i) => { const o = S.flags[i] ? S.flags[i][0] : -1; proj(f.x, terrainHeight(f.x, f.z) + 13, f.z, 'flag', f.id, o === 0 ? '#4f8ff7' : o === 1 ? '#f05252' : '#dddddd'); });
  for (const r of S.remotes.values()) {
    if (!r.alive || r.team === S.team || !r.spotted || !r.soldier || !r.soldier.group.visible) continue;
    const p = r.soldier.group.position;
    proj(p.x, p.y + 2.45, p.z, 'enemy', '', '#ff3b3b');
  }
  if (S.beacon) proj(S.beacon.x, S.beacon.y + 1.6, S.beacon.z, 'beacon', 'BALIZA', '#9ff');
  H.drawMarkers(out);
}
// Cuánto "encerrado" está el jugador: edificios cercanos en varias direcciones → reverb corta y ambiente apagado
let lastEncl = 0;
function updateEnclosure(t) {
  if (t - lastEncl < 0.3) return;
  lastEncl = t;
  if (!S.alive) { A.setEnclosure(0); return; }
  const w = getMap();
  if (!w) return;
  let hits = 0;
  const ey = S.me.y + 1.2;
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4, dx = Math.cos(a), dz = Math.sin(a);
    const d = raycast(S.me.x, ey, S.me.z, dx, 0, dz, 14, 3);
    if (d < 13.9) hits++;
  }
  const up = raycast(S.me.x, ey, S.me.z, 0, 1, 0, 6, 3);
  A.setEnclosure(clamp((hits - 2) / 6 + (up < 5.9 ? 0.5 : 0), 0, 1));
}

// ------------------------------------------------------------------ HUD por frame
let lastMinimap = 0, lastHudAmmo = '';
function updateHud(t, zoom) {
  const inVeh = !!S.vehicle;
  H.setHealth(S.alive ? S.hp : 0);
  H.lowHealthVignette(S.alive ? S.hp : 100, t);
  if (S.alive) A.heartbeat(S.hp);
  // munición
  if (S.alive && S.lo && !inVeh) {
    const sl = curSlot(), w = WEAPONS[sl.id];
    const g = CLASSES[S.lo.cls].gadget;
    let gt = '';
    if (g !== 'rpg') { const cd = Math.ceil(W.gadgetReady - t); gt = `${GADGETS[g].name}${cd > 0 ? ' ' + cd + 's' : ' ✓'}`; }
    else gt = `Cohetes ${W.slots.gadget.mag + W.slots.gadget.reserve}`;
    const key = [w.name, sl.mag, sl.reserve, W.grenades, gt, W.reloadUntil > 0].join('|');
    if (key !== lastHudAmmo) {
      lastHudAmmo = key;
      H.setAmmo(W.reloadUntil > 0 ? `${w.name} · recargando` : w.name, sl.mag, sl.reserve, W.grenades, gt, sl.mag <= Math.ceil(w.mag * 0.2) && sl.reserve > 0 && !W.reloadUntil);
    }
    $('tbSwapLbl').textContent = w.name;
  }
  $('ammo').classList.toggle('hidden', !S.alive || inVeh);
  // progreso de recarga bajo la mira y barra de enfriamiento del equipo
  if (S.alive && S.lo && !inVeh && W.reloadUntil > 0) H.setReload(clamp((t - (W.reloadStart || t)) / (W.reloadDur || 2), 0, 1)); else H.setReload(null);
  if (S.alive && S.lo && !inVeh && S.lo.cls !== 'engineer') {
    const gd = GADGETS[CLASSES[S.lo.cls].gadget].cooldown || 20, left = Math.max(0, W.gadgetReady - t);
    H.setGadget(1 - Math.min(1, left / gd), left <= 0);
  } else H.setGadget(null);
  H.setOverlayVisible(S.alive && !inVeh ? true : S.alive);
  updateEnclosure(t);
  // retícula
  const sight = SIGHTS[S.lo ? curSight() : 'iron'];
  const scoped = S.alive && !inVeh && sight.scope && S.ads > 0.85;
  $('scope').classList.toggle('hidden', !scoped);
  if (scoped) $('scope').className = sight.scope === 'acog' ? 'acog' : '';
  R.viewmodelVisible(!scoped);
  if (S.alive && !inVeh && S.lo) {
    const w = curDef();
    const moving = Math.hypot(S.me.vx, S.me.vz) / PL.walk;
    const spread = currentSpread(w, curMods(), moving);
    const px = Math.tan(spread * D2R) / Math.tan((R.camera.fov * D2R) / 2) * (innerHeight / 2);
    H.setCrosshair(px, S.ads < 0.5 && !S.me.sprint);
  } else H.setCrosshair(0, false);
  $('vcross').classList.toggle('hidden', !(S.alive && inVeh));
  $('hud').classList.toggle('inveh',inVeh);
  $('vehHud').classList.toggle('hidden',!inVeh);
  if(inVeh) {
    const v=S.vehs.get(S.vehicle.id);
    if(v && t-(S.lastVehHud||0)>.065) { S.lastVehHud=t; updateVehicleHud(v); }
  }
  // marca del cañón
  const bm = $('barrelMark');
  if (S.myVeh && S.myVeh.type === 'tank') {
    const veh = S.vehs.get(S.myVeh.id);
    if (veh) {
      const piv = veh.parts.gun.getWorldPosition(new THREE.Vector3());
      const mz = veh.parts.muzzle.getWorldPosition(new THREE.Vector3());
      const dir = mz.clone().sub(piv).normalize();
      const tt = raycast(mz.x, mz.y, mz.z, dir.x, dir.y, dir.z, 300, 2);
      const p = mz.clone().addScaledVector(dir, tt).project(R.camera);
      bm.style.left = ((p.x + 1) / 2 * innerWidth) + 'px';
      bm.style.top = ((1 - p.y) / 2 * innerHeight) + 'px';
      bm.classList.toggle('hidden', p.z > 1);
    }
  } else bm.classList.add('hidden');
  // entrar a vehículo
  const pr = $('prompt');
  let promptText = '';
  if (S.alive && !inVeh) {
    const nv = nearestEnterable();
    if (nv) promptText = `${VEHICLES[nv.v.type].name} — ${VEHICLES[nv.v.type].seats[nv.seat]}`;
  }
  pr.classList.toggle('hidden', !promptText || isTouch);
  if (promptText) pr.textContent = `${keyLabel('use')} · Subir: ${promptText}`;
  $('tbUse').classList.toggle('hidden', !(isTouch && S.alive && (promptText || inVeh)));
  $('tbUseLbl').textContent = inVeh ? 'BAJAR' : 'SUBIR';
  $('spawnProt').classList.toggle('hidden', !(S.alive && S.prot));
  // captura
  let inFlag = null;
  if (S.alive) {
    FLAGS.forEach((f, i) => { if (Math.hypot(S.me.x - f.x, S.me.z - f.z) < f.r) inFlag = i; });
  }
  if (inFlag !== null) {
    const f = FLAGS[inFlag], fs = S.flags[inFlag];
    let enemies = 0;
    for (const r of S.remotes.values()) if (r.alive && r.team !== S.team && r.soldier && r.soldier.group.visible && Math.hypot(r.soldier.group.position.x - f.x, r.soldier.group.position.z - f.z) < f.r) enemies++;
    H.setCapture({ id: f.id, owner: fs[0] }, fs[1], S.team, enemies > 0);
  } else H.setCapture(null);
  // marcador
  const showSb = I.scoreboard && $('roundEnd').classList.contains('hidden');
  if (!showSb || t - (S.lastSb || 0) > 0.25) { S.lastSb = t; H.renderScoreboard(S.roster, S.id, showSb); }
  // minimapa ~15 fps
  if (t - lastMinimap > 0.066) {
    lastMinimap = t;
    const mates = [], enemies = [], vehicles = [];
    const group = S.squads.find(s=>s.m.includes(S.id));
    for (const r of S.remotes.values()) {
      if (!r.alive || !r.soldier || !r.soldier.group.visible) continue;
      const p = r.soldier.group.position;
      if (r.team === S.team) mates.push({x:p.x,z:p.z,squad:group?.m.includes(r.id)}); else if (r.spotted) enemies.push(p);
    }
    for (const v of S.vehs.values()) {
      if (v.destroyed || !v.cur) continue;
      const occupied = v.seats.some((s) => s >= 0);
      if (v.team !== S.team && (!occupied || !v.seats.some((s) => S.remotes.get(s)?.spotted))) continue;
      vehicles.push({ x: v.cur.x, z: v.cur.z, yaw: v.cur.yaw, type: v.type, color: v.team === S.team ? '#7fb0ff' : occupied ? '#ff6060' : '#cccccc' });
    }
    H.drawMinimap(S.me, viewYaw(), S.flags, FLAGS, mates, enemies, vehicles, S.beacon, settings, activeSquadMark());
    // brújula
    if (S.alive) {
      const items = [];
      FLAGS.forEach((f, i) => { if (info_hasFlags()) { const o = S.flags[i] ? S.flags[i][0] : -1; items.push({ kind: 'flag', x: f.x, z: f.z, label: f.id, color: o === 0 ? '#4f8ff7' : o === 1 ? '#f05252' : '#dddddd' }); } });
      for (const e of enemies) items.push({ kind: 'enemy', x: e.x, z: e.z, color: '#ff4040' });
      if (S.beacon) items.push({ kind: 'beacon', x: S.beacon.x, z: S.beacon.z, color: '#9ff', label: 'B' });
      H.drawCompass(S.me, viewYaw(), items);
    }
  }
  drawWorldMarkers(t);
  if (H.deployOpen()) H.setDeployButton(S.deadRemain, S.roundOver);
}

const setTextIf=(el,v)=>{ if(el && el.textContent!==v) el.textContent=v; };
const keyLabel = action => settings.bindings[action].replace(/^(Key|Digit)/,'');
function updateVehicleHud(v) {
  const def=VEHICLES[v.type], driver=S.vehicle.seat===0, cannon=v.type==='tank'&&driver;
  const hp=clamp(v.hp/def.hp,0,1), ammo=S.you[6];
  const tank=v.type==='tank'&&Array.isArray(S.you[7]);
  $('vehName').textContent=def.name.toUpperCase();
  $('vehBar').style.width=`${hp*100}%`;
  $('vehHpTxt').textContent=`${Math.round(hp*100)}%`;
  $('vehSeat').textContent=def.seats[S.vehicle.seat];
  $('vehSpd').textContent=Math.round(Math.abs(S.myVeh?.speed ?? v.cur?.speed ?? 0)*3.6);
  $('vehWpnName').textContent=cannon?'CAÑÓN':driver?'CONDUCCIÓN':'AMETRALLADORA';
  $('vehAmmoType').textContent=cannon?ammo?.toUpperCase()||'OBÚS':driver?'—':'MONTADA';
  const count=tank ? S.you[7][ammo==='ap'?1:0] : null;
  $('vehAmmoNum').textContent=cannon && count!==null?count:'—';
  $('vehState').textContent=cannon?(count===0?'AGOTADA':S.cannonCd>0?'RECARGA':'LISTO'):'—';
  $('cannon').classList.toggle('hidden',!cannon);
  $('cannonBar').style.width=`${100*clamp(1-S.cannonCd/(TANK_AMMO[ammo]?.reload||def.cannonReload||1),0,1)}%`;
  let range = cannon ? S.vehicleRange : null;
  if (!driver) {
    const p = R.camera.position;
    const [dx, dy, dz] = dirFromAngles(S.me.yaw, S.me.pitch);
    const hit = raycast(p.x, p.y, p.z, dx, dy, dz, 400, 2);
    if (hit < 400) range = hit;
  }
  $('vehRange').textContent=Number.isFinite(range)?`${Math.round(range)} m`:'—';
  $('vehFov').textContent=`×${(settings.fov/R.camera.fov).toFixed(1)}`;
  $('vehProt').textContent=tank?(S.you[9]<0?'APAGADA':S.you[8]>0?`${Math.ceil(S.you[8])} s`:S.you[9]>0?`LISTA · ${S.you[9]}`:'SIN CARGAS'):'—';
  $('vehSmoke').textContent=tank?(S.you[10]>0?`${Math.ceil(S.you[10])} s`:`${S.you[11]} cargas`):'—';
  $('vehHelp').textContent=tank ? (isTouch?'Tanque: usa los mandos HE/AP, APS y humo.':`${driver?keyLabel('swap')+' munición · ':''}${keyLabel('gadget')} APS · ${keyLabel('grenade')} humo`) : '';
  // estado del cañón con clase (colores del HUD) y protección activa
  const stCls=!cannon?'':count===0?'empty':S.cannonCd>0?'busy':'ready';
  $('vehState').className=stCls;
  $('vehProt').className=!tank?'off':S.you[9]<0?'off':S.you[9]===0?'warn':'on';
  // escala de azimut: rumbo real de la vista; en tanque, además el rumbo de la torreta
  const items=[];
  if(info_hasFlags()) FLAGS.forEach((f,i)=>{ const o=S.flags[i]?S.flags[i][0]:-1; items.push({x:f.x,z:f.z,label:f.id,color:H.ownerColor(o)}); });
  const az=((-viewYaw()*180/Math.PI)%360+360)%360;
  const ty=v.type==='tank'?(((-((S.myVeh?.yaw ?? v.cur?.yaw ?? 0)+(S.myVeh?.ty ?? v.cur?.ty ?? 0)))*180/Math.PI)%360+360)%360:null;
  H.drawVehAzimuth(S.me, viewYaw(), items, `${String(Math.round(az)%360).padStart(3,'0')}°`);
  setTextIf($('vehTurret'), ty===null?'':`TORRETA ${String(Math.round(ty)%360).padStart(3,'0')}°`);
  // retícula balística: marcas de caída con la velocidad y gravedad reales de la munición activa
  const A2=cannon?TANK_AMMO[ammo||'he']:null;
  H.drawVehReticle({ ballistic:A2?{speed:A2.speed,gravity:A2.gravity}:null, fovDeg:R.camera.fov });
}

// ------------------------------------------------------------------ bucle principal
let lastT = nowS(), fpsStart=lastT, fpsFrames=0;
function frame() {
  requestAnimationFrame(frame);
  const t = nowS();
  if (settings.showFps) { fpsFrames++; if(t-fpsStart>=1){$('fps').textContent=`${Math.round(fpsFrames/(t-fpsStart))} FPS`;fpsFrames=0;fpsStart=t;} } else {fpsFrames=0;fpsStart=t;}
  const dt = Math.min(0.05, t - lastT);
  lastT = t;
  let zoom = 1;
  if (S.alive) {
    if (consume('chat') && !isTouch) openChat();
    if (consume('minimapZoom')) { settings.minimapZoom=settings.minimapZoom%3+1; void saveSettings(); }
    if (consume('use')) {
      if (S.vehicle) send({ t: 'exit' });
      else if (nearestEnterable()) send({ t: 'enter' });
    }
    if (consume('seat') && S.vehicle) send({ t: 'seat' });
    const tank=S.vehicle && S.vehs.get(S.vehicle.id)?.type==='tank';
    if(tank) {
      if(S.vehicle.seat===0 && consume('swap')) send({t:'ammo',type:S.you[6]==='ap'?'he':'ap'});
      if(consume('gadget')) send({t:'aps'});
      if(consume('grenade')) send({t:'smoke'});
    }
    $('tbSwapLbl').textContent=tank&&S.vehicle.seat===0?'HE/AP':'ARMA';
    $('tbGadget').firstElementChild.textContent=tank?'APS':'✚';
    $('tbGren').firstElementChild.textContent=tank?'HUMO':'✹';
    if (S.myVeh) updateDriver(dt, t);
    else if (S.vehicle) updateGunner(dt, t);
    else zoom = updateFoot(dt, t);
    // envío de estado
    if (t - S.lastSend > 1 / SNAP_RATE) {
      S.lastSend = t;
      if (S.myVeh) {
        const v = S.myVeh;
        send({ t: 'vst', sq: S.sq, id: v.id, p: [r2(v.x), r2(v.y), r2(v.z)], yaw: r3(v.yaw), pitch: r3(v.pitch), roll: r3(v.roll), ty: r3(v.ty), gp: r3(v.gp), spd: r2(v.speed) });
      } else {
        const me = S.me;
        send({ t: 'st', sq: S.sq, p: [r2(me.x), r2(me.y), r2(me.z)], yaw: r3(me.yaw), pitch: r3(me.pitch), cr: me.crouch ? 1 : 0, sp: me.sprint ? 1 : 0, w: curSlot()?.id });
      }
    }
  }
  updateVehicles(dt, t);
  updateRemotes(dt);
  R.updateFlags(S.flags, t);
  FX.updateEffects(dt);
  if (S.beaconMesh) S.beaconMesh.userData.light.visible = Math.sin(t * 6) > 0;
  updateCamera(dt, t, zoom);
  R.updateAmbient(dt, t);
  R.updateViewmodel(dt);
  updateHud(t, zoom);
  syncAdsButton();
  // The deployment and entry screens are opaque; skip the 3D frame behind them.
  if (S.joined && !H.deployOpen()) R.renderFrame(S.alive && !S.vehicle);
  endFrame();
}
function r3(v) { return Math.round(v * 1000) / 1000; }
requestAnimationFrame(frame);

// Exponer para depuración
window.__ldf = { S, W, send, onMsg };
