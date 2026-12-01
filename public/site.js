// EASY-SHOOTER · portada: sesión, servidores, comunidad y modales (ES module, sin dependencias)
const $ = (id) => document.getElementById(id);
const TOKEN_KEY = 'es_token';
const NAME_KEY = 'es_name';
const nf = new Intl.NumberFormat('es', { useGrouping: 'always' });

const MAPS = { colinas: 'Colinas del Valle', dunas: 'Dunas de Sirocco', nieve: 'Paso Nevado', ciudad: 'Distrito Cero', puerto: 'Puerto Industrial' };
const MODES = { conquest_small: 'Conquista pequeña', conquest_large: 'Conquista grande', domination: 'Dominación', tdm: 'Combate por equipos' };

// ------------------------------------------------------------------ utilidades
const store = {
  get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* modo privado */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* */ } },
};
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n) => nf.format(Number(n) || 0);
const kdText = (n) => (Number(n) || 0).toFixed(2);
const initial = (name) => (String(name || '?').replace(/[^A-Za-z0-9]/g, '')[0] || '?').toUpperCase();
function hue(name) { let h = 0; for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
const avatar = (name, cls = '') => `<span class="avatar ${cls}" style="--h:${hue(name)}" aria-hidden="true">${esc(initial(name))}</span>`;
function duration(sec) {
  sec = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  if (h) return `${h} h ${m} min`;
  return m ? `${m} min` : `${sec} s`;
}
function dateText(ts) {
  ts = Number(ts);
  if (!ts) return '';
  if (ts < 1e11) ts *= 1000;
  return new Date(ts).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
}
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  $('toasts').append(el);
  setTimeout(() => el.remove(), 4200);
}

class ApiError extends Error {
  constructor(message, status, retryAfter) { super(message); this.status = status; this.retryAfter = retryAfter; }
}
async function api(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch {
    throw new ApiError('No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.', 0);
  }
  let data = null;
  try { data = await res.json(); } catch { /* sin cuerpo */ }
  if (!res.ok) {
    throw new ApiError((data && data.error) || `Error del servidor (${res.status}).`, res.status, Number(res.headers.get('Retry-After')) || 0);
  }
  return data;
}

// ------------------------------------------------------------------ modales accesibles
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const PAGE_PARTS = ['.skip', '.site-header', 'main', '.site-footer'];
let openModal = null;
let lastTrigger = null;

function setPageInert(on) {
  for (const sel of PAGE_PARTS) {
    const el = document.querySelector(sel);
    if (el) el.toggleAttribute('inert', on);
  }
  document.body.classList.toggle('modal-open', on);
}
function showModal(modal, trigger, focusEl) {
  if (openModal) closeModal(true);
  lastTrigger = trigger || document.activeElement;
  modal.hidden = false;
  setPageInert(true);
  openModal = modal;
  const dlg = modal.querySelector('.dialog');
  (focusEl || dlg).focus({ preventScroll: true });
}
function closeModal(silent) {
  if (!openModal) return;
  openModal.hidden = true;
  openModal = null;
  setPageInert(false);
  if (silent) return;
  let t = lastTrigger;
  if (!t || !t.isConnected) t = document.querySelector('#authArea button, #authArea a') || document.getElementById('contenido');
  t.focus?.({ preventScroll: true });
}
document.addEventListener('keydown', (e) => {
  if (!openModal) return;
  if (e.key === 'Escape') { e.preventDefault(); closeModal(); return; }
  if (e.key !== 'Tab') return;
  const dlg = openModal.querySelector('.dialog');
  const items = [...dlg.querySelectorAll(FOCUSABLE)].filter((el) => !el.closest('[hidden]') && el.getClientRects().length);
  if (!items.length) { e.preventDefault(); dlg.focus(); return; }
  const first = items[0], last = items[items.length - 1];
  if (e.shiftKey && (document.activeElement === first || document.activeElement === dlg)) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  else if (!dlg.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
});
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-close]') && openModal) closeModal();
});

