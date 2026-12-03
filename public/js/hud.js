// Interfaz: HUD, minimapa, marcador, menú de despliegue, pantalla de fin de ronda
import { WEAPONS, CLASSES, SECONDARIES, SIGHTS, BARRELS, GRIPS, GADGETS, VEHICLES, weaponLabel } from '/shared/weapons.js';
import { TEAMS } from '/shared/constants.js';
import { unlockLevel, restrictLoadout, attachmentAllowed, sightAllowed, xpForLevel } from '/shared/progression.js';

const $ = (id) => document.getElementById(id);
export { $ };
let staticMap = null;
let mapHalf = 200;               // metros representados a cada lado del centro en staticMap (400 px)
const info = { mapName: '', modeName: '', ticketMax: 300, hasFlags: true, tdm: false, room: '' };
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
  const ground = map.style === 'urban' ? th.asphalt ?? 0x4a4b4e : map.style === 'port' ? th.grassA : th.grassA;
  g.fillStyle = shadeHex(ground, map.style === 'urban' ? 1 : 0.62); g.fillRect(0, 0, 400, 400);
  if (map.style === 'urban') {
    const S = th.block || 36, H = th.blockHalf || 12;
    g.fillStyle = shadeHex(th.grassB, 0.8);
    for (let x = -Math.ceil(limit / S) * S; x <= limit; x += S)
      for (let z = -Math.ceil(limit / S) * S; z <= limit; z += S) g.fillRect(X(x - H), X(z - H), 2 * H * k, 2 * H * k);
  }
  // fuera del límite jugable
  g.fillStyle = 'rgba(20,18,16,.62)';
  const e = X(-limit), f = X(limit);
  g.fillRect(0, 0, 400, e); g.fillRect(0, f, 400, 400 - f); g.fillRect(0, e, e, f - e); g.fillRect(f, e, 400 - f, f - e);
  g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 1.5; g.strokeRect(e, e, f - e, f - e);
  const kindCol = { rock: '#6b6a63', sand: '#8f8160', crate: '#7a6040', wall: '#8d877c', car: '#a05a4a', container: '#b0563f', crane: '#c8a830', hangar: '#8c9096' };
  for (const b of map.boxes) {
    if (b.k === 'tree') { g.fillStyle = shadeHex(th.leaf, 0.8); g.beginPath(); g.arc(X((b.x0 + b.x1) / 2), X((b.z0 + b.z1) / 2), Math.max(1.4, 2.2 * k), 0, 6.3); g.fill(); continue; }
    g.fillStyle = kindCol[b.k] || (map.style === 'urban' ? shadeHex(b.c, 0.9) : '#b5ad9e');
    g.fillRect(X(b.x0), X(b.z0), Math.max(1.2, (b.x1 - b.x0) * k), Math.max(1.2, (b.z1 - b.z0) * k));
  }
  for (const [i, b] of map.bases.entries()) {
    g.strokeStyle = i === 0 ? '#4f8ff7' : '#f05252'; g.lineWidth = 2;
    g.beginPath(); g.arc(X(b.x), X(b.z), 22 * k, 0, 6.3); g.stroke();
  }
  staticMap = c;
  return c;
}

