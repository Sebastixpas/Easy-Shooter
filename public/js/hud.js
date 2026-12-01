// Interfaz: HUD, minimapa, marcador, menú de despliegue
import { WEAPONS, CLASSES, SECONDARIES, SIGHTS, BARRELS, GRIPS, GADGETS, VEHICLES, weaponLabel } from '/shared/weapons.js';
import { TEAMS, TICKETS } from '/shared/constants.js';

const $ = (id) => document.getElementById(id);
export { $ };
let staticMap = null;

export function buildStaticMap(map) {
  const c = document.createElement('canvas');
  c.width = 400; c.height = 400;
  const g = c.getContext('2d');
  g.fillStyle = '#3e4d33'; g.fillRect(0, 0, 400, 400);
  // borde montañoso
  g.fillStyle = '#5a5448';
  g.fillRect(0, 0, 400, 28); g.fillRect(0, 372, 400, 28); g.fillRect(0, 0, 28, 400); g.fillRect(372, 0, 28, 400);
  for (const b of map.boxes) {
    if (b.k === 'tree') { g.fillStyle = '#2f4a2a'; g.beginPath(); g.arc(b.x0 + 200.3, b.z0 + 200.3, 2.2, 0, 6.3); g.fill(); continue; }
    g.fillStyle = b.k === 'rock' ? '#6b6a63' : b.k === 'sand' ? '#8f8160' : b.k === 'crate' ? '#7a6040' : b.k === 'wall' ? '#8d877c' : '#b5ad9e';
    g.fillRect(b.x0 + 200, b.z0 + 200, b.x1 - b.x0, b.z1 - b.z0);
  }
  for (const [i, b] of map.bases.entries()) {
    g.strokeStyle = i === 0 ? '#4f8ff7' : '#f05252'; g.lineWidth = 2;
    g.beginPath(); g.arc(b.x + 200, b.z + 200, 22, 0, 6.3); g.stroke();
  }
  staticMap = c;
  return c;
}