// ------------------------------------------------------------------ sesión
const session = { token: store.get(TOKEN_KEY), account: null, loading: false };

function guestName() { return store.get(NAME_KEY); }

function renderSession() {
  const area = $('authArea');
  const logged = !!session.token;
  const name = session.account?.username || (logged ? store.get(NAME_KEY) : '');
  const lvl = session.account?.level;
  if (logged && name) {
    const sub = lvl ? `Nivel ${lvl}` : '';
    area.innerHTML = `<div class="user-chip">
      <button type="button" class="btn btn-ghost user-btn" id="meBtn" aria-label="Ver mi perfil, ${esc(name)}${sub ? ', ' + sub : ''}" style="padding:4px 8px;gap:10px">
        ${avatar(name)}
        <span class="who-name">${esc(name)}<span class="who-lvl">${esc(sub || '…')}</span></span>
      </button>
      <button type="button" class="btn btn-outline btn-sm" id="logoutBtn">Cerrar sesión</button></div>`;
    $('meBtn').style.display = 'inline-flex';
  } else {
    area.innerHTML = `<button type="button" class="btn btn-ghost" data-auth="login">Iniciar sesión</button>
      <button type="button" class="btn btn-primary btn-sm" data-auth="register">Crear cuenta</button>`;
  }
  // héroe / quickplay / CTA final / servidores
  const showUser = logged && !!name;
  $('heroAuth').hidden = showUser;
  $('ctaFinal').hidden = showUser;
  $('qpGuest').hidden = showUser;
  $('qpUser').hidden = !showUser;
  $('whoUser').hidden = !showUser;
  $('serverGuestName').hidden = showUser;
  document.querySelector('label[for="serverGuestName"]').hidden = showUser;
  if (showUser) {
    $('qpAvatar').textContent = initial(name);
    $('qpAvatar').style.setProperty('--h', hue(name));
    $('qpName').textContent = name;
    $('qpLevel').textContent = lvl ? `Nivel ${lvl}${session.account.rank ? ' · ' + session.account.rank : ''}` : 'Cargando perfil…';
    $('whoUser').innerHTML = `${avatar(name)}<span>${esc(name)}${lvl ? ` · Nivel ${lvl}` : ''}</span>`;
    $('playNow').setAttribute('href', '/play.html?autoplay=1');
  } else {
    $('playNow').setAttribute('href', '#jugar-ya');
  }
}

async function loadSession() {
  if (!session.token) { renderSession(); return; }
  renderSession();
  try {
    const me = await api('/api/me', { token: session.token });
    session.account = me;
    store.set(NAME_KEY, me.username);
  } catch (e) {
    if (e.status === 401) {
      store.del(TOKEN_KEY); store.del(NAME_KEY);
      session.token = ''; session.account = null;
      toast('Tu sesión caducó. Inicia sesión de nuevo.');
    }
    // sin conexión: se mantiene el estado optimista
  }
  renderSession();
}

function startSession({ token, account }) {
  session.token = token;
  session.account = account;
  store.set(TOKEN_KEY, token);
  store.set(NAME_KEY, account.username);
  renderSession();
  loadSession(); // completa rango/XP
  refreshServers();
}

async function logout() {
  const token = session.token;
  store.del(TOKEN_KEY); store.del(NAME_KEY);
  session.token = ''; session.account = null;
  renderSession();
  $('serverGuestName').value = $('guestName').value = '';
  toast('Sesión cerrada. ¡Hasta pronto, soldado!');
  $('authArea').querySelector('button')?.focus();
  try { await api('/api/logout', { method: 'POST', token }); } catch { /* ya está cerrada en el cliente */ }
  refreshServers();
}

document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-auth]');
  if (a) { e.preventDefault(); openAuth(a.dataset.auth, a); return; }
  if (e.target.closest('#logoutBtn')) logout();
  else if (e.target.closest('#meBtn') && session.account) openProfile(session.account.username, e.target.closest('#meBtn'));
});

