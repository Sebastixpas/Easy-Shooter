// Interfaz: HUD, minimapa, marcador, menú de despliegue, pantalla de fin de ronda
import { WEAPONS, CLASSES, SECONDARIES, SIGHTS, BARRELS, GRIPS, GADGETS, VEHICLES, weaponLabel } from '/shared/weapons.js';
import { TEAMS, SQUAD } from '/shared/constants.js';
import { unlockLevel, restrictLoadout, attachmentAllowed, sightAllowed, xpForLevel } from '/shared/progression.js';

const $ = (id) => document.getElementById(id);
export { $ };
let staticMap = null;
let mapHalf = 200;               // metros representados a cada lado del centro en staticMap (400 px)
const info = { mapName: '', modeName: '', ticketMax: 300, hasFlags: true, tdm: false, room: '' };
// Colores relativos a MI equipo: aliado = azul, rival = rojo (como en BF4). El naranja no es color de marca.
const C = { ally: '#3aa0ff', allyHi: '#8cc8ff', foe: '#ff4d4d', neutral: '#aab6c6', warn: '#ffc247', squad: '#61edbc' };
const myTeamRef = { v: 0 };
const ownerColor = (o) => (o < 0 ? C.neutral : o === myTeamRef.v ? C.ally : C.foe);
const lum = (n) => 0.3 * ((n >> 16) & 255) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255);
// Mapa en monocromo azul acero: conserva el relieve (luminancia) del tema pero unifica la paleta con la interfaz
const steel = (n, k = 1) => { const l = Math.min(255, lum(n) * k); return `rgb(${(l * 0.52) | 0},${(l * 0.74 + 8) | 0},${Math.min(255, l + 22) | 0})`; };
export { ownerColor };
export function setMyTeam(t) { if (t === 0 || t === 1) { myTeamRef.v = t; document.body.dataset.myTeam = String(t); } }
const tc = (team) => (team === myTeamRef.v ? 'ally' : 'foe');   // clase CSS relativa a mi bando
const hex = (n) => '#' + (n & 0xffffff).toString(16).padStart(6, '0');
const shadeHex = (n, k) => { const r = Math.min(255, ((n >> 16) & 255) * k), g = Math.min(255, ((n >> 8) & 255) * k), b = Math.min(255, (n & 255) * k); return `rgb(${r | 0},${g | 0},${b | 0})`; };

// ------------------------------------------------------------------ estado de sala (mapa / modo / cuenta)
let account = null;              // {username, level, xp, xpIntoLevel, xpToNext, rank, credits} | null
let unlocked = null;             // null = sin restricciones; si no {level, weapons:Set, sights:Set, ...}

export function setRoomInfo({ map, mode, ticketMax, hasFlags, room }) {
  info.mapName = map?.name || ''; info.modeName = mode?.name || '';
  info.ticketMax = ticketMax || mode?.tickets || 300;
  info.hasFlags = !!hasFlags; info.tdm = !hasFlags; info.room = room || info.room;
  resetFlagsHud();
  mapInfoEl().textContent = `${info.mapName} · ${info.modeName}`;
  const pi = $('x-pauseinfo'); if (pi) pi.textContent = `${info.mapName} · ${info.modeName}${info.room ? ' · Sala ' + info.room : ''}`;
  const di = $('deployInfo'); if (di) di.textContent = `${info.mapName} · ${info.modeName}`;
  for (const id of ['tkb0', 'tkb1']) { const b = $(id); if (b) b.style.width = '100%'; }
}
export function setAccount(a) { account = a || null; renderAccount(); }
export function getAccount() { return account; }
export function setUnlocked(u) {
  if (!u) unlocked = null;
  else unlocked = {
    level: u.level || 1, weapons: new Set(u.weapons || []), sights: new Set(u.sights || []), barrels: new Set(u.barrels || []),
    mastery: u.mastery || {}, grips: new Set(u.grips || []), vehicles: new Set(u.vehicles || []),
  };
  normalizeSel();
  if (deployCtx) renderDeploy();
}
export function canDrive(type) { return !unlocked || unlocked.vehicles.has(type); }

function mapInfoEl() {
  let el = $('x-mapinfo');
  if (!el) {
    el = document.createElement('div'); el.id = 'x-mapinfo'; el.className = 'x-mapinfo';
    el.style.cssText = 'position:absolute;left:10px;top:' + (window.matchMedia('(pointer: coarse)').matches ? '134px' : '186px') + ';font-size:11px;letter-spacing:.12em;text-transform:uppercase;opacity:.85;pointer-events:none';
    ($('hud') || document.body).appendChild(el);
  }
  return el;
}

// ------------------------------------------------------------------ mapa estático (minimapa + despliegue)
export function buildStaticMap(map) {
  const th = map.theme, limit = map.limit;
  mapHalf = limit + 12;
  const k = 200 / mapHalf;                       // px por metro
  const X = (x) => x * k + 200;
  const c = document.createElement('canvas');
  c.width = 400; c.height = 400;
  const g = c.getContext('2d');
  const ground = map.style === 'urban' ? th.asphalt ?? 0x4a4b4e : th.grassA;
  g.fillStyle = steel(ground, map.style === 'urban' ? 0.9 : 0.62); g.fillRect(0, 0, 400, 400);
  if (map.style === 'urban') {
    const S = th.block || 36, H = th.blockHalf || 12;
    g.fillStyle = steel(th.grassB, 0.75);
    for (let x = -Math.ceil(limit / S) * S; x <= limit; x += S)
      for (let z = -Math.ceil(limit / S) * S; z <= limit; z += S) g.fillRect(X(x - H), X(z - H), 2 * H * k, 2 * H * k);
  }
  // fuera del límite jugable
  g.fillStyle = 'rgba(3,6,10,.72)';
  const e = X(-limit), f = X(limit);
  g.fillRect(0, 0, 400, e); g.fillRect(0, f, 400, 400 - f); g.fillRect(0, e, e, f - e); g.fillRect(f, e, 400 - f, f - e);
  g.strokeStyle = 'rgba(140,200,255,.55)'; g.lineWidth = 1.5; g.strokeRect(e, e, f - e, f - e);
  const kindK = { rock: 0.95, sand: 1.1, crate: 1.2, wall: 1.25, car: 1.3, container: 1.35, crane: 1.4, hangar: 1.25 };
  for (const b of map.boxes) {
    if (b.k === 'tree') { g.fillStyle = steel(th.leaf, 0.75); const cx = X((b.x0 + b.x1) / 2), cz = X((b.z0 + b.z1) / 2), r = Math.max(1.2, 1.8 * k); g.fillRect(cx - r, cz - r, 2 * r, 2 * r); continue; }
    g.fillStyle = steel(b.c ?? 0x8a8a8a, kindK[b.k] || (map.style === 'urban' ? 1.15 : 1.5));
    g.fillRect(X(b.x0), X(b.z0), Math.max(1.2, (b.x1 - b.x0) * k), Math.max(1.2, (b.z1 - b.z0) * k));
  }
  staticMap = c;
  return c;
}