// ------------------------------------------------------------------ HUD básico
export function setTickets(tk, maxT = info.ticketMax) {
  $('tk0').textContent = tk[0]; $('tk1').textContent = tk[1];
  $('tkb0').style.width = Math.max(0, 100 * tk[0] / maxT) + '%';
  $('tkb1').style.width = Math.max(0, 100 * tk[1] / maxT) + '%';
}
let flagEls = null;
function resetFlagsHud() {
  const box = $('flagsHud');
  if (!box) return;
  box.innerHTML = ''; flagEls = null;
  if (!info.hasFlags) {
    const d = document.createElement('div'); d.className = 'x-tdm'; d.textContent = 'BAJAS RESTANTES';
    d.style.cssText = 'font-weight:800;font-size:11px;letter-spacing:.18em;opacity:.85;white-space:nowrap';
    box.appendChild(d);
  }
}
export function setFlagsHud(flags, myTeam, ids) {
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
    el.style.borderColor = owner === 0 ? 'var(--us)' : owner === 1 ? 'var(--ru)' : '#fff6';
    const fill = el.firstChild;
    const side = v < 0 ? 0 : 1;
    fill.style.height = (Math.abs(v) * 100) + '%';
    fill.style.background = v === 0 ? 'transparent' : side === 0 ? 'var(--us)' : 'var(--ru)';
  });
}
let lastHp = 100, hpGhost = null;
export function setHealth(hp) {
  const n = Math.max(0, Math.ceil(hp));
  const num = $('hpNum');
  if (num.textContent !== String(n)) num.textContent = n;
  const b = $('hpBar');
  b.style.width = Math.max(0, hp) + '%';
  b.style.background = hp > 60 ? '#e8ecef' : hp > 30 ? '#f5a524' : '#f05252';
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
  $('gren').textContent = '● ' + gren;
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
    const col = kind === 'kill' ? '#ff3b3b' : '#f5a524';
    r.style.cssText = `position:absolute;left:50%;top:50%;width:46px;height:46px;margin:-23px;border:2px solid ${col};border-radius:50%;pointer-events:none`;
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
  const k = killer && killer.id !== victim?.id ? `<span class="c${killer.team}">${esc(killer.name)}</span>` : '';
  d.innerHTML = `${k}<span class="w">[${esc(weaponLabel(wid))}${head ? ' ✦' : ''}]</span><span class="c${victim?.team ?? 0}">${esc(victim?.name || '?')}</span>`;
  if (mine) d.style.boxShadow = '0 0 8px rgba(245,165,36,.55)';
  if (died) d.style.boxShadow = '0 0 8px rgba(240,82,82,.55)';
  box.appendChild(d);
  if (d.animate) d.animate([{ transform: 'translateX(24px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 180, easing: 'ease-out' });
  while (box.children.length > 6) box.firstChild.remove();
  setTimeout(() => d.remove(), 7000);
}
export function chatLine(name, team, msg) {
  const d = document.createElement('div');
  d.innerHTML = `<span class="c${team}">${esc(name)}:</span> ${esc(msg)}`;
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
  bar.style.background = v < 0 ? 'var(--us)' : v > 0 ? 'var(--ru)' : '#fff';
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
    if (card) { c.fillStyle = deg === 0 ? '#f5a524' : '#fff'; c.fillText(['N', 'E', 'S', 'O'][deg / 90], x, 9); }
    else if (deg % 45 === 0) { c.fillStyle = 'rgba(255,255,255,.55)'; c.fillText(String(deg), x, 9); }
  }
  for (const it of items) {
    const a = wrapA(Math.atan2(-(it.x - me.x), -(it.z - me.z)) - yaw);
    if (Math.abs(a) > FOV / 2) continue;
    const x = X(a);
    c.fillStyle = it.color;
    if (it.kind === 'flag') { c.beginPath(); c.arc(x, 20, 8, 0, 6.3); c.fill(); c.fillStyle = '#000'; c.fillText(it.label, x, 21); }
    else { c.beginPath(); c.moveTo(x, 12); c.lineTo(x - 5, 24); c.lineTo(x + 5, 24); c.closePath(); c.fill(); }
  }
  c.fillStyle = '#f5a524'; c.beginPath(); c.moveTo(W / 2, Hh - 4); c.lineTo(W / 2 - 5, Hh); c.lineTo(W / 2 + 5, Hh); c.closePath(); c.fill();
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
      g.fillStyle = 'rgba(8,11,15,.55)'; g.beginPath(); g.arc(x, y, 14, 0, 6.3); g.fill();
      g.strokeStyle = it.color; g.lineWidth = 2.5; g.stroke();
      g.fillStyle = '#fff'; g.font = 'bold 15px system-ui,sans-serif'; g.fillText(it.label, x, y + 1);
      g.font = '600 11px system-ui,sans-serif'; g.fillStyle = '#fff'; g.shadowColor = '#000'; g.shadowBlur = 3; g.fillText(dist + ' m', x, y + 25); g.shadowBlur = 0;
    } else if (it.kind === 'enemy') {
      g.fillStyle = it.color; g.strokeStyle = 'rgba(0,0,0,.7)'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(x, y + 8); g.lineTo(x - 7, y - 5); g.lineTo(x + 7, y - 5); g.closePath(); g.fill(); g.stroke();
      if (dist > 15) { g.font = '600 10px system-ui,sans-serif'; g.fillStyle = '#fff'; g.shadowColor = '#000'; g.shadowBlur = 3; g.fillText(dist + ' m', x, y - 12); g.shadowBlur = 0; }
    } else {
      g.fillStyle = it.color; g.beginPath(); g.moveTo(x, y - 8); g.lineTo(x + 6, y); g.lineTo(x, y + 8); g.lineTo(x - 6, y); g.closePath(); g.fill();
      g.font = '600 10px system-ui,sans-serif'; g.fillStyle = '#fff'; g.shadowColor = '#000'; g.shadowBlur = 3; g.fillText(it.label + ' ' + dist + ' m', x, y + 18); g.shadowBlur = 0;
    }
  }
}