// ------------------------------------------------------------------ formulario de acceso
const authModal = $('authModal');
const tabs = { login: $('tabLogin'), register: $('tabRegister') };
const panels = { login: $('panelLogin'), register: $('panelRegister') };
let authMode = 'login';

function setMode(mode, focus = true) {
  authMode = mode;
  for (const k of Object.keys(tabs)) {
    const on = k === mode;
    tabs[k].setAttribute('aria-selected', String(on));
    tabs[k].tabIndex = on ? 0 : -1;
    panels[k].hidden = !on;
  }
  $('authTitle').textContent = mode === 'login' ? 'Bienvenido de nuevo' : 'Crea tu cuenta';
  if (focus) (mode === 'login' ? $('liUser') : $('rgUser')).focus();
}
function openAuth(mode, trigger) {
  if (session.token) return;
  setMode(mode, false);
  showModal(authModal, trigger, mode === 'login' ? $('liUser') : $('rgUser'));
}
for (const [k, t] of Object.entries(tabs)) t.addEventListener('click', () => setMode(k));
authModal.querySelector('.tabs').addEventListener('keydown', (e) => {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
  e.preventDefault();
  const next = authMode === 'login' ? 'register' : 'login';
  setMode(next);
  tabs[next].focus();
});
authModal.addEventListener('click', (e) => {
  const s = e.target.closest('[data-switch]');
  if (s) setMode(s.dataset.switch);
});

// mostrar/ocultar contraseña
authModal.addEventListener('click', (e) => {
  const b = e.target.closest('.pw-toggle');
  if (!b) return;
  const show = b.getAttribute('aria-pressed') !== 'true';
  b.setAttribute('aria-pressed', String(show));
  const sr = b.querySelector('.sr');
  b.firstChild.textContent = show ? 'Ocultar' : 'Mostrar';
  for (const id of b.getAttribute('aria-controls').split(' ')) $(id).type = show ? 'text' : 'password';
  if (b.closest('#panelRegister')) { /* la confirmación sigue al botón */ }
  if (sr) sr.textContent = b.getAttribute('aria-controls').includes(' ') ? ' contraseñas' : ' contraseña';
});

// validación
const RULES = {
  username: (v) => (!v ? 'Escribe tu nombre de usuario.' : !/^[A-Za-z0-9_]{3,16}$/.test(v) ? 'Usa de 3 a 16 caracteres: letras, números o guion bajo (_), sin espacios.' : ''),
  email: (v) => (!v ? 'Escribe tu correo electrónico.' : !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) || v.length > 120 ? 'Ese correo no parece válido. Ejemplo: nombre@correo.com' : ''),
  password: (v) => (!v ? 'Escribe una contraseña.' : v.length < 6 ? 'La contraseña debe tener al menos 6 caracteres.' : v.length > 72 ? 'La contraseña no puede pasar de 72 caracteres.' : ''),
  confirm: (v, all) => (!v ? 'Repite la contraseña.' : v !== all.password ? 'Las contraseñas no coinciden.' : ''),
  loginUser: (v) => (!v ? 'Escribe tu usuario o correo electrónico.' : ''),
  loginPass: (v) => (!v ? 'Escribe tu contraseña.' : ''),
};
const FIELDS = {
  liUser: { rule: 'loginUser', err: 'liUserErr' },
  liPass: { rule: 'loginPass', err: 'liPassErr' },
  rgUser: { rule: 'username', err: 'rgUserErr' },
  rgEmail: { rule: 'email', err: 'rgEmailErr' },
  rgPass: { rule: 'password', err: 'rgPassErr' },
  rgPass2: { rule: 'confirm', err: 'rgPass2Err' },
};
function setFieldError(id, msg) {
  const input = $(id), box = $(FIELDS[id].err);
  box.textContent = msg || '';
  box.hidden = !msg;
  if (msg) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
}
function validateField(id) {
  const f = FIELDS[id];
  let v = $(id).value;
  if (f.rule === 'username' || f.rule === 'email' || f.rule === 'loginUser') v = v.trim();
  const msg = RULES[f.rule](v, { password: $('rgPass').value });
  setFieldError(id, msg);
  return !msg;
}
for (const id of Object.keys(FIELDS)) {
  $(id).addEventListener('blur', () => { if ($(id).value || $(id).hasAttribute('aria-invalid')) validateField(id); });
  $(id).addEventListener('input', () => {
    if ($(id).hasAttribute('aria-invalid')) validateField(id);
    if (id === 'rgPass') { meter(); if ($('rgPass2').value) validateField('rgPass2'); }
  });
}
function meter() {
  const v = $('rgPass').value, m = $('rgPassMeter'), txt = m.querySelector('.meter-txt');
  let s = 0;
  if (v.length >= 6) s++;
  if (v.length >= 10) s++;
  if (/[a-z]/.test(v) && /[A-Z]/.test(v)) s++;
  if (/\d/.test(v) && /[^A-Za-z0-9]/.test(v)) s++; else if (/\d/.test(v) && v.length >= 8) s += 0;
  if (v.length < 6) s = 0;
  if (v.length >= 6 && s === 0) s = 1;
  m.dataset.level = String(Math.min(4, s));
  txt.textContent = !v ? 'Mínimo 6 caracteres.' : v.length < 6 ? 'Muy corta: mínimo 6 caracteres.' : ['', 'Seguridad: débil', 'Seguridad: aceptable', 'Seguridad: buena', 'Seguridad: fuerte'][Math.min(4, s)] + (s < 3 ? ' · añade mayúsculas, números o símbolos' : '');
}