// ------------------------------------------------------------------ HUD básico
let lastTk = [300, 300];
export function setTickets(tk, maxT = info.ticketMax) {
  lastTk = tk;
  const a = tk[myTeamRef.v], b = tk[1 - myTeamRef.v];            // izquierda = mi bando (azul), derecha = rival (rojo)
  const t = (id, v) => { const el = $(id); if (el.textContent !== String(v)) el.textContent = v; };
  t('tk0', a); t('tk1', b);
  $('tkb0').style.width = Math.max(0, 100 * a / maxT) + '%';
  $('tkb1').style.width = Math.max(0, 100 * b / maxT) + '%';
}
let flagEls = null;
function resetFlagsHud() {
  const box = $('flagsHud');
  if (!box) return;
  box.innerHTML = ''; flagEls = null;
  if (!info.hasFlags) {
    const d = document.createElement('div'); d.className = 'x-tdm'; d.textContent = 'BAJAS RESTANTES';
    box.appendChild(d);
  }
}
export function setFlagsHud(flags, myTeam, ids) {
  if (myTeam !== undefined && myTeam !== myTeamRef.v) { setMyTeam(myTeam); setText2(); }
  if (!info.hasFlags || !flags.length) return;
  const box = $('flagsHud');
  if (!flagEls || flagEls.length !== flags.length) {
    box.innerHTML = '';
    flagEls = flags.map((_, i) => {
      const d = document.createElement('div'); d.className = 'fh';
      d.innerHTML = `<i></i><b>${'ABCDEFG'[i] || i + 1}</b>`;
      box.appendChild(d);
      return d;
    });
  }
  flags.forEach(([owner, v], i) => {
    const el = flagEls[i];
    el.style.borderColor = owner < 0 ? '' : ownerColor(owner);
    const fill = el.firstChild;
    const side = v < 0 ? 0 : 1;
    fill.style.height = (Math.abs(v) * 100) + '%';
    fill.style.background = v === 0 ? 'transparent' : ownerColor(side);
  });
}
function setText2() {
  const n = (id, v) => { const el = $(id); if (el && el.textContent !== v) el.textContent = v; };
  n('tn0', TEAMS[myTeamRef.v].name); n('tn1', TEAMS[1 - myTeamRef.v].name); setTickets(lastTk);
}
let lastHp = 100, hpGhost = null;
export function setHealth(hp) {
  const n = Math.max(0, Math.ceil(hp));
  const num = $('hpNum');
  if (num.textContent !== String(n)) num.textContent = n;
  const b = $('hpBar');
  b.style.width = Math.max(0, hp) + '%';
  b.style.background = hp > 60 ? '#e6edf5' : hp > 30 ? C.warn : C.foe;
  const box = $('health');
  box.classList.toggle('low', hp > 0 && hp <= 30);
  box.classList.toggle('crit', hp > 0 && hp <= 15);
  // barra "fantasma" que muestra cuánta vida se acaba de perder
  if (!hpGhost || !hpGhost.isConnected) {
    hpGhost = document.createElement('i'); hpGhost.className = 'hp-ghost';
    b.parentNode.style.position = 'relative'; b.parentNode.appendChild(hpGhost);
  }
  if (hp < lastHp - 0.5) { hpGhost.style.transition = 'none'; hpGhost.style.width = Math.max(0, lastHp) + '%'; requestAnimationFrame(() => { hpGhost.style.transition = 'width .7s ease-out .25s'; hpGhost.style.width = Math.max(0, hp) + '%'; }); }
  else if (hp > lastHp) { hpGhost.style.transition = 'none'; hpGhost.style.width = Math.max(0, hp) + '%'; }
  lastHp = hp;
}
export function setAmmo(name, mag, reserve, gren, gadgetText, lowAmmo) {
  $('wName').textContent = name;
  $('mag').textContent = mag;
  $('reserve').textContent = reserve === null ? '' : '/' + reserve;
  $('gren').textContent = '■ ' + gren;
  $('gadgetInfo').textContent = gadgetText;
  $('reloadHint').classList.toggle('hidden', !lowAmmo);
}
let reloadEl = null, gadgetEl = null;
// Progreso de recarga bajo la mira (0..1; null = oculto)
export function setReload(p) {
  if (!reloadEl || !reloadEl.isConnected) {
    reloadEl = document.createElement('div'); reloadEl.className = 'x-reload hidden'; reloadEl.innerHTML = '<i></i>';
    const hud = $('hud'); if (hud) hud.appendChild(reloadEl);
  }
  if (p === null) { reloadEl.classList.add('hidden'); return; }
  reloadEl.classList.remove('hidden');
  reloadEl.firstChild.style.width = (p * 100) + '%';
}
// Barra de enfriamiento del equipo de clase (0..1 = cargado; null = sin barra)
export function setGadget(frac, ready) {
  const box = $('equip'); if (!box) return;
  if (!gadgetEl || !gadgetEl.isConnected) {
    gadgetEl = document.createElement('div'); gadgetEl.className = 'x-gadget'; gadgetEl.innerHTML = '<i></i>';
    box.appendChild(gadgetEl);
  }
  gadgetEl.style.display = frac === null ? 'none' : '';
  if (frac !== null) { gadgetEl.firstChild.style.width = (frac * 100) + '%'; gadgetEl.classList.toggle('ready', !!ready); }
}
export function setCrosshair(spreadPx, visible) {
  const ch = $('crosshair');
  ch.style.display = visible ? '' : 'none';
  if (!visible) return;
  const g = Math.max(3, spreadPx);
  const [l, r, t, b] = ch.querySelectorAll('i');
  l.style.left = (-g - 8) + 'px'; r.style.left = g + 'px';
  t.style.top = (-g - 8) + 'px'; b.style.top = g + 'px';
}
let hmTimer = 0;
export function hitmarker(kind, veh = false) {
  const h = $('hitmarker');
  h.className = 'show' + (kind === 'kill' ? ' kill' : kind === 'head' ? ' head' : '') + (veh ? ' veh' : '');
  clearTimeout(hmTimer);
  hmTimer = setTimeout(() => { h.className = ''; }, kind === 'kill' ? 320 : 140);
  if (h.animate) h.animate([{ transform: `scale(${kind === 'kill' ? 1.9 : 1.45})` }, { transform: 'scale(1)' }], { duration: kind === 'kill' ? 260 : 130, easing: 'ease-out' });
  // anillo de confirmación
  const hud = $('hud');
  if (hud && hud.animate && (kind === 'kill' || kind === 'head')) {
    const r = document.createElement('div');
    r.className = 'x-hitring';
    const col = kind === 'kill' ? C.foe : C.allyHi;
    r.style.cssText = `position:absolute;left:50%;top:50%;width:40px;height:40px;margin:-20px;border:2px solid ${col};pointer-events:none`;
    hud.appendChild(r);
    const a = r.animate([{ transform: 'scale(.6)', opacity: 0.9 }, { transform: 'scale(1.9)', opacity: 0 }], { duration: 380, easing: 'ease-out' });
    a.onfinish = () => r.remove();
    setTimeout(() => r.remove(), 600);
  }
}
let vigEl = null;
function vignette() {
  if (!vigEl || !vigEl.isConnected) {
    vigEl = document.createElement('div'); vigEl.className = 'x-vignette';
    vigEl.style.cssText = 'position:absolute;inset:0;pointer-events:none;opacity:0;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 45%,rgba(190,0,0,.65) 100%)';
    const hud = $('hud'); if (hud) hud.insertBefore(vigEl, hud.firstChild);
  }
  return vigEl;
}
// Indicador direccional: arco rojo hacia el agresor (más grueso/opaco cuanto más daño); dmg en puntos de vida
export function damageDir(angle, dmg = 15) {
  const box = $('dmgDirs');
  while (box.children.length > 6) box.firstChild.remove();
  const k = Math.min(1, dmg / 45);
  const d = document.createElement('div');
  d.className = 'dd';
  d.style.transform = `rotate(${angle}rad)`;
  d.style.borderTopWidth = (5 + k * 8) + 'px';
  d.style.opacity = String(0.7 + k * 0.3);
  box.appendChild(d);
  requestAnimationFrame(() => { d.style.opacity = '0'; });
  setTimeout(() => d.remove(), 1500);
  const f = $('dmgFlash');
  f.style.transition = 'none'; f.style.boxShadow = `inset 0 0 ${120 + k * 80}px rgba(200,0,0,${0.35 + k * 0.4})`;
  requestAnimationFrame(() => { f.style.transition = 'box-shadow .7s'; f.style.boxShadow = 'inset 0 0 140px rgba(200,0,0,0)'; });
  const v = vignette();
  if (v.animate) v.animate([{ opacity: 0.5 + k * 0.5 }, { opacity: 0 }], { duration: 800, easing: 'ease-out' });
}
let supEl = null;
// Supresión: viñeta oscura breve cuando una bala pasa muy cerca
export function suppress(k) {
  if (!supEl || !supEl.isConnected) {
    supEl = document.createElement('div');
    supEl.style.cssText = 'position:absolute;inset:0;pointer-events:none;opacity:0;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 40%,rgba(0,0,0,.55) 100%)';
    const hud = $('hud'); if (hud) hud.insertBefore(supEl, hud.firstChild);
  }
  if (supEl.animate) supEl.animate([{ opacity: Math.min(1, 0.4 + k * 0.6) }, { opacity: 0 }], { duration: 450, easing: 'ease-out' });
}
export function lowHealthVignette(hp, t = 0) {
  const f = $('dmgFlash');
  if (hp > 0 && hp < 35) {
    const pulse = hp < 20 ? 0.5 + 0.5 * Math.sin(t * 7) : 1;
    f.style.transition = 'none';
    f.style.boxShadow = `inset 0 0 160px rgba(160,0,0,${((35 - hp) / 60) * (0.7 + 0.3 * pulse)})`;
    lowHpActive = true;
  } else if (lowHpActive) { lowHpActive = false; f.style.transition = 'box-shadow .5s'; f.style.boxShadow = 'inset 0 0 120px rgba(200,0,0,0)'; }
}
let lowHpActive = false;
// +100 "Baja enemiga" apilado cerca de la mira, con suma de puntos consecutivos
let ptsEl = null, ptsSum = 0, ptsTimer = 0;
export function pointsFeed(n, reason, extra) {
  const hud = $('hud'); if (!hud) return;
  if (!ptsEl || !ptsEl.isConnected) {
    ptsEl = document.createElement('div'); ptsEl.className = 'x-pts';
    ptsEl.innerHTML = '<b></b><span></span><em></em>';
    hud.appendChild(ptsEl);
  }
  ptsSum = ptsTimer ? ptsSum + n : n;
  clearTimeout(ptsTimer);
  ptsEl.querySelector('b').textContent = '+' + ptsSum;
  ptsEl.querySelector('span').textContent = reason + (extra ? ' · ' + extra : '');
  ptsEl.querySelector('em').textContent = '';
  ptsEl.classList.remove('show'); void ptsEl.offsetWidth; ptsEl.classList.add('show');
  ptsTimer = setTimeout(() => { ptsTimer = 0; ptsEl.classList.remove('show'); }, 2200);
}
export function notify(text, cls = '') {
  const n = document.createElement('div');
  n.className = 'nt ' + cls; n.textContent = text;
  const box = $('notify');
  box.appendChild(n);
  while (box.children.length > 4) box.firstChild.remove();
  setTimeout(() => n.remove(), 2300);
}
export function killfeed(killer, victim, wid, head, myId) {
  const box = $('killfeed');
  const d = document.createElement('div');
  const mine = killer?.id === myId, died = victim?.id === myId;
  d.className = 'kf' + (mine || died ? ' me' : '') + (mine ? ' x-kf-kill' : '') + (died ? ' x-kf-death' : '') + (head ? ' x-kf-head' : '');
  const k = killer && killer.id !== victim?.id ? `<span class="${tc(killer.team)}">${esc(killer.name)}</span>` : '';
  d.innerHTML = `${k}<span class="w">[${esc(weaponLabel(wid))}${head ? ' ✦' : ''}]</span><span class="${tc(victim?.team ?? 0)}">${esc(victim?.name || '?')}</span>`;
  box.appendChild(d);
  if (d.animate) d.animate([{ transform: 'translateX(24px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 180, easing: 'ease-out' });
  while (box.children.length > 6) box.firstChild.remove();
  setTimeout(() => d.remove(), 7000);
}
export function chatLine(name, team, msg) {
  const d = document.createElement('div');
  d.innerHTML = `<span class="${tc(team)}">${esc(name)}:</span> ${esc(msg)}`;
  const box = $('chatLog'); box.appendChild(d);
  while (box.children.length > 6) box.firstChild.remove();
  setTimeout(() => d.remove(), 8000);
}
export function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

export function setCapture(flag, v, myTeam, contested) {
  const box = $('capture');
  if (!flag || !info.hasFlags) { box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  const mine = myTeam === 0 ? -v : v;
  let label;
  if (contested) label = `BANDERA ${flag.id} · EN DISPUTA`;
  else if (flag.owner === myTeam && Math.abs(v) >= 0.999) label = `BANDERA ${flag.id} · ASEGURADA`;
  else if (mine > 0) label = `CAPTURANDO ${flag.id}`;
  else label = `NEUTRALIZANDO ${flag.id}`;
  $('capLabel').textContent = label;
  const bar = $('capBar');
  bar.style.width = (Math.abs(v) * 100) + '%';
  bar.style.background = v === 0 ? '#fff' : ownerColor(v < 0 ? 0 : 1);
}

// ------------------------------------------------------------------ brújula y marcadores en el mundo
let compassEl = null, markEl = null, markCtx = null;
function ensureOverlays() {
  const hud = $('hud'); if (!hud) return;
  if (!compassEl || !compassEl.isConnected) {
    compassEl = document.createElement('canvas'); compassEl.id = 'compass'; compassEl.width = 480; compassEl.height = 34;
    hud.appendChild(compassEl);
  }
  if (!markEl || !markEl.isConnected) {
    markEl = document.createElement('canvas'); markEl.id = 'markers';
    hud.insertBefore(markEl, hud.firstChild);
    markCtx = markEl.getContext('2d');
  }
  const w = innerWidth, h = innerHeight, dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  if (markEl.width !== Math.round(w * dpr) || markEl.height !== Math.round(h * dpr)) { markEl.width = Math.round(w * dpr); markEl.height = Math.round(h * dpr); markEl._dpr = dpr; }
}
export function setOverlayVisible(v) { ensureOverlays(); if (compassEl) compassEl.style.display = v ? '' : 'none'; if (markEl) markEl.style.display = v ? '' : 'none'; }
// yaw: dirección de la vista; items: [{ kind:'flag'|'enemy'|'beacon', x, z, label, color }]
export function drawCompass(me, yaw, items) {
  ensureOverlays(); if (!compassEl) return;
  const c = compassEl.getContext('2d'), W = compassEl.width, Hh = compassEl.height;
  c.clearRect(0, 0, W, Hh);
  const FOV = Math.PI * 1.1;                       // arco visible
  const X = (a) => W / 2 - (a / FOV) * W;       // a > 0 = a la izquierda de la vista
  c.font = 'bold 12px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  // marcas cada 15° y cardinales
  for (let deg = 0; deg < 360; deg += 15) {
    const a = wrapA(-(deg * Math.PI / 180 + yaw));   // 0° = norte (-Z); rumbo horario
    if (Math.abs(a) > FOV / 2) continue;
    const x = X(a), card = deg % 90 === 0;
    c.strokeStyle = card ? 'rgba(255,255,255,.9)' : 'rgba(255,255,255,.35)'; c.lineWidth = card ? 2 : 1;
    c.beginPath(); c.moveTo(x, Hh - 8); c.lineTo(x, Hh - (card ? 16 : 12)); c.stroke();
    if (card) { c.fillStyle = deg === 0 ? '#6db3ff' : '#fff'; c.fillText(['N', 'E', 'S', 'O'][deg / 90], x, 9); }
    else if (deg % 45 === 0) { c.fillStyle = 'rgba(255,255,255,.55)'; c.fillText(String(deg), x, 9); }
  }
  for (const it of items) {
    const a = wrapA(Math.atan2(-(it.x - me.x), -(it.z - me.z)) - yaw);
    if (Math.abs(a) > FOV / 2) continue;
    const x = X(a);
    c.fillStyle = it.color;
    if (it.kind === 'flag') { c.fillRect(x - 8, 12, 16, 16); c.fillStyle = '#031024'; c.fillText(it.label, x, 21); }
    else { c.fillRect(x - 4, 14, 8, 10); }
  }
  c.fillStyle = '#6db3ff'; c.fillRect(W / 2 - 4, Hh - 5, 8, 5);
}
const wrapA = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
// items: [{ sx, sy, behind, kind, label, color, dist }] en píxeles CSS; los marcadores fuera de pantalla se omiten
export function drawMarkers(items) {
  ensureOverlays(); if (!markCtx) return;
  const dpr = markEl._dpr || 1, g = markCtx;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, innerWidth, innerHeight);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (const it of items) {
    if (it.behind) continue;
    const x = it.sx, y = it.sy;
    if (x < 10 || y < 10 || x > innerWidth - 10 || y > innerHeight - 10) continue;
    const dist = Math.round(it.dist);
    if (it.kind === 'flag') {
      g.fillStyle = 'rgba(5,8,12,.7)'; g.fillRect(x - 14, y - 14, 28, 28);
      g.strokeStyle = it.color; g.lineWidth = 2.5; g.strokeRect(x - 14, y - 14, 28, 28);
      g.fillStyle = '#fff'; g.font = 'bold 15px system-ui,sans-serif'; g.fillText(it.label, x, y + 1);
      g.font = '600 11px system-ui,sans-serif'; g.fillStyle = '#fff'; g.shadowColor = '#000'; g.shadowBlur = 3; g.fillText(dist + ' m', x, y + 25); g.shadowBlur = 0;
    } else if (it.kind === 'enemy') {
      g.fillStyle = it.color; g.strokeStyle = 'rgba(0,0,0,.7)'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(x - 7, y - 6); g.lineTo(x + 7, y - 6); g.lineTo(x + 7, y + 2); g.lineTo(x, y + 8); g.lineTo(x - 7, y + 2); g.closePath(); g.fill(); g.stroke();
      if (dist > 15) { g.font = '600 10px system-ui,sans-serif'; g.fillStyle = '#fff'; g.shadowColor = '#000'; g.shadowBlur = 3; g.fillText(dist + ' m', x, y - 12); g.shadowBlur = 0; }
    } else {
      g.fillStyle = it.color; g.beginPath(); g.moveTo(x, y - 8); g.lineTo(x + 6, y); g.lineTo(x, y + 8); g.lineTo(x - 6, y); g.closePath(); g.fill();
      g.font = '600 10px system-ui,sans-serif'; g.fillStyle = '#fff'; g.shadowColor = '#000'; g.shadowBlur = 3; g.fillText(it.label + ' ' + dist + ' m', x, y + 18); g.shadowBlur = 0;
    }
  }
}

// ------------------------------------------------------------------ minimapa (cuadrado; posiciones calculadas del mundo)
// mates:[{x,z,squad}] · enemies:[{x,z}] (SOLO los detectados "spotted" por el servidor) · vehicles:[{x,z,yaw,type,color}]
const MM_HALF = [0, 145, 95, 55];                  // metros desde el centro hasta el borde, por nivel de zoom
const MMF = '900 12px Bahnschrift, "Arial Narrow", system-ui, sans-serif';
export function drawMinimap(me, yaw, flags, flagDefs, mates, enemies, vehicles, beacon, settings, mark) {
  const rotate = settings.minimapRotate !== false, zoom = MM_HALF[settings.minimapZoom] ? settings.minimapZoom : 2;
  const c = $('minimap');
  const g = c.getContext('2d');
  const W = c.width, R = W / 2;
  const s = R / MM_HALF[zoom];                       // px por metro
  const ang = rotate ? yaw : 0;
  const cs = Math.cos(ang), sn = Math.sin(ang);
  const P = (x, z) => { const dx = x - me.x, dz = z - me.z; return [R + (dx * cs - dz * sn) * s, R + (dx * sn + dz * cs) * s]; };
  const clampP = (x, y, pad) => [Math.min(W - pad, Math.max(pad, x)), Math.min(W - pad, Math.max(pad, y))];
  const zl = $('mmZoomLbl'), ml = $('mmModeLbl');
  const zt = `ZOOM ${zoom}`, mt = rotate ? 'ROTA' : 'NORTE';
  if (zl.textContent !== zt) zl.textContent = zt;
  if (ml.textContent !== mt) ml.textContent = mt;
  g.clearRect(0, 0, W, W);
  g.fillStyle = '#070d15'; g.fillRect(0, 0, W, W);
  g.save();
  g.translate(R, R); g.rotate(ang);
  if (staticMap) g.drawImage(staticMap, -(me.x + mapHalf) * s, -(me.z + mapHalf) * s, 2 * mapHalf * s, 2 * mapHalf * s);
  g.restore();
  // cuadrícula táctica tenue
  g.strokeStyle = 'rgba(140,190,255,.10)'; g.lineWidth = 1; g.beginPath();
  for (let m = -300; m <= 300; m += 50) { const [x0, y0] = P(m, -300), [x1, y1] = P(m, 300), [x2, y2] = P(-300, m), [x3, y3] = P(300, m); g.moveTo(x0, y0); g.lineTo(x1, y1); g.moveTo(x2, y2); g.lineTo(x3, y3); }
  g.stroke();
  // vehículos (rectángulo orientado + T/J)
  for (const v of vehicles) {
    const [x, y] = P(v.x, v.z);
    if (x < -12 || y < -12 || x > W + 12 || y > W + 12) continue;
    const L = Math.max(10, (v.type === 'tank' ? 7 : 5) * s * 1.2), Wd = L * 0.6;
    g.save(); g.translate(x, y); g.rotate(-v.yaw + ang);
    g.fillStyle = v.color; g.fillRect(-Wd / 2, -L / 2, Wd, L);
    g.strokeStyle = '#04101f'; g.lineWidth = 1.5; g.strokeRect(-Wd / 2, -L / 2, Wd, L);
    g.restore();
    g.fillStyle = '#04101f'; g.font = '900 9px Bahnschrift, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(v.type === 'tank' ? 'T' : 'J', x, y + 0.5);
  }
  // aliados: cuadrados; escuadrón: verde menta con borde blanco
  for (const m of mates) {
    const [x, y] = P(m.x, m.z);
    if (x < -6 || y < -6 || x > W + 6 || y > W + 6) continue;
    g.fillStyle = m.squad ? C.squad : C.ally; g.fillRect(x - 4, y - 4, 8, 8);
    g.strokeStyle = m.squad ? '#fff' : '#04101f'; g.lineWidth = 1.3; g.strokeRect(x - 4, y - 4, 8, 8);
  }
  // enemigos: solo los que el servidor marca como detectados (disparan sin silenciador / spotted)
  for (const e of enemies) {
    const [x, y] = P(e.x, e.z);
    g.fillStyle = C.foe; g.strokeStyle = '#2a0505'; g.lineWidth = 1.3;
    g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 6, y); g.lineTo(x, y + 6); g.lineTo(x - 6, y); g.closePath(); g.fill(); g.stroke();
  }
  const tag = (pt, color, ch) => {
    let [x, y] = P(pt.x, pt.z); [x, y] = clampP(x, y, 9);
    g.fillStyle = color; g.fillRect(x - 7, y - 7, 14, 14); g.strokeStyle = '#04101f'; g.lineWidth = 1.5; g.strokeRect(x - 7, y - 7, 14, 14);
    g.fillStyle = '#04101f'; g.font = '900 10px Bahnschrift, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(ch, x, y + 0.5);
  };
  if (beacon) tag(beacon, '#9fe8ff', 'B');
  if (mark) tag(mark, '#ffffff', '!');
  // objetivos con su letra; se pegan al borde si quedan fuera
  flagDefs.forEach((f, i) => {
    let [x, y] = P(f.x, f.z); [x, y] = clampP(x, y, 11);
    const owner = flags[i] ? flags[i][0] : -1;
    g.fillStyle = ownerColor(owner); g.fillRect(x - 10, y - 10, 20, 20);
    g.strokeStyle = '#04101f'; g.lineWidth = 2; g.strokeRect(x - 10, y - 10, 20, 20);
    g.fillStyle = '#031024'; g.font = MMF; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(f.id, x, y + 1);
  });
  // yo: flecha hacia donde miro (en norte fijo gira con la vista)
  g.save(); g.translate(R, R); g.rotate(rotate ? 0 : -yaw);
  g.fillStyle = '#fff'; g.strokeStyle = '#04101f'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(0, -10); g.lineTo(7, 8); g.lineTo(0, 4); g.lineTo(-7, 8); g.closePath(); g.fill(); g.stroke();
  g.restore();
  // marca del norte cuando el mapa rota
  if (rotate) {
    const nx = R + Math.sin(ang) * (R - 14), ny = R - Math.cos(ang) * (R - 14);
    g.fillStyle = 'rgba(7,11,17,.9)'; g.fillRect(nx - 9, ny - 9, 18, 18);
    g.fillStyle = '#6db3ff'; g.font = MMF; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('N', nx, ny + 1);
  }
}

// ------------------------------------------------------------------ HUD de vehículo: azimut y retícula balística
export const bearingDeg = (viewYaw) => (((-viewYaw * 180) / Math.PI) % 360 + 360) % 360;
const CARD = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SO', 270: 'O', 315: 'NO' };
// Escala de azimut con el rumbo REAL de la vista (0° = norte = -Z, horario). items: [{x,z,label,color}]; sub: texto bajo la escala
export function drawVehAzimuth(me, viewYaw, items, sub = '') {
  const cv = $('vehAz'); if (!cv) return;
  const g = cv.getContext('2d'), W = cv.width, Hh = cv.height;
  g.clearRect(0, 0, W, Hh);
  const hdg = bearingDeg(viewYaw), SPAN = 90, ppd = W / SPAN;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let d = Math.floor((hdg - SPAN / 2) / 5) * 5; d <= hdg + SPAN / 2; d += 5) {
    const x = W / 2 + (d - hdg) * ppd, dd = ((d % 360) + 360) % 360, major = dd % 15 === 0;
    g.strokeStyle = dd % 45 === 0 ? '#fff' : major ? 'rgba(200,220,245,.85)' : 'rgba(150,180,220,.45)'; g.lineWidth = dd % 45 === 0 ? 2 : 1;
    g.beginPath(); g.moveTo(x, Hh - 4); g.lineTo(x, Hh - (major ? 14 : 8)); g.stroke();
    g.font = '700 13px Bahnschrift, "Arial Narrow", system-ui, sans-serif';
    if (dd % 45 === 0) { g.fillStyle = '#fff'; g.fillText(CARD[dd], x, 24); }
    else if (dd % 15 === 0) { g.fillStyle = 'rgba(190,210,235,.75)'; g.fillText(String(dd).padStart(3, '0'), x, 24); }
  }
  for (const it of items) {
    const d = ((bearingDeg(Math.atan2(-(it.x - me.x), -(it.z - me.z))) - hdg + 540) % 360) - 180;
    if (Math.abs(d) > SPAN / 2 - 2) continue;
    const x = W / 2 + d * ppd;
    g.fillStyle = it.color; g.fillRect(x - 8, 14, 16, 16);
    g.fillStyle = '#031024'; g.font = '900 12px Bahnschrift, system-ui, sans-serif'; g.fillText(it.label, x, 22.5);
  }
  g.fillStyle = 'rgba(3,10,20,.95)'; g.fillRect(W / 2 - 34, 0, 68, 16);
  g.strokeStyle = '#6db3ff'; g.lineWidth = 1.5; g.strokeRect(W / 2 - 34, 0.75, 68, 15);
  g.fillStyle = '#fff'; g.font = '900 13px Bahnschrift, system-ui, sans-serif';
  g.fillText(sub || (String(Math.round(hdg) % 360).padStart(3, '0') + '°'), W / 2, 8.5);
  g.fillStyle = '#6db3ff'; g.fillRect(W / 2 - 3, Hh - 5, 6, 5);
}
// Retícula central: cruz con hueco + marcas de caída del proyectil calculadas con su velocidad y gravedad reales.
// spec = { ballistic: {speed, gravity} | null, fovDeg }
export function drawVehReticle(spec) {
  const cv = $('vcross'); if (!cv) return;
  const g = cv.getContext('2d'), W = cv.width, M = W / 2;
  g.clearRect(0, 0, W, W);
  g.shadowColor = '#000'; g.shadowBlur = 3;
  const seg = (x1, y1, x2, y2) => { g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); };
  g.strokeStyle = 'rgba(235,242,250,.92)'; g.lineWidth = 2;
  seg(M - 150, M, M - 22, M); seg(M + 22, M, M + 150, M); seg(M, M - 110, M, M - 22);
  g.lineWidth = 1.5;
  for (let i = 1; i <= 5; i++) { seg(M - 22 - i * 25, M - 4, M - 22 - i * 25, M + 4); seg(M + 22 + i * 25, M - 4, M + 22 + i * 25, M + 4); }
  g.fillStyle = '#6db3ff'; g.fillRect(M - 1.5, M - 1.5, 3, 3);
  if (spec && spec.ballistic) {
    const { speed, gravity } = spec.ballistic;
    const pxPerRad = (innerHeight / 2) / Math.tan((spec.fovDeg * Math.PI / 180) / 2);
    g.font = '700 11px Bahnschrift, system-ui, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'middle';
    for (const d of [200, 350, 500]) {
      const t = d / speed, drop = 0.5 * gravity * t * t;
      const y = M + Math.atan2(drop, d) * pxPerRad;
      if (y > W - 8) break;
      const w = d === 350 ? 26 : 16;
      g.strokeStyle = '#6db3ff'; g.lineWidth = 2; seg(M - w, y, M + w, y);
      g.fillStyle = '#6db3ff'; g.fillText(String(d), M + w + 5, y);
    }
  }
  g.shadowBlur = 0;
}