// ------------------------------------------------------------------ minimapa
export function drawMinimap(me, yaw, flags, flagDefs, mates, enemies, vehicles, beacon, settings, mark) {
  const angle = settings.minimapRotate ? yaw : 0;
  const c = $('minimap');
  const g = c.getContext('2d');
  const W = c.width, R = W / 2;
  const s = R / [0,145,95,55][settings.minimapZoom];
  $('mmZoomLbl').textContent = `ZOOM ${settings.minimapZoom}`;
  $('mmModeLbl').textContent = settings.minimapRotate ? 'ROTA' : 'NORTE';
  g.clearRect(0, 0, W, W);
  g.save();
  g.fillStyle = '#101c28'; g.fillRect(0, 0, W, W);
  g.translate(R, R);
  g.rotate(angle);
  if (staticMap) g.drawImage(staticMap, -(me.x + mapHalf) * s, -(me.z + mapHalf) * s, 2 * mapHalf * s, 2 * mapHalf * s);
  // vehículos
  for (const v of vehicles) {
    g.save();
    g.translate((v.x - me.x) * s, (v.z - me.z) * s);
    g.rotate(-v.yaw);
    g.fillStyle = v.color;
    const L = v.type === 'tank' ? 7 : 5, Wd = v.type === 'tank' ? 4 : 3;
    g.fillRect(-Wd / 2 * s * 1.3, -L / 2 * s * 1.3, Wd * s * 1.3, L * s * 1.3);
    g.restore();
  }
  for (const m of mates) { g.fillStyle = m.squad ? '#61edbc' : '#4f8ff7'; dot(g, (m.x - me.x) * s, (m.z - me.z) * s, 3.2); }
  for (const e of enemies) { g.fillStyle = '#ff4040'; dot(g, (e.x - me.x) * s, (e.z - me.z) * s, 3.2); }
  if (mark) {g.fillStyle='#61edbc';g.fillRect((mark.x-me.x)*s-4,(mark.z-me.z)*s-4,8,8);}
  if (beacon) { g.fillStyle = '#9ff'; dot(g, (beacon.x - me.x) * s, (beacon.z - me.z) * s, 3); }
  g.restore();
  // banderas (letras sin rotar)
  flagDefs.forEach((f, i) => {
    const dx = f.x - me.x, dz = f.z - me.z;
    let sx = (dx * Math.cos(angle) - dz * Math.sin(angle)) * s, sy = (dx * Math.sin(angle) + dz * Math.cos(angle)) * s;
    const d = Math.max(Math.abs(sx),Math.abs(sy));
    if (d > R - 10) { sx *= (R - 10) / d; sy *= (R - 10) / d; }
    const owner = flags[i] ? flags[i][0] : -1;
    g.fillStyle = owner === 0 ? '#4f8ff7' : owner === 1 ? '#f05252' : '#ddd';
    g.fillRect(R+sx-8,R+sy-8,16,16);
    g.fillStyle = '#000'; g.font = 'bold 11px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(f.id, R + sx, R + sy + 1);
  });
  // yo
  g.save();g.translate(R,R);g.rotate(angle-yaw);g.fillStyle='#e6edf5';
  g.beginPath();g.moveTo(0,-7);g.lineTo(-5,5);g.lineTo(5,5);g.closePath();g.fill();g.restore();
}
function dot(g, x, y, r) { g.beginPath(); g.arc(x, y, r, 0, 6.3); g.fill(); }