function setBusy(btn, busy, label) {
  btn.disabled = busy;
  btn.classList.toggle('is-loading', busy);
  btn.setAttribute('aria-busy', String(busy));
  btn.querySelector('.lbl').textContent = label;
}
function showFormError(id, msg) {
  const box = $(id);
  box.textContent = msg || '';
  box.hidden = !msg;
}

panels.login.addEventListener('submit', async (e) => {
  e.preventDefault();
  showFormError('loginError', '');
  const ok = ['liUser', 'liPass'].map(validateField).every(Boolean);
  if (!ok) { panels.login.querySelector('[aria-invalid="true"]').focus(); return; }
  const btn = $('loginSubmit');
  setBusy(btn, true, 'Entrando…');
  try {
    const r = await api('/api/login', { method: 'POST', body: { username: $('liUser').value.trim(), password: $('liPass').value } });
    panels.login.reset();
    closeModal(true); setPageInert(false); // el foco lo recoge la cabecera
    startSession(r);
    toast(`¡Bienvenido, ${r.account.username}!`);
    $('meBtn')?.focus();
  } catch (err) {
    let msg = err.message;
    if (err.status === 429 && err.retryAfter) msg += ` (espera ${err.retryAfter} s)`;
    showFormError('loginError', msg);
    $('liPass').select();
  } finally { setBusy(btn, false, 'Entrar'); }
});

panels.register.addEventListener('submit', async (e) => {
  e.preventDefault();
  showFormError('registerError', '');
  const ok = ['rgUser', 'rgEmail', 'rgPass', 'rgPass2'].map(validateField).every(Boolean);
  if (!ok) { panels.register.querySelector('[aria-invalid="true"]').focus(); return; }
  const btn = $('registerSubmit');
  setBusy(btn, true, 'Creando cuenta…');
  try {
    const r = await api('/api/register', { method: 'POST', body: { username: $('rgUser').value.trim(), email: $('rgEmail').value.trim(), password: $('rgPass').value } });
    panels.register.reset(); meter();
    closeModal(true); setPageInert(false);
    startSession(r);
    refreshPlayers(true); refreshStats();
    toast(`¡Cuenta creada! Bienvenido, ${r.account.username}.`);
    $('meBtn')?.focus();
  } catch (err) {
    let msg = err.message;
    if (err.status === 429 && err.retryAfter) msg += ` (espera ${err.retryAfter} s)`;
    if (err.status === 409 || err.status === 400) {
      const target = /correo|email/i.test(msg) ? 'rgEmail' : /usuario|nombre/i.test(msg) ? 'rgUser' : /contrase/i.test(msg) ? 'rgPass' : null;
      if (target) { setFieldError(target, msg); $(target).focus(); }
      else showFormError('registerError', msg);
    } else showFormError('registerError', msg);
  } finally { setBusy(btn, false, 'Crear cuenta'); }
});

