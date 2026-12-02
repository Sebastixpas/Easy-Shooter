// EASY-SHOOTER · app — utilidades compartidas (almacenamiento, API, sesión, UI)
export const TOKEN_KEY = 'es_token';
export const NAME_KEY = 'es_name';
export const GUEST_KEY = 'es_app_guest';       // '1' = modo invitado en la app
export const APP_SETTINGS_KEY = 'es_app_settings';
export const GITHUB_URL = 'https://github.com/Sebastixpas/Easy-Shooter';

// ------------------------------------------------------------ almacenamiento
export const store = {
  get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch { /* modo privado */ } },
  json(k, fb) { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v && typeof v === 'object' ? v : fb; } catch { return fb; } },
};
export const sstore = {
  get(k) { try { return sessionStorage.getItem(k) || ''; } catch { return ''; } },
  set(k, v) { try { sessionStorage.setItem(k, v); } catch { /* */ } },
};

// ------------------------------------------------------------ formato
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = new Intl.NumberFormat('es', { useGrouping: 'always' });
export const num = (n) => nf.format(Math.round(Number(n) || 0));
export const dec = (n, d = 2) => (Number(n) || 0).toFixed(d);
export const pct = (n) => `${Math.round((Number(n) || 0) * 100)} %`;
export const initial = (name) => (String(name || '?').replace(/[^A-Za-z0-9]/g, '')[0] || '?').toUpperCase();
export function hue(name) { let h = 0; for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
export const avatar = (name, cls = '') => `<span class="avatar ${cls}" style="--h:${hue(name)}" aria-hidden="true">${esc(initial(name))}</span>`;
export const icon = (id, cls = '') => `<svg class="ico ${cls}" aria-hidden="true"><use href="#i-${id}"/></svg>`;
export function duration(sec) {
  sec = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  if (h) return `${h} h ${m} min`;
  return m ? `${m} min` : `${sec} s`;
}
export function dateText(ts) {
  ts = Number(ts);
  if (!ts) return '';
  if (ts < 1e11) ts *= 1000;
  return new Date(ts).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' });
}
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export const debounce = (fn, ms) => { let t; const f = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; f.cancel = () => clearTimeout(t); return f; };
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ------------------------------------------------------------ API
export class ApiError extends Error {
  constructor(status, message, extra = {}) { super(message); this.status = status; Object.assign(this, extra); }
}
export async function api(path, { method = 'GET', body, auth = true, signal } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = store.get(TOKEN_KEY);
  if (auth && token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal, cache: 'no-store' });
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    throw new ApiError(0, 'No se pudo conectar con el servidor. Comprueba tu conexión.');
  }
  let data = null;
  try { data = await res.json(); } catch { /* sin cuerpo */ }
  if (!res.ok) {
    const retry = Number(res.headers.get('Retry-After')) || 0;
    const msg = data?.error || (res.status === 429 ? 'Demasiados intentos. Espera un momento.' : `Error ${res.status}`);
    throw new ApiError(res.status, msg, { retryAfter: retry, data });
  }
  return data;
}

// ------------------------------------------------------------ sesión
// session.me = perfil de /api/me; session.guest = modo invitado
export const session = {
  me: null,
  meError: null,
  get token() { return store.get(TOKEN_KEY); },
  get guest() { return !this.token && store.get(GUEST_KEY) === '1'; },
  get name() { return this.me?.username || store.get(NAME_KEY) || ''; },
  get level() { return this.me ? this.me.level : 1; },
  get ready() { return !!this.token || this.guest; },
  setAccount({ token, account }) {
    store.set(TOKEN_KEY, token); store.set(NAME_KEY, account.username); store.del(GUEST_KEY);
    this.me = null; this.meError = null;
    emit('session');
  },
  setGuest(name) {
    store.del(TOKEN_KEY); store.set(NAME_KEY, name); store.set(GUEST_KEY, '1');
    this.me = null; this.meError = null;
    emit('session');
  },
  clear() {
    store.del(TOKEN_KEY); store.del(NAME_KEY); store.del(GUEST_KEY);
    this.me = null; this.meError = null;
    emit('session');
  },
  // Carga /api/me. 401 -> borra el token. Otros errores -> meError (se conserva el token).
  async refresh(force = false) {
    if (!this.token) { this.me = null; return null; }
    if (this.me && !force) return this.me;
    try {
      this.me = await api('/api/me');
      this.meError = null;
      if (this.me.username) store.set(NAME_KEY, this.me.username);
    } catch (e) {
      if (e.status === 401) { this.clear(); }
      else { this.me = null; this.meError = e; }
    }
    emit('session');
    return this.me;
  },
};

// ------------------------------------------------------------ eventos mínimos
const bus = new EventTarget();
export const on = (name, fn) => { const h = (e) => fn(e.detail); bus.addEventListener(name, h); return () => bus.removeEventListener(name, h); };
export const emit = (name, detail) => bus.dispatchEvent(new CustomEvent(name, { detail }));

// ------------------------------------------------------------ toasts
export function toast(msg, kind = 'info') {
  const zone = document.getElementById('toasts');
  if (!zone) return;
  const el = document.createElement('div');
  el.className = `toast toast-${kind}`;
  el.innerHTML = `${icon(kind === 'error' ? 'alert' : kind === 'ok' ? 'check' : 'bolt')}<span>${esc(msg)}</span>`;
  zone.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 250); }, 3800);
  while (zone.children.length > 3) zone.firstElementChild.remove();
}