// ------------------------------------------------------------------ marcador
export function renderScoreboard(roster, myId, show) {
  const el = $('scoreboard');
  el.classList.toggle('hidden', !show);
  if (!show) return;
  const cols = [myTeamRef.v, 1 - myTeamRef.v].map((t) => {
    const list = [...roster.values()].filter((p) => p.team === t).sort((a, b) => b.score - a.score);
    const rows = list.map((p) => `<tr class="${p.id === myId ? 'me' : ''}"><td>${esc(p.name)}${p.bot ? '<span class="bot">BOT</span>' : ''}${p.squad ? `<span class="sq">${esc(SQUAD.names[p.squad - 1] || p.squad)}</span>` : ''}</td><td>${CLASSES[p.cls]?.icon || ''}</td><td>${p.kills}</td><td>${p.deaths}</td><td>${p.score}</td></tr>`).join('');
    return `<div class="sbCol"><h3 class="${tc(t)}">${TEAMS[t].name}</h3><table><tr><th>Soldado</th><th></th><th>B</th><th>M</th><th>Puntos</th></tr>${rows}</table></div>`;
  });
  const head = `<div class="x-sbhead">${esc(info.mapName)} · ${esc(info.modeName)}</div>`;
  el.innerHTML = head + cols.join('');
}