// ------------------------------------------------------------------ invitado / nombre
function sanitizeName(v) { return String(v || '').replace(/\s+/g, ' ').trim().slice(0, 16); }
function randomName() { return 'Soldado' + Math.floor(Math.random() * 900 + 100); }
function syncNameInputs(from) {
  const v = from.value;
  for (const el of [$('guestName'), $('serverGuestName')]) if (el !== from) el.value = v;
  store.set(NAME_KEY, sanitizeName(v));
}
if (!session.token) $('guestName').value = $('serverGuestName').value = guestName();
for (const el of [$('guestName'), $('serverGuestName')]) el.addEventListener('input', () => { if (!session.token) syncNameInputs(el); });

$('guestForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const name = sanitizeName($('guestName').value) || randomName();
  store.set(NAME_KEY, name);
  location.href = '/play.html?autoplay=1';
});

$('playNow').addEventListener('click', (e) => {
  if (session.token) return; // enlace directo al juego
  e.preventDefault();
  const card = $('jugar-ya');
  card.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
  card.classList.remove('flash'); void card.offsetWidth; card.classList.add('flash');
  $('guestName').focus({ preventScroll: true });
});

// ------------------------------------------------------------------ servidores
const srvBox = $('serversBox');
let serverOk = false;
function skelServers() {
  srvBox.innerHTML = '<div class="servers" aria-hidden="true">' + '<div class="skel skel-card"></div>'.repeat(3) + '</div>';
}
function stateBox(kind, title, text, retryId) {
  const icon = kind === 'err'
    ? '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v6M12 16.5v.5"/></svg>'
    : '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>';
  return `<div class="state ${kind}">${icon}<h3>${esc(title)}</h3><p>${esc(text)}</p>${retryId ? `<button type="button" class="btn btn-outline" id="${retryId}">Reintentar</button>` : ''}</div>`;
}
function renderServers(list) {
  if (!list.length) { srvBox.innerHTML = stateBox('empty', 'No hay servidores disponibles', 'Vuelve a intentarlo en unos segundos.', 'srvRetry'); return; }
  srvBox.innerHTML = '<ul class="servers">' + list.map((s) => {
    const full = s.humans >= s.maxHumans;
    const pct = s.maxHumans ? Math.min(100, Math.round((s.humans / s.maxHumans) * 100)) : 0;
    const tk = Array.isArray(s.tickets) ? s.tickets : [];
    const nextTxt = s.next ? `${s.next.map || ''}${s.next.mode ? ' · ' + s.next.mode : ''}` : '';
    const label = `Unirse a ${s.name}`;
    return `<li class="card server">
      <div><h3>${esc(s.name)}</h3>
        <div class="tags"><span class="tag tag-acc">${esc(s.mode?.name || '')}</span><span class="tag">${esc(s.map?.name || '')}</span>${s.roundOver ? '<span class="tag tag-warn">Fin de ronda</span>' : ''}</div></div>
      <div class="srv-meta">
        <div><div class="srv-row"><span>Jugadores</span><b>${num(s.humans)} / ${num(s.maxHumans)}</b></div>
          <div class="fill ${full ? 'full' : ''}" role="img" aria-label="${num(s.humans)} de ${num(s.maxHumans)} jugadores"><i style="width:${pct}%"></i></div></div>
        <div class="srv-row"><span>Bots</span><b>${num(s.bots)}</b></div>
        ${tk.length === 2 ? `<div class="srv-row"><span>Tickets</span><b><span style="color:var(--us)">${num(tk[0])}</span> · <span style="color:var(--ru)">${num(tk[1])}</span></b></div>` : ''}
        ${nextTxt ? `<div class="srv-row"><span>Siguiente</span><span>${esc(nextTxt)}</span></div>` : ''}
      </div>
      ${full ? `<button type="button" class="btn btn-block" disabled>Servidor lleno</button>`
        : `<a class="btn btn-primary btn-block" data-join="${esc(s.id)}" href="/play.html?room=${encodeURIComponent(s.id)}&autoplay=1" aria-label="${esc(label)}">Unirse</a>`}
    </li>`;
  }).join('') + '</ul>';
}
async function refreshServers(initial) {
  if (initial) { skelServers(); srvBox.setAttribute('aria-busy', 'true'); }
  try {
    const list = await api('/api/servers');
    serverOk = true;
    renderServers(list);
    $('statOnline').textContent = num(list.reduce((n, s) => n + (s.humans || 0), 0));
    $('statServers').textContent = num(list.length);
  } catch (e) {
    if (!serverOk) {
      srvBox.innerHTML = stateBox('err', 'No pudimos cargar los servidores', e.message, 'srvRetry');
      $('statOnline').textContent = $('statServers').textContent = '–';
    }
  }
  srvBox.setAttribute('aria-busy', 'false');
}
srvBox.addEventListener('click', (e) => {
  if (e.target.closest('#srvRetry')) { refreshServers(true); return; }
  if (e.target.closest('[data-join]')) {
    if (!session.token) store.set(NAME_KEY, sanitizeName($('serverGuestName').value) || store.get(NAME_KEY) || randomName());
  }
});