// ------------------------------------------------------------ bloques de estado (carga / vacío / error)
export function stateBlock({ kind = 'empty', title = '', text = '', action = '' } = {}) {
  const ic = kind === 'error' ? 'alert' : kind === 'offline' ? 'wifi-off' : kind === 'loading' ? 'refresh' : 'users';
  return `<div class="state ${kind === 'error' || kind === 'offline' ? 'err' : ''}" ${kind === 'error' ? 'role="alert"' : ''}>
    ${icon(ic, kind === 'loading' ? 'spin-ico' : '')}<h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}${action}</div>`;
}
export const retryBtn = (label = 'Reintentar') => `<button type="button" class="btn btn-outline" data-retry>${icon('refresh')}${esc(label)}</button>`;

// ------------------------------------------------------------ accesibilidad: tablist con flechas
export function tablistKeys(list) {
  list.addEventListener('keydown', (e) => {
    const tabs = [...list.querySelectorAll('[role="tab"]')];
    const i = tabs.indexOf(document.activeElement);
    if (i < 0) return;
    let n = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = (i + 1) % tabs.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = tabs.length - 1;
    if (n < 0) return;
    e.preventDefault();
    tabs[n].focus(); tabs[n].click();
  });
}

// ------------------------------------------------------------ unirse a un servidor
export async function joinServer(roomId) {
  if (session.token) {
    try {
      const { settings } = await api('/api/settings', { signal: AbortSignal.timeout(4000) });
      if (settings) store.set('ldf_settings', JSON.stringify(settings));
    } catch { /* Keep local settings if sync is temporarily unavailable. */ }
  }
  const name = session.name || store.get(NAME_KEY) || '';
  if (name) store.set(NAME_KEY, name);
  const qs = new URLSearchParams({ room: roomId, autoplay: '1' });
  location.href = `/play.html?${qs}`;
}

// ------------------------------------------------------------ ajustes de la app
export const appSettings = {
  defaults() { return { appVol: 0.5, reduceMotion: matchMedia('(prefers-reduced-motion: reduce)').matches }; },
  get() { return { ...this.defaults(), ...store.json(APP_SETTINGS_KEY, {}) }; },
  set(patch) { const v = { ...this.get(), ...patch }; store.set(APP_SETTINGS_KEY, JSON.stringify(v)); this.apply(); return v; },
  apply() { document.documentElement.dataset.motion = this.get().reduceMotion ? 'reduced' : 'full'; },
};

// ------------------------------------------------------------ sonido de interfaz (muy suave)
let actx = null;
export const sfx = {
  // Solo se crea o reanuda dentro de un gesto real del usuario.
  unlock() {
    if (!Number(appSettings.get().appVol) || appSettings.get().reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      actx = actx || new Audio();
      if (actx.state === 'suspended') actx.resume().catch(() => {});
    } catch { /* audio no disponible */ }
  },
  play(kind = 'tick') {
    const settings = appSettings.get();
    const vol = clamp(Number(settings.appVol) || 0, 0, 1);
    if (!vol || settings.reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches || !actx || actx.state !== 'running') return;
    try {
      const t = actx.currentTime;
      const o = actx.createOscillator(); const g = actx.createGain();
      const f = kind === 'ok' ? [660, 990] : kind === 'err' ? [220, 160] : [520, 640];
      o.type = kind === 'err' ? 'square' : 'sine';
      o.frequency.setValueAtTime(f[0], t); o.frequency.linearRampToValueAtTime(f[1], t + 0.08);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12 * vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + 0.14);
    } catch { /* sin audio */ }
  },
};

// ------------------------------------------------------------ servidores
export const isFull = (s) => (Number(s.humans) || 0) >= (Number(s.maxHumans) || 0);
// Mejor servidor: el de más jugadores que no esté lleno (prefiere los que no están en fin de ronda)
export function bestServer(list) {
  const open = (Array.isArray(list) ? list : []).filter((s) => !isFull(s));
  open.sort((a, b) => (a.roundOver - b.roundOver) || (b.humans - a.humans) || String(a.id).localeCompare(String(b.id)));
  return open[0] || null;
}

// ------------------------------------------------------------ PWA: instalación
export const pwa = {
  deferred: null,
  get standalone() { return matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; },
  get ios() { return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); },
  get canInstall() { return !this.standalone && (!!this.deferred || this.ios); },
  async install() {
    if (this.deferred) {
      const ev = this.deferred;
      this.deferred = null; emit('pwa');
      try { await ev.prompt(); await ev.userChoice; } catch { /* cancelado */ }
      return;
    }
    if (this.ios) showDialog('Instalar en iPhone / iPad', '<ol><li>Pulsa el botón <b>Compartir</b> de Safari.</li><li>Elige <b>Añadir a pantalla de inicio</b>.</li><li>Confirma con <b>Añadir</b>.</li></ol>');
  },
};
export function showDialog(title, html) {
  const d = document.getElementById('dlg');
  if (!d || !d.showModal) { alert(title); return; }
  document.getElementById('dlgTitle').textContent = title;
  document.getElementById('dlgBody').innerHTML = html;
  d.showModal();
}