// ------------------------------------------------------------------ menú de despliegue
const SAVE_KEY = 'ldf_loadout';
export const sel = { cls: 'assault', byClass: {}, sec: 'p9', sp: 'base' };
try { Object.assign(sel, JSON.parse(localStorage.getItem(SAVE_KEY) || '{}')); } catch {}
if (!CLASSES[sel.cls]) sel.cls = 'assault';
if (!sel.byClass || typeof sel.byClass !== 'object') sel.byClass = {};
if (!SECONDARIES.includes(sel.sec)) sel.sec = SECONDARIES[0];
function save() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(sel)); } catch {} }

// Sanea el loadout guardado contra el catálogo y contra lo desbloqueado
function normalizeSel() {
  for (const cls of Object.keys(CLASSES)) {
    const cur = sel.byClass[cls] || {};
    const lo = { cls, pri: cur.pri, sec: sel.sec, sight: cur.sight, barrel: cur.barrel, grip: cur.grip };
    let r = null;
    if (unlocked) r = restrictLoadout(unlocked, lo);
    else r = restrictLoadout({ weapons: new Set(Object.keys(WEAPONS)), sights: new Set(Object.keys(SIGHTS)), barrels: new Set(Object.keys(BARRELS)), grips: new Set(Object.keys(GRIPS)) }, lo);
    if (!r) continue;
    sel.byClass[cls] = { pri: r.pri, sight: r.sight, barrel: r.barrel, grip: r.grip };
    if (cls === sel.cls) sel.sec = r.sec;
  }
  save();
}
function classSel(cls) {
  if (!sel.byClass[cls]) {
    const pri = CLASSES[cls].primaries[0];
    sel.byClass[cls] = { pri, sight: WEAPONS[pri].sights[0], barrel: 'none', grip: 'none' };
    normalizeSel();
  }
  return sel.byClass[cls];
}
export function currentLoadout() {
  const c = classSel(sel.cls);
  return { cls: sel.cls, pri: c.pri, sec: sel.sec, sight: c.sight, barrel: c.barrel, grip: c.grip, sp: sel.sp };
}
const lockedW = (id) => !!unlocked && !unlocked.weapons.has(id);
const lockedA = (kind, id) => !!unlocked && !attachmentAllowed(unlocked, classSel(sel.cls).pri, kind, id);
const lockedS = (wid, id) => !!unlocked && !sightAllowed(unlocked, wid, id);
const lockTag = (kind, id) => `Nivel ${unlockLevel(kind, id)}`;