// ------------------------------------------------------------------ comunidad
const PAGE = 20;
const P = { q: '', by: 'xp', offset: 0, total: 0, shown: 0, seq: 0, loading: false };
const pBox = $('playersBox');
function skelPlayers() {
  pBox.innerHTML = '<div aria-hidden="true" style="display:grid;gap:8px">' + '<div class="skel skel-row"></div>'.repeat(6) + '</div>';
}
function playerRow(p) {
  const lbl = `${p.username}, puesto ${p.position}, nivel ${p.level}, ${p.rank}, ${num(p.xp)} de XP, K/D ${kdText(p.kd)}, ${num(p.wins)} victorias. Ver perfil`;
  const top = p.position <= 3 && !P.q ? ` top${p.position}` : '';
  return `<li><button type="button" class="prow${top}" data-user="${esc(p.username)}" aria-label="${esc(lbl)}">
    <span class="pos">${p.position}</span>${avatar(p.username)}<span class="nm">${esc(p.username)}</span>
    <span class="lvl">Nv. ${p.level}</span>
    <span class="c rank">${esc(p.rank)}</span><span class="c">${num(p.xp)}</span><span class="c">${kdText(p.kd)}</span><span class="c">${num(p.kills)}</span><span class="c">${num(p.wins)}</span>
    <span class="meta"><span>${esc(p.rank)}</span><span><b>${num(p.xp)}</b> XP</span><span>K/D <b>${kdText(p.kd)}</b></span><span><b>${num(p.wins)}</b> victorias</span></span>
  </button></li>`;
}
function renderPlayers(players, append) {
  let ul = pBox.querySelector('ul.plist');
  if (!append || !ul) {
    pBox.innerHTML = `<div class="phead" aria-hidden="true"><span>#</span><span></span><span>Jugador</span><span>Nivel</span><span>Rango</span><span>XP</span><span>K/D</span><span>Bajas</span><span>Victorias</span></div><ul class="plist"></ul>`;
    ul = pBox.querySelector('ul.plist');
  }
  ul.insertAdjacentHTML('beforeend', players.map(playerRow).join(''));
}
async function loadPlayers(reset) {
  if (reset) { P.offset = 0; P.shown = 0; }
  const seq = ++P.seq;
  P.loading = true;
  const more = $('moreBtn');
  if (reset) { skelPlayers(); pBox.setAttribute('aria-busy', 'true'); more.hidden = true; $('playersCount').textContent = ''; }
  else { more.disabled = true; more.textContent = 'Cargando…'; }
  try {
    const qs = new URLSearchParams({ by: P.by, limit: String(PAGE), offset: String(P.offset) });
    if (P.q) qs.set('q', P.q);
    const r = await api('/api/players?' + qs);
    if (seq !== P.seq) return;
    P.total = r.total;
    if (!r.players.length && reset) {
      pBox.innerHTML = P.q
        ? stateBox('empty', `Sin resultados para «${P.q}»`, 'Revisa el nombre o prueba con menos letras.')
        : stateBox('empty', 'Aún no hay jugadores registrados', 'Sé el primero: crea tu cuenta y aparece en la clasificación.');
      $('playersCount').textContent = '';
    } else {
      renderPlayers(r.players, !reset);
      P.shown += r.players.length;
      P.offset += r.players.length;
      $('playersCount').textContent = `Mostrando ${num(P.shown)} de ${num(P.total)} ${P.total === 1 ? 'jugador' : 'jugadores'}${P.q ? ` para «${P.q}»` : ''} · orden: ${$('playerSort').selectedOptions[0].textContent.toLowerCase()}`;
    }
    more.hidden = P.shown >= P.total;
    if (reset && !P.q) $('statAccounts').textContent = num(P.total);
  } catch (e) {
    if (seq !== P.seq) return;
    if (reset || !pBox.querySelector('.plist')) { pBox.innerHTML = stateBox('err', 'No pudimos cargar a los jugadores', e.message, 'plRetry'); more.hidden = true; }
    else toast(e.message);
  } finally {
    if (seq === P.seq) { P.loading = false; pBox.setAttribute('aria-busy', 'false'); more.disabled = false; more.textContent = 'Ver más jugadores'; }
  }
}
const refreshPlayers = (reset = true) => loadPlayers(reset);
const searchDebounced = debounce(() => { P.q = $('playerSearch').value.trim(); loadPlayers(true); }, 300);
$('playerSearch').addEventListener('input', searchDebounced);
$('playersTools').addEventListener('submit', (e) => { e.preventDefault(); P.q = $('playerSearch').value.trim(); loadPlayers(true); });
$('playerSort').addEventListener('change', () => { P.by = $('playerSort').value; loadPlayers(true); });
$('moreBtn').addEventListener('click', () => loadPlayers(false));
pBox.addEventListener('click', (e) => {
  if (e.target.closest('#plRetry')) { loadPlayers(true); return; }
  const b = e.target.closest('[data-user]');
  if (b) openProfile(b.dataset.user, b);
});
async function refreshStats() {
  try { const r = await api('/api/players?limit=1'); $('statAccounts').textContent = num(r.total); } catch { $('statAccounts').textContent = '–'; }
}