// ------------------------------------------------------------------ HUD básico
export function setTickets(tk, maxT = TICKETS) {
  $('tk0').textContent = tk[0]; $('tk1').textContent = tk[1];
  $('tkb0').style.width = (100 * tk[0] / maxT) + '%';
  $('tkb1').style.width = (100 * tk[1] / maxT) + '%';
}
let flagEls = null;
export function setFlagsHud(flags, myTeam) {
  const box = $('flagsHud');
  if (!flagEls) {
    flagEls = flags.map((_, i) => {
      const d = document.createElement('div'); d.className = 'fh';
      d.innerHTML = `<i></i><b>${'ABC'[i]}</b>`;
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
export function setHealth(hp) {
  $('hpNum').textContent = Math.max(0, Math.ceil(hp));
  const b = $('hpBar');
  b.style.width = Math.max(0, hp) + '%';
  b.style.background = hp > 60 ? '#e8ecef' : hp > 30 ? '#f5a524' : '#f05252';
}
export function setAmmo(name, mag, reserve, gren, gadgetText, lowAmmo) {
  $('wName').textContent = name;
  $('mag').textContent = mag;
  $('reserve').textContent = reserve === null ? '' : '/' + reserve;
  $('gren').textContent = '● ' + gren;
  $('gadgetInfo').textContent = gadgetText;
  $('reloadHint').classList.toggle('hidden', !lowAmmo);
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
export function hitmarker(kind) {
  const h = $('hitmarker');
  h.className = 'show' + (kind === 'kill' ? ' kill' : kind === 'head' ? ' head' : '');
  clearTimeout(hmTimer);
  hmTimer = setTimeout(() => { h.className = ''; }, kind === 'kill' ? 260 : 120);
}
export function damageDir(angle) {
  const d = document.createElement('div');
  d.className = 'dd';
  d.style.transform = `rotate(${angle}rad)`;
  $('dmgDirs').appendChild(d);
  requestAnimationFrame(() => { d.style.opacity = '0'; });
  setTimeout(() => d.remove(), 1300);
  const f = $('dmgFlash');
  f.style.transition = 'none'; f.style.boxShadow = 'inset 0 0 140px rgba(200,0,0,.55)';
  requestAnimationFrame(() => { f.style.transition = 'box-shadow .6s'; f.style.boxShadow = 'inset 0 0 140px rgba(200,0,0,0)'; });
}
export function lowHealthVignette(hp) {
  if (hp < 35) $('dmgFlash').style.boxShadow = `inset 0 0 160px rgba(160,0,0,${(35 - hp) / 60})`;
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
  d.className = 'kf' + (killer?.id === myId || victim?.id === myId ? ' me' : '');
  const k = killer && killer.id !== victim?.id ? `<span class="c${killer.team}">${esc(killer.name)}</span>` : '';
  d.innerHTML = `${k}<span class="w">[${esc(weaponLabel(wid))}${head ? ' ✦' : ''}]</span><span class="c${victim?.team ?? 0}">${esc(victim?.name || '?')}</span>`;
  box.appendChild(d);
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
  if (!flag) { box.classList.add('hidden'); return; }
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

// ------------------------------------------------------------------ minimapa
export function drawMinimap(me, yaw, flags, flagDefs, mates, enemies, vehicles, beacon) {
  const c = $('minimap');
  const g = c.getContext('2d');
  const W = c.width, R = W / 2;
  const s = R / 95; // px por metro
  g.clearRect(0, 0, W, W);
  g.save();
  g.beginPath(); g.arc(R, R, R, 0, 6.3); g.clip();
  g.fillStyle = '#20281c'; g.fillRect(0, 0, W, W);
  g.translate(R, R);
  g.rotate(yaw);
  if (staticMap) g.drawImage(staticMap, -(me.x + 200) * s, -(me.z + 200) * s, 400 * s, 400 * s);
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
  for (const m of mates) { g.fillStyle = '#4f8ff7'; dot(g, (m.x - me.x) * s, (m.z - me.z) * s, 3.2); }
  for (const e of enemies) { g.fillStyle = '#ff4040'; dot(g, (e.x - me.x) * s, (e.z - me.z) * s, 3.2); }
  if (beacon) { g.fillStyle = '#9ff'; dot(g, (beacon.x - me.x) * s, (beacon.z - me.z) * s, 3); }
  g.restore();
  // banderas (letras sin rotar)
  flagDefs.forEach((f, i) => {
    const dx = f.x - me.x, dz = f.z - me.z;
    let sx = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) * s, sy = (dx * Math.sin(yaw) + dz * Math.cos(yaw)) * s;
    const d = Math.hypot(sx, sy);
    if (d > R - 10) { sx *= (R - 10) / d; sy *= (R - 10) / d; }
    const owner = flags[i] ? flags[i][0] : -1;
    g.fillStyle = owner === 0 ? '#4f8ff7' : owner === 1 ? '#f05252' : '#ddd';
    g.beginPath(); g.arc(R + sx, R + sy, 8, 0, 6.3); g.fill();
    g.fillStyle = '#000'; g.font = 'bold 11px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(f.id, R + sx, R + sy + 1);
  });
  // yo
  g.fillStyle = '#f5a524';
  g.beginPath(); g.moveTo(R, R - 7); g.lineTo(R - 5, R + 5); g.lineTo(R + 5, R + 5); g.closePath(); g.fill();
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
  el.innerHTML = cols.join('');
}

// ------------------------------------------------------------------ menú de despliegue
const SAVE_KEY = 'ldf_loadout';
export const sel = { cls: 'assault', byClass: {}, sec: 'p9', sp: 'base' };
try { Object.assign(sel, JSON.parse(localStorage.getItem(SAVE_KEY) || '{}')); } catch {}
function save() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(sel)); } catch {} }

function classSel(cls) {
  if (!sel.byClass[cls]) {
    const pri = CLASSES[cls].primaries[0];
    sel.byClass[cls] = { pri, sight: WEAPONS[pri].sights[0], barrel: 'none', grip: 'none' };
  }
  return sel.byClass[cls];
}
export function currentLoadout() {
  const c = classSel(sel.cls);
  return { cls: sel.cls, pri: c.pri, sec: sel.sec, sight: c.sight, barrel: c.barrel, grip: c.grip, sp: sel.sp };
}

let deployCtx = null;
export function openDeploy(ctx) {
  deployCtx = ctx;
  $('deploy').classList.remove('hidden');
  $('dTeam').innerHTML = `· <span class="c${ctx.team}">${TEAMS[ctx.team].name}</span>`;
  renderDeploy();
}
export function closeDeploy() { $('deploy').classList.add('hidden'); deployCtx = null; }
export function deployOpen() { return !!deployCtx; }
export function refreshDeploy(ctx) { if (deployCtx) { deployCtx = { ...deployCtx, ...ctx }; renderSpawns(); renderDeployMap(); } }

function stat(label, v) { return `<span>${label}</span><div class="bar"><i style="width:${Math.max(4, Math.min(100, v * 100))}%"></i></div>`; }

function renderDeploy() {
  const cl = $('classList');
  cl.innerHTML = '';
  for (const [id, c] of Object.entries(CLASSES)) {
    const d = document.createElement('div');
    d.className = 'opt' + (sel.cls === id ? ' sel' : '');
    d.innerHTML = `<span class="ic">${c.icon}</span><div><div class="nm">${c.name}</div><div class="ty">${GADGETS[c.gadget].name}</div></div>`;
    d.onclick = () => { sel.cls = id; save(); renderDeploy(); };
    cl.appendChild(d);
  }
  $('classDesc').textContent = CLASSES[sel.cls].desc;
  const cs = classSel(sel.cls);
  const pl = $('priList'); pl.innerHTML = '';
  for (const wid of CLASSES[sel.cls].primaries) {
    const W = WEAPONS[wid];
    const d = document.createElement('div');
    d.className = 'opt' + (cs.pri === wid ? ' sel' : '');
    d.innerHTML = `<div><div class="nm">${W.name}</div><div class="ty">${W.type} · ${W.rpm} dpm · cargador ${W.mag}</div></div>`;
    d.onclick = () => { cs.pri = wid; if (!W.sights.includes(cs.sight)) cs.sight = W.sights[0]; save(); renderDeploy(); };
    pl.appendChild(d);
  }
  const W = WEAPONS[cs.pri];
  const dmg = (W.dmg * (W.pellets || 1)) / 100;
  $('statBox').innerHTML = stat('Daño', dmg) + stat('Cadencia', W.rpm / 900) + stat('Alcance', W.r1 / 220) + stat('Control', 1 - W.recoil / 4) + stat('Movilidad', (W.speed - 0.85) / 0.25);
  const ab = $('attachBox'); ab.innerHTML = '';
  const row = (label, opts, cur, cb) => {
    const r = document.createElement('div'); r.className = 'attRow';
    r.innerHTML = `<span class="al">${label}</span>`;
    for (const [k, name] of opts) {
      const c = document.createElement('span'); c.className = 'chip' + (cur === k ? ' sel' : ''); c.textContent = name;
      c.onclick = () => { cb(k); save(); renderDeploy(); };
      r.appendChild(c);
    }
    ab.appendChild(r);
  };
  row('Mira', W.sights.map((k) => [k, SIGHTS[k].name]), cs.sight, (k) => { cs.sight = k; });
  row('Cañón', Object.entries(BARRELS).map(([k, v]) => [k, v.name]), cs.barrel, (k) => { cs.barrel = k; });
  row('Empuñ.', Object.entries(GRIPS).map(([k, v]) => [k, v.name]), cs.grip, (k) => { cs.grip = k; });
  const sl = $('secList'); sl.innerHTML = '';
  const r = document.createElement('div'); r.className = 'attRow';
  for (const wid of SECONDARIES) {
    const c = document.createElement('span'); c.className = 'chip' + (sel.sec === wid ? ' sel' : ''); c.textContent = WEAPONS[wid].name;
    c.onclick = () => { sel.sec = wid; save(); renderDeploy(); };
    r.appendChild(c);
  }
  sl.appendChild(r);
  renderSpawns();
  renderDeployMap();
}

function spawnOptions() {
  const ctx = deployCtx;
  const opts = [{ id: 'base', name: 'Base principal', ok: true }];
  ctx.flagDefs.forEach((f, i) => {
    const owner = ctx.flags[i] ? ctx.flags[i][0] : -1;
    opts.push({ id: f.id, name: `Bandera ${f.id}`, ok: owner === ctx.team });
  });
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
  const box = $('spawnList'); box.innerHTML = '';
  for (const o of opts) {
    const d = document.createElement('div');
    d.className = 'opt' + (o.id === sel.sp ? ' sel' : '') + (o.ok ? '' : ' dis');
    d.innerHTML = `<div class="nm">${o.name}</div>`;
    d.onclick = () => { sel.sp = o.id; renderSpawns(); renderDeployMap(); };
    box.appendChild(d);
  }
}
function renderDeployMap() {
  if (!deployCtx || !staticMap) return;
  const c = $('deployMap'); const g = c.getContext('2d');
  const k = c.width / 400;
  g.drawImage(staticMap, 0, 0, c.width, c.height);
  const P = (x, z) => [(x + 200) * k, (z + 200) * k];
  deployCtx.flagDefs.forEach((f, i) => {
    const owner = deployCtx.flags[i] ? deployCtx.flags[i][0] : -1;
    const [x, y] = P(f.x, f.z);
    g.fillStyle = owner === 0 ? '#4f8ff7' : owner === 1 ? '#f05252' : '#ddd';
    g.beginPath(); g.arc(x, y, 11, 0, 6.3); g.fill();
    if (sel.sp === f.id) { g.strokeStyle = '#f5a524'; g.lineWidth = 3; g.stroke(); }
    g.fillStyle = '#000'; g.font = 'bold 13px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(f.id, x, y + 1);
  });
  deployCtx.bases.forEach((b, t) => {
    const [x, y] = P(b.x, b.z);
    g.fillStyle = t === 0 ? '#4f8ff7' : '#f05252';
    g.fillRect(x - 7, y - 7, 14, 14);
    if (sel.sp === 'base' && t === deployCtx.team) { g.strokeStyle = '#f5a524'; g.lineWidth = 3; g.strokeRect(x - 9, y - 9, 18, 18); }
  });
  if (deployCtx.beacon) { const [x, y] = P(deployCtx.beacon.x, deployCtx.beacon.z); g.fillStyle = '#9ff'; g.beginPath(); g.arc(x, y, 5, 0, 6.3); g.fill(); }
  for (const v of deployCtx.vehicles) {
    if (v.team !== deployCtx.team || v.destroyed) continue;
    const [x, y] = P(v.x, v.z);
    g.fillStyle = '#fff'; g.fillRect(x - 3, y - 3, 6, 6);
    if (sel.sp === 'v:' + v.id) { g.strokeStyle = '#f5a524'; g.lineWidth = 2; g.strokeRect(x - 6, y - 6, 12, 12); }
  }
}
export function setDeployButton(secondsLeft, roundOver) {
  const b = $('deployBtn');
  if (roundOver) { b.disabled = true; b.textContent = 'FIN DE RONDA'; return; }
  if (secondsLeft > 0) { b.disabled = true; b.textContent = `DESPLEGAR EN ${Math.ceil(secondsLeft)}`; }
  else { b.disabled = false; b.textContent = 'DESPLEGAR'; }
}