function renderAccount() {
  const el = $('dAccount');
  if (!account) { el.replaceChildren(); return; }
  const need = account.xpToNext > 0 ? account.xpIntoLevel + account.xpToNext : 0;
  const pct = need ? Math.round(100 * account.xpIntoLevel / need) : 100;
  el.innerHTML = `<span class="x-badge">NIV ${account.level}</span>`
    + `<span class="x-acc-name"><b>${esc(account.username)}</b> <span style="color:var(--dim)">· ${esc(account.rank)}</span></span>`
    + `<span class="x-xpbar" style="width:110px;height:6px"><i style="width:${pct}%"></i></span>`
    + `<span class="x-credits" style="color:var(--dim)">${account.credits ?? 0} cr.</span>`;
}

let deployCtx = null;
let deployZoom = 1;
let mapTargets = [];
$('dCustomize').onclick = () => { $('dLoadout').classList.remove('hidden'); $('dLoadClose').focus(); };
$('dLoadClose').onclick = () => { $('dLoadout').classList.add('hidden'); $('dCustomize').focus(); };
$('dZoom').onclick = () => { deployZoom = deployZoom === 1 ? 1.4 : 1; $('dZoom').textContent = `Zoom ×${deployZoom}`; renderDeployMap(); };
$('dSpawnBtn').onclick = () => {
  if (!deployCtx) return;
  const selectable = spawnOptions().filter(o => o.ok);
  selectSpawn(selectable[(selectable.findIndex(o => o.id === sel.sp) + 1) % selectable.length].id);
};
$('dSquadBtn').onclick = () => { $('dSquad').scrollIntoView({block:'nearest'}); $('squadList').querySelector('button')?.focus(); };
$('deployMap').onclick = (e) => {
  if (!deployCtx) return;
  const c = $('deployMap'), r = c.getBoundingClientRect();
  const x = (e.clientX - r.left) * c.width / r.width, y = (e.clientY - r.top) * c.height / r.height;
  const pick = mapTargets.reduce((best, t) => { const d = Math.hypot(x-t.x,y-t.y); return d < best.d ? {...t,d} : best; }, {d: 28});
  if (pick.id) selectSpawn(pick.id);
  else if (e.shiftKey && deployCtx.squads.find(s => s.leader === deployCtx.id)) {
    const size = c.width * deployZoom;
    deployCtx.send({t:'squad_mark',x:(x-c.width/2)*2*mapHalf/size,z:(y-c.height/2)*2*mapHalf/size});
  }
};
function selectSpawn(id) {
  if (!spawnOptions().some(o => o.id === id && o.ok)) return;
  sel.sp = id;
  renderSpawns(); renderDeployMap();
}
export function refreshSquads(ctx) {
  if (!deployCtx) return;
  deployCtx = {...deployCtx, ...ctx};
  const list = $('squadList');
  list.replaceChildren();
  const mine = ctx.squads.find(s => s.m.includes(ctx.id));
  const button = (label, msg, disabled = false) => {
    const b=document.createElement('button'); b.type='button'; b.textContent=label; b.disabled=disabled;
    b.onclick=()=>ctx.send(msg); list.append(b);
  };
  for (const group of ctx.squads) {
    const label = `${group.name || 'Escuadrón ' + group.n} · ${group.m.length}/4`;
    button(group === mine ? `${label} · tu escuadrón` : `Unirse: ${label}`, {t:'squad_join',sq:group.n}, group === mine || group.m.length >= 4);
  }
  if (mine) {
    button('Salir del escuadrón', {t:'squad_leave'});
    if (mine.leader === ctx.id) list.append('Mayús + clic en el mapa para marcar una posición.');
  } else button('Crear escuadrón', {t:'squad_create'}, ctx.squads.length >= 8);
  renderSpawns(); renderDeployMap();
}
export function openDeploy(ctx) {
  deployCtx = ctx;
  $('deploy').classList.remove('hidden');
  $('dTeam').innerHTML = `· <span class="ally">${TEAMS[ctx.team].name}</span>`;
  renderAccount();
  renderDeploy();
  refreshSquads(ctx);
}
export function closeDeploy() { $('deploy').classList.add('hidden'); $('dLoadout').classList.add('hidden'); deployCtx = null; }
export function deployOpen() { return !!deployCtx; }
export function refreshDeploy(ctx) { if (deployCtx) { deployCtx = { ...deployCtx, ...ctx }; renderSpawns(); renderDeployMap(); } }

