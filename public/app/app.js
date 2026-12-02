// EASY-SHOOTER · app (PWA) — arranque, router por hash, chrome de navegación y service worker
import { session, store, sstore, on, emit, avatar, esc, $, $$, toast, pwa, appSettings, sfx, stateBlock, retryBtn } from './lib.js';

const INTRO_KEY = 'es_app_intro';
const MODULES = {
  intro:    { file: './intro.js',    chrome: false, auth: false, title: 'EASY-SHOOTER' },
  login:    { file: './auth.js',     chrome: false, auth: false, title: 'Acceder' },
  home:     { file: './home.js',     chrome: true,  auth: true,  title: 'Inicio', nav: 'home' },
  servers:  { file: './servers.js',  chrome: true,  auth: true,  title: 'Servidores', nav: 'servers' },
  classes:  { file: './classes.js',  chrome: true,  auth: true,  title: 'Clases', nav: 'classes' },
  settings: { file: './settings.js', chrome: true,  auth: true,  title: 'Ajustes', nav: 'settings' },
  profile:  { file: './profile.js',  chrome: true,  auth: true,  title: 'Perfil', nav: 'profile' },
};
export const MODULE_FILES = Object.values(MODULES).map((m) => m.file);

const view = document.getElementById('view');
let navId = 0;
let cleanup = null;
let aborter = null;

appSettings.apply();
// Desbloqueo sin cancelar ni alterar el gesto de navegación o formulario.
for (const type of ['pointerdown', 'keydown']) {
  document.addEventListener(type, (event) => { if (event.isTrusted) sfx.unlock(); }, { passive: true });
}

export function navigate(route, { replace = false } = {}) {
  const h = `#/${route}`;
  if (replace) { history.replaceState(null, '', h); render(); }
  else if (location.hash === h) render();
  else location.hash = h;
}

function parseRoute() {
  const m = /^#\/?([a-z]*)/.exec(location.hash || '');
  return m && MODULES[m[1]] ? m[1] : '';
}

function introSeen() { return sstore.get(INTRO_KEY) === '1'; }

async function render() {
  const id = ++navId;
  let route = parseRoute();

  // Decisión de ruta según estado
  if (!introSeen() && route !== 'intro') { return navigate('intro', { replace: true }); }
  if (introSeen() && route === 'intro') route = '';
  if (!route) route = session.ready ? 'home' : 'login';
  if (session.token && !session.me && !session.meError && (route === 'login' || MODULES[route].auth)) {
    await session.refresh();        // valida el token (si da 401 se borra)
    if (id !== navId) return;
  }
  if (route === 'login' && session.token && session.me) route = 'home';
  if (MODULES[route].auth && !session.ready) route = 'login';

  const want = `#/${route}`;
  if (location.hash !== want) { history.replaceState(null, '', want); }

  const def = MODULES[route];
  // Limpia la vista anterior
  if (cleanup) { try { cleanup(); } catch { /* */ } cleanup = null; }
  if (aborter) aborter.abort();
  aborter = new AbortController();

  document.body.dataset.route = route;
  document.body.dataset.chrome = def.chrome ? 'on' : 'off';
  document.title = route === 'intro' ? 'EASY-SHOOTER' : `${def.title} · EASY-SHOOTER`;
  markNav(def.nav);
  view.innerHTML = stateBlock({ kind: 'loading', title: 'Cargando…' });

  let mod;
  try { mod = await import(def.file); }
  catch {
    if (id !== navId) return;
    view.innerHTML = stateBlock({ kind: 'offline', title: 'No se pudo cargar esta pantalla', text: 'Comprueba tu conexión e inténtalo de nuevo.', action: retryBtn() });
    $('[data-retry]', view)?.addEventListener('click', render);
    return;
  }
  if (id !== navId) return;
  view.innerHTML = '';
  view.classList.remove('view-in'); void view.offsetWidth; view.classList.add('view-in');
  window.scrollTo(0, 0);
  const ctx = { navigate, signal: aborter.signal, route };
  try { cleanup = (await mod.mount(view, ctx)) || null; }
  catch (e) {
    console.error(e);
    view.innerHTML = stateBlock({ kind: 'error', title: 'Algo salió mal', text: 'No se pudo mostrar esta pantalla.', action: retryBtn() });
    $('[data-retry]', view)?.addEventListener('click', render);
  }
  if (id !== navId) return;
  if (route !== 'intro') view.focus({ preventScroll: true });
}

function markNav(active) {
  for (const a of $$('[data-nav]')) {
    if (a.dataset.nav === active) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}

// ---------------------------------------------------------------- chips de usuario
function renderUserChips() {
  const name = session.name;
  const html = name
    ? `${avatar(name)}<span class="uc-t"><span class="uc-n">${esc(name)}</span><span class="uc-l">${session.me ? `Nivel ${session.me.level} · ${esc(session.me.rank)}` : session.guest ? 'Invitado' : ' '}</span></span>`
    : `<span class="uc-n">Acceder</span>`;
  for (const id of ['sideUser', 'topUser']) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.innerHTML = html;
    el.setAttribute('aria-label', name ? `Tu perfil: ${name}` : 'Acceder');
    el.setAttribute('href', name ? '#/profile' : '#/login');
  }
}
on('session', renderUserChips);
renderUserChips();

// ---------------------------------------------------------------- instalación (PWA)
function updateInstall() { for (const b of $$('[data-install]')) b.hidden = !pwa.canInstall; emit('pwa-ui'); }
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); pwa.deferred = e; emit('pwa'); updateInstall(); });
window.addEventListener('appinstalled', () => { pwa.deferred = null; toast('App instalada', 'ok'); emit('pwa'); updateInstall(); });
on('pwa', updateInstall);
document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-install]'); if (b) pwa.install(); });
updateInstall();

// ---------------------------------------------------------------- conexión
function updateOnline() { document.getElementById('offlineBanner').hidden = navigator.onLine; }
window.addEventListener('online', () => { updateOnline(); toast('Conexión recuperada', 'ok'); });
window.addEventListener('offline', updateOnline);
updateOnline();

// ---------------------------------------------------------------- service worker
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/app/sw.js', { scope: '/app/' }).catch((e) => console.warn('SW no registrado', e));
  });
}

// ---------------------------------------------------------------- arranque
window.addEventListener('hashchange', render);
// Si el token caduca durante el uso (cualquier API 401), vuelve al acceso
on('session', () => { if (!session.ready && parseRoute() !== 'login' && parseRoute() !== 'intro') navigate('login', { replace: true }); });
render();