// ------------------------------------------------------------------ perfil público
const profModal = $('profileModal');
const pBody = $('profileBody');
let profSeq = 0;
function profileHTML(p) {
  const floor = p.xp_level_floor ?? 0;
  const max = p.level >= (p.max_level || 100);
  const pctRaw = max ? 100 : p.xp_into_level + p.xp_to_next > 0 ? (p.xp_into_level / (p.xp_into_level + p.xp_to_next)) * 100 : 0;
  const pct = Math.max(0, Math.min(100, Math.round(pctRaw)));
  const stats = [
    ['Puesto', '#' + num(p.position)], ['Bajas', num(p.kills)], ['Muertes', num(p.deaths)], ['K/D', kdText(p.kd)],
    ['Disparos a la cabeza', num(p.headshots)], ['Victorias', num(p.wins)], ['Partidas', num(p.matches)], ['Puntuación', num(p.score)],
  ];
  const weapons = (p.weapons || []).filter((w) => w.kills > 0 || w.shots > 0).slice(0, 5);
  const classes = (p.classes || []).slice(0, 4);
  const matches = (p.recent_matches || []).slice(0, 6);
  const none = '<p class="prof-empty">Todavía sin datos.</p>';
  return `
    <div class="prof-head">
      ${avatar(p.username, 'avatar-xl')}
      <div><h3 id="profName">${esc(p.username)}</h3>
        <div class="prof-sub">${esc(p.rank)} · Nivel ${p.level}<small> · en juego ${esc(duration(p.play_seconds))}${p.created_at ? ' · desde ' + esc(dateText(p.created_at)) : ''}</small></div></div>
    </div>
    <div class="xp">
      <div class="xp-top"><span>Nivel <b>${p.level}</b></span><span>${max ? 'Nivel máximo' : `<b>${num(p.xp_into_level)}</b> / ${num(p.xp_into_level + p.xp_to_next)} XP para el nivel ${p.level + 1}`}</span></div>
      <div class="fill" role="progressbar" aria-label="Progreso al siguiente nivel" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="width:${pct}%"></i></div>
      <p class="muted small" style="margin-top:6px">XP total: ${num(p.xp)}${floor ? '' : ''}</p>
    </div>
    <div class="stats">${stats.map(([k, v]) => `<div class="stat"><b>${esc(v)}</b><span>${esc(k)}</span></div>`).join('')}</div>
    <div class="prof-cols">
      <section><h4>Armas más usadas</h4>${weapons.length ? `<ul class="mini">${weapons.map((w) => `<li><span>${esc(w.name)}<br><span class="sub">${w.shots ? 'Precisión ' + Math.round(w.accuracy * 100) + '%' : ''}${w.headshots ? ' · ' + num(w.headshots) + ' cabezas' : ''}</span></span><b>${num(w.kills)} bajas</b></li>`).join('')}</ul>` : none}</section>
      <section><h4>Clases</h4>${classes.length ? `<ul class="mini">${classes.map((c) => `<li><span>${esc(c.name)}<br><span class="sub">${esc(duration(c.seconds))} de juego</span></span><b>${num(c.kills)} bajas</b></li>`).join('')}</ul>` : none}</section>
      <section class="matches"><h4>Últimas partidas</h4>${matches.length ? `<ul class="mini">${matches.map((m) => `<li><span>${esc(MAPS[m.map_id] || m.map_id)} · ${esc(MODES[m.mode_id] || m.mode_id)}<br><span class="sub">${esc(dateText(m.ended_at))} · ${num(m.kills)} bajas / ${num(m.deaths)} muertes · +${num(m.xp_gained)} XP</span></span><span class="m-res ${m.win ? 'm-win' : 'm-loss'}">${m.win ? 'VICTORIA' : 'DERROTA'}</span></li>`).join('')}</ul>` : '<p class="prof-empty">Aún no ha jugado ninguna partida.</p>'}</section>
    </div>`;
}
async function openProfile(username, trigger) {
  const seq = ++profSeq;
  pBody.innerHTML = '<div aria-busy="true"><div class="skel" style="height:84px"></div><div class="skel" style="height:56px;margin-top:16px"></div><div class="skel" style="height:140px;margin-top:16px"></div></div>';
  showModal(profModal, trigger);
  try {
    const p = await api('/api/players/' + encodeURIComponent(username));
    if (seq !== profSeq) return;
    pBody.innerHTML = profileHTML(p);
    $('profTitle').textContent = `Perfil de ${p.username}`;
  } catch (e) {
    if (seq !== profSeq) return;
    pBody.innerHTML = stateBox('err', e.status === 404 ? 'Jugador no encontrado' : 'No pudimos cargar el perfil', e.message, 'profRetry');
    $('profRetry')?.addEventListener('click', () => openProfile(username, lastTrigger));
  }
}

// ------------------------------------------------------------------ arranque
async function boot() {
  renderSession();
  loadSession();
  refreshServers(true);
  loadPlayers(true);
  const qp = new URLSearchParams(location.search).get('auth') || location.hash.replace('#', '');
  if ((qp === 'login' || qp === 'register') && !session.token) setTimeout(() => openAuth(qp), 0);
  setInterval(() => { if (!document.hidden) refreshServers(); }, 10000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshServers(); });
}
boot();