function stat(label, v) { return `<span>${label}</span><div class="bar"><i style="width:${Math.max(4, Math.min(100, v * 100))}%"></i></div>`; }
function optDiv(cls, html, locked, onclick) {
  const d = document.createElement('div');
  d.className = cls + (locked ? ' x-lock' : '');
  d.innerHTML = html;
  d.onclick = locked ? () => notifyLocked(d) : onclick;
  return d;
}
function notifyLocked(el) { if (el.animate) el.animate([{ transform: 'translateX(-3px)' }, { transform: 'translateX(3px)' }, { transform: 'none' }], { duration: 160 }); }

function renderDeploy() {
  const cl = $('classList');
  cl.innerHTML = '';
  for (const [id, c] of Object.entries(CLASSES)) {
    const d = document.createElement('button');
    d.type = 'button'; d.setAttribute('role','tab'); d.setAttribute('aria-selected', String(sel.cls === id));
    d.className = 'cTab' + (sel.cls === id ? ' sel' : '');
    d.title = `${c.desc} · Equipo: ${GADGETS[c.gadget].name}`;
    d.setAttribute('aria-label', `${c.name} · ${GADGETS[c.gadget].name}`);
    d.innerHTML = `<span class="ic">${c.icon}</span><div><div class="nm">${id === 'recon' ? 'Recon.' : c.name}</div><div class="tm">${GADGETS[c.gadget].name}</div></div>`;
    d.onclick = () => { sel.cls = id; save(); renderDeploy(); };
    cl.appendChild(d);
  }
  $('classDesc').textContent = CLASSES[sel.cls].desc;
  const cs = classSel(sel.cls);
  const pl = $('priList'); pl.innerHTML = '';
  for (const wid of CLASSES[sel.cls].primaries) {
    const W = WEAPONS[wid], lk = lockedW(wid);
    pl.appendChild(optDiv('opt' + (cs.pri === wid ? ' sel' : ''),
      `<div><div class="nm">${W.name}${lk ? ` <span class="x-badge dim">${lockTag('weapon', wid)}</span>` : ''}</div><div class="ty">${W.type} · ${W.rpm} dpm · cargador ${W.mag}</div></div>`,
      lk, () => { cs.pri = wid; if (!W.sights.includes(cs.sight) || lockedS(wid, cs.sight)) cs.sight = W.sights.find((s) => !lockedS(wid, s)) || W.sights[0]; save(); renderDeploy(); }));
  }
  const W = WEAPONS[cs.pri];
  $('dKit').textContent = `${W.name} · ${WEAPONS[sel.sec].name} · ${GADGETS[CLASSES[sel.cls].gadget].name}`;
  const dmg = (W.dmg * (W.pellets || 1)) / 100;
  $('statBox').innerHTML = stat('Daño', dmg) + stat('Cadencia', W.rpm / 900) + stat('Alcance', W.r1 / 220) + stat('Control', 1 - W.recoil / 4) + stat('Movilidad', (W.speed - 0.85) / 0.25);
  const ab = $('attachBox'); ab.innerHTML = '';
  const row = (label, opts, cur, cb) => {
    const r = document.createElement('div'); r.className = 'attRow';
    r.innerHTML = `<span class="al">${label}</span>`;
    for (const [k, name, lk, tag] of opts) {
      const c = document.createElement('span'); c.className = 'chip' + (cur === k ? ' sel' : '') + (lk ? ' x-lock' : '');
      c.textContent = lk ? `${name} · ${tag}` : name;
      if (lk) { c.onclick = () => notifyLocked(c); }
      else c.onclick = () => { cb(k); save(); renderDeploy(); };
      r.appendChild(c);
    }
    ab.appendChild(r);
  };
  row('Mira', W.sights.map((k) => [k, SIGHTS[k].name, lockedS(cs.pri, k), `Nivel ${unlockLevel('sight', k)}`]), cs.sight, (k) => { cs.sight = k; });
  if (W.noAttach) {
    const na = document.createElement('div'); na.className = 'attRow'; na.innerHTML = '<span class="al" style="width:auto">Esta arma no admite cañón ni empuñadura</span>'; ab.appendChild(na);
  } else {
    row('Cañón', Object.entries(BARRELS).map(([k, v]) => [k, v.name, lockedA('barrel', k), `Nivel ${unlockLevel('barrel', k)}`]), cs.barrel, (k) => { cs.barrel = k; });
    row('Empuñ.', Object.entries(GRIPS).map(([k, v]) => [k, v.name, lockedA('grip', k), `Nivel ${unlockLevel('grip', k)}`]), cs.grip, (k) => { cs.grip = k; });
  }
  const sl = $('secList'); sl.innerHTML = '';
  const r = document.createElement('div'); r.className = 'attRow';
  for (const wid of SECONDARIES) {
    const lk = lockedW(wid);
    const c = document.createElement('span'); c.className = 'chip' + (sel.sec === wid ? ' sel' : '') + (lk ? ' x-lock' : '');
    c.textContent = lk ? `${WEAPONS[wid].name} · Nivel ${unlockLevel('weapon', wid)}` : WEAPONS[wid].name;
    if (lk) { c.onclick = () => notifyLocked(c); }
    else c.onclick = () => { sel.sec = wid; save(); renderDeploy(); };
    r.appendChild(c);
  }
  sl.appendChild(r);
  renderSpawns();
  renderDeployMap();
}