// ------------------------------------------------------------------ marcador
export function renderScoreboard(roster, myId, show) {
  const el = $('scoreboard');
  el.classList.toggle('hidden', !show);
  if (!show) return;
  const cols = [0, 1].map((t) => {
    const list = [...roster.values()].filter((p) => p.team === t).sort((a, b) => b.score - a.score);
    const rows = list.map((p) => `<tr class="${p.id === myId ? 'me' : ''}"><td>${esc(p.name)}${p.bot ? '<span class="bot">BOT</span>' : ''}</td><td>${CLASSES[p.cls]?.icon || ''}</td><td>${p.kills}</td><td>${p.deaths}</td><td>${p.score}</td></tr>`).join('');
    return `<div class="sbCol"><h3 class="c${t}">${TEAMS[t].name}</h3><table><tr><th>Soldado</th><th></th><th>B</th><th>M</th><th>Puntos</th></tr>${rows}</table></div>`;
  });
  const head = `<div class="x-sbhead" style="position:absolute;top:4px;left:0;right:0;text-align:center;font-size:11px;letter-spacing:.2em;color:var(--dim);text-transform:uppercase">${esc(info.mapName)} · ${esc(info.modeName)}</div>`;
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
  $('dTeam').innerHTML = `· <span class="c${ctx.team}">${TEAMS[ctx.team].name}</span>`;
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
    d.innerHTML = `<span class="ic">${c.icon}</span><div><div class="nm">${c.name}</div><div class="tm">${GADGETS[c.gadget].name}</div></div>`;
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
  $('dBando').textContent = `${TEAMS[deployCtx.team].name} · ${deployCtx.tickets.join(' / ')} tickets`;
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
  if (!$('dMapLegend').childElementCount) $('dMapLegend').innerHTML='<span><i style="background:#6db3ff"></i>Aliado</span><span><i style="background:#61edbc"></i>Escuadrón</span><span><i style="background:#ff6969"></i>Rival</span>';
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
  if(info.hasFlags) deployCtx.flagDefs.forEach((f,i)=>{const owner=deployCtx.flags[i]?.[0];badge(f.x,f.z,f.id,owner===deployCtx.team?'#6db3ff':owner>=0?'#ff6969':'#e6edf5',f.id);});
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
  $('reTitle').style.color = won ? 'var(--acc)' : 'var(--ru)';
  $('reTitle').style.textShadow = won ? '0 0 30px rgba(245,165,36,.5)' : '0 0 30px rgba(240,82,82,.45)';
  $('reSub').textContent = `${teamName} gana la ronda · MVP: ${mvp} · Nueva ronda en ${secs} s`;
  const nx = ensure('roundEnd', 'x-next', 'x-next', 'color:var(--acc);letter-spacing:.12em;font-size:14px;text-transform:uppercase');
  nx.textContent = next ? `Siguiente: ${next.map} · ${next.mode}` : '';
  const res = $('x-result'); if (res) res.remove();
  const top = [...roster.values()].sort((a, b) => b.score - a.score).slice(0, 5);
  $('reBoard').innerHTML = top.map((p, i) => `<div class="x-reRow${p.id === myId ? ' me' : ''}" style="display:flex;gap:12px;justify-content:space-between;min-width:260px;padding:2px 8px;${p.id === myId ? 'background:rgba(245,165,36,.15);border-radius:3px' : ''}"><span class="c${p.team}">${i + 1}. ${esc(p.name)}</span><span>${p.score} pts · ${p.kills}/${p.deaths}</span></div>`).join('');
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