function spawnOptions() {
  const ctx = deployCtx;
  const opts = [{ id: 'base', name: 'Base principal', ok: true }];
  if (info.hasFlags) {
    ctx.flagDefs.forEach((f, i) => {
      const owner = ctx.flags[i] ? ctx.flags[i][0] : -1;
      opts.push({ id: f.id, name: `Bandera ${f.id}`, ok: owner === ctx.team });
    });
  }
  const group = ctx.squads.find(s => s.m.includes(ctx.id));
  for (const ally of ctx.allies) if (group?.m.includes(ally.id)) opts.push({id:`sq:${ally.id}`,name:`Escuadrón · ${ally.name}`,ok:true,x:ally.x,z:ally.z});
  if (ctx.beacon) opts.push({ id: 'beacon', name: 'Baliza de despliegue', ok: true });
  for (const v of ctx.vehicles) {
    if (v.team !== ctx.team || v.destroyed) continue;
    const free = v.seats.findIndex((s) => s < 0);
    opts.push({ id: 'v:' + v.id, name: `${VEHICLES[v.type].name} #${v.id}${free < 0 ? ' (lleno)' : ''}`, ok: free >= 0 });
  }
  return opts;
}
function renderSpawns() {
  if (!deployCtx) return;
  const opts = spawnOptions();
  if (!opts.find((o) => o.id === sel.sp && o.ok)) sel.sp = 'base';
  const selected = opts.find(o => o.id === sel.sp);
  $('dSpawnBtn').textContent = `Punto: ${selected?.name || 'Base'}`;
  const my = deployCtx.team, tk = deployCtx.tickets || [0, 0];
  const owned = info.hasFlags ? deployCtx.flags.filter((f) => f && f[0] === my).length : 0;
  const bk = `${my}|${tk[0]}|${tk[1]}|${owned}|${info.ticketMax}`;
  const bando = $('dBando');
  if (bando.dataset.k !== bk) {
    bando.dataset.k = bk;
    bando.innerHTML = `<h4>BANDO</h4><div class="dBandoTop"><span class="dBandoName ally">${esc(TEAMS[my].name)}</span><span class="wp-tag">${info.hasFlags ? `Banderas ${owned}/${deployCtx.flagDefs.length}` : 'Bajas'}</span></div>`
      + `<div class="dTickets"><div class="ally"><b>${tk[my]}</b><div class="bar"><i style="width:${Math.max(0, 100 * tk[my] / info.ticketMax)}%"></i></div></div><div class="lbl">TICKETS</div><div class="foe"><b>${tk[1 - my]}</b><div class="bar"><i style="width:${Math.max(0, 100 * tk[1 - my] / info.ticketMax)}%"></i></div></div></div>`;
  }
  const box = $('spawnList');
  const signature = JSON.stringify(opts.map(({id,name,ok}) => [id,name,ok,id===sel.sp]));
  if (box.dataset.signature === signature) return;
  box.dataset.signature = signature; box.replaceChildren();
  for (const o of opts) {
    const d=document.createElement('button'); d.type='button'; d.textContent=o.name;
    d.className='opt'+(o.id===sel.sp?' sel':''); d.disabled=!o.ok;
    d.setAttribute('aria-pressed', String(o.id===sel.sp)); d.onclick=()=>selectSpawn(o.id); box.append(d);
  }
}
function renderDeployMap() {
  if (!deployCtx || !staticMap) return;
  if (!$('dMapLegend').childElementCount) $('dMapLegend').innerHTML='<span><i style="background:#6db3ff"></i>Aliado</span><span><i style="background:#61edbc"></i>Escuadrón</span><span><i style="background:#ff6969"></i>Rival</span><span><i style="background:#e6edf5"></i>Neutral</span>';
  const c=$('deployMap'), g=c.getContext('2d'), size=c.width*deployZoom, center=c.width/2;
  g.drawImage(staticMap,center-size/2,center-size/2,size,size);
  g.fillStyle='rgba(7,17,30,.25)'; g.fillRect(0,0,c.width,c.height);
  g.strokeStyle='#7db9ef33'; g.lineWidth=1;
  for(let i=1;i<8;i++){const n=i*c.width/8;g.beginPath();g.moveTo(n,0);g.lineTo(n,c.height);g.moveTo(0,n);g.lineTo(c.width,n);g.stroke();}
  const P=(x,z)=>[center+x*size/(2*mapHalf),center+z*size/(2*mapHalf)];
  const group=deployCtx.squads.find(s=>s.m.includes(deployCtx.id));
  const allowed=new Set(spawnOptions().filter(o=>o.ok).map(o=>o.id));
  mapTargets=[];
  function badge(x,z,label,color,id) {
    const [px,py]=P(x,z);
    if (id && allowed.has(id)) mapTargets.push({x:px,y:py,id});
    g.fillStyle='#07111de8';g.fillRect(px-13,py-13,26,26);
    g.strokeStyle=id===sel.sp?'#fff':color;g.lineWidth=id===sel.sp?3:1.5;g.strokeRect(px-13,py-13,26,26);
    g.fillStyle=color;g.font='bold 14px monospace';g.textAlign='center';g.textBaseline='middle';g.fillText(label,px,py);
  }
  for (const a of deployCtx.allies) { const [x,y]=P(a.x,a.z);g.fillStyle=group?.m.includes(a.id)?'#61edbc':'#68bdff';g.fillRect(x-3,y-3,6,6); if(group?.m.includes(a.id)) mapTargets.push({x,y,id:`sq:${a.id}`}); }
  if(info.hasFlags) deployCtx.flagDefs.forEach((f,i)=>{const owner=deployCtx.flags[i]?.[0];badge(f.x,f.z,f.id,owner<0?'#e6edf5':owner===deployCtx.team?'#6db3ff':'#ff6969',f.id);});
  deployCtx.bases.forEach((b,t)=>badge(b.x,b.z,t===deployCtx.team?'BQ':'EN',t===deployCtx.team?'#6db3ff':'#ff6969',t===deployCtx.team?'base':null));
  if(deployCtx.beacon) badge(deployCtx.beacon.x,deployCtx.beacon.z,'B','#79e7ff','beacon');
  for(const v of deployCtx.vehicles) if(v.team===deployCtx.team&&!v.destroyed) badge(v.x,v.z,'V','#a8d5ff',`v:${v.id}`);
  if(deployCtx.mark) badge(deployCtx.mark.x,deployCtx.mark.z,'!','#61edbc');
}
export function setDeployButton(secondsLeft, roundOver) {
  const b = $('deployBtn');
  $('dTimer').textContent = roundOver ? 'RONDA CERRADA' : secondsLeft > 0 ? `REAPARICIÓN · ${Math.ceil(secondsLeft)} S` : 'LISTO PARA DESPLEGAR';
  if (roundOver) { b.disabled = true; b.textContent = 'FIN DE RONDA'; return; }
  if (secondsLeft > 0) { b.disabled = true; b.textContent = `DESPLEGAR EN ${Math.ceil(secondsLeft)}`; }
  else { b.disabled = false; b.textContent = 'DESPLEGAR'; }
}

// ------------------------------------------------------------------ fin de ronda
function ensure(parentId, id, cls, css) {
  let el = $(id);
  if (!el) { el = document.createElement('div'); el.id = id; el.className = cls; el.style.cssText = css; $(parentId).appendChild(el); }
  return el;
}
export function showRoundEnd({ won, teamName, mvp, secs, next, roster, myId }) {
  const re = $('roundEnd');
  $('reTitle').textContent = won ? 'VICTORIA' : 'DERROTA';
  $('reTitle').className = 'reTitle ' + (won ? 'win' : 'lose');
  $('reSub').textContent = `${teamName} gana la ronda · MVP: ${mvp} · Nueva ronda en ${secs} s`;
  const nx = ensure('roundEnd', 'x-next', 'x-next', '');
  nx.textContent = next ? `Siguiente: ${next.map} · ${next.mode}` : '';
  const res = $('x-result'); if (res) res.remove();
  const top = [...roster.values()].sort((a, b) => b.score - a.score).slice(0, 5);
  $('reBoard').innerHTML = top.map((p, i) => `<div class="x-reRow${p.id === myId ? ' me' : ''}"><span class="${tc(p.team)}">${i + 1}. ${esc(p.name)}</span><span>${p.score} pts · ${p.kills}/${p.deaths}</span></div>`).join('');
  re.classList.remove('hidden');
  if (re.animate) re.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400 });
  if (re.firstChild && re.firstChild.animate) $('reTitle').animate([{ transform: 'scale(1.5)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 450, easing: 'cubic-bezier(.2,.9,.3,1.2)' });
}
export function hideRoundEnd() { $('roundEnd').classList.add('hidden'); const r = $('x-result'); if (r) r.remove(); }

let resAnim = 0;
export function showResult(m) {
  if (!$('roundEnd')) return;
  const box = ensure('roundEnd', 'x-result', 'x-result', '');
  const startXp = Math.max(0, m.xp - m.xpGained);
  box.innerHTML = `<div class="x-title">Resultado de la ronda</div>`
    + `<div class="x-row"><span>Experiencia</span><b>+${m.xpGained} XP</b></div>`
    + `<div class="x-row"><span>Créditos</span><b>+${m.creditsGained}</b></div>`
    + `<div class="x-row"><span class="x-res-lvl"></span><span class="x-res-xp" style="color:var(--dim);font-size:12px"></span></div>`
    + `<div class="x-xpbar"><i class="x-res-bar" style="transition:none"></i></div>`
    + `<div class="x-up x-res-up"></div>`
    + `<div class="x-res-unl"></div>`;
  const KIND = { weapon: 'Arma', sight: 'Mira', barrel: 'Cañón', grip: 'Empuñadura', vehicle: 'Vehículo' };
  const bar = box.querySelector('.x-res-bar'), lv = box.querySelector('.x-res-lvl'), xpEl = box.querySelector('.x-res-xp');
  const levelAt = (xp) => { let l = 1; while (l < 100 && xp >= xpForLevel(l + 1)) l++; return l; };
  const t0 = performance.now(), dur = 1800;
  cancelAnimationFrame(resAnim);
  const step = (now) => {
    const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    const xp = startXp + (m.xp - startXp) * e, l = levelAt(xp);
    const lo = xpForLevel(l), hi = l >= 100 ? lo : xpForLevel(l + 1);
    bar.style.width = (hi > lo ? 100 * (xp - lo) / (hi - lo) : 100) + '%';
    lv.textContent = `NIVEL ${l} · ${m.rank}`;
    xpEl.textContent = hi > lo ? `${Math.round(xp - lo)} / ${hi - lo} XP` : 'Nivel máximo';
    if (k < 1) resAnim = requestAnimationFrame(step);
    else if (m.levelUp) {
      const up = box.querySelector('.x-res-up'); up.textContent = `¡SUBISTE AL NIVEL ${m.level}!`;
      if (up.animate) up.animate([{ transform: 'scale(.6)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 400, easing: 'cubic-bezier(.2,.9,.3,1.4)' });
    }
  };
  resAnim = requestAnimationFrame(step);
  if (m.newUnlocks && m.newUnlocks.length) {
    box.querySelector('.x-res-unl').innerHTML = '<div class="x-title">Nuevos desbloqueos</div><ul>'
      + m.newUnlocks.map((u) => `<li class="x-unlock">${esc(KIND[u.kind] || u.kind)}: <b>${esc(u.name)}</b></li>`).join('') + '</ul>';
  }
}
