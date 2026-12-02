// Ajustes: los mismos que el juego (ldf_settings), ajustes de la app y cuenta.
import { api, session, store, esc, icon, toast, pwa, appSettings, GITHUB_URL, sfx, $, $$, clamp } from './lib.js';

const KEY = 'ldf_settings';
const isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 1 || matchMedia('(pointer: coarse)').matches;
const DEFAULTS = { sens: 1, fov: 78, vol: 0.7, quality: isTouch ? 'low' : 'med', invert: false, adsToggle: false };
const RANGES = { sens: [0.2, 3, 0.05], fov: [60, 100, 1], vol: [0, 1, 0.05] };

function load() {
  const s = { ...DEFAULTS, ...store.json(KEY, {}) };
  s.sens = clamp(Number(s.sens) || DEFAULTS.sens, 0.2, 3);
  s.fov = clamp(Math.round(Number(s.fov)) || DEFAULTS.fov, 60, 100);
  s.vol = clamp(Number.isFinite(Number(s.vol)) ? Number(s.vol) : DEFAULTS.vol, 0, 1);
  if (!['low', 'med', 'high'].includes(s.quality)) s.quality = DEFAULTS.quality;
  s.invert = !!s.invert; s.adsToggle = !!s.adsToggle;
  return s;
}

export async function mount(root, { navigate, signal }) {
  const g = load();                       // ajustes del juego
  const a = appSettings.get();            // ajustes de la app
  const me = session.me;
  const fmt = { sens: (v) => Number(v).toFixed(2), fov: (v) => `${v}°`, vol: (v) => `${Math.round(v * 100)} %`, appVol: (v) => `${Math.round(v * 100)} %` };

  const slider = (id, label, desc, v, [min, max, step], f) => `
    <div class="set-row"><div class="set-top"><label for="${id}">${label}</label><output class="set-val" id="${id}-o" for="${id}">${f(v)}</output></div>
      <input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${v}" aria-describedby="${id}-d"><p class="set-desc" id="${id}-d">${desc}</p></div>`;
  const toggle = (id, label, desc, on) => `
    <div class="set-row"><label class="switch"><span class="sw-t"><b>${label}</b><span class="set-desc">${desc}</span></span><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span class="knob" aria-hidden="true"></span></label></div>`;

  root.innerHTML = `
  <header class="ph"><div><span class="eyebrow">Configuración</span><h1>Ajustes</h1><p class="lead">Los cambios se guardan al instante y se aplican la próxima vez que entres en una partida.</p></div>
    <div class="ph-actions"><span class="live-note" id="saved" role="status" aria-live="polite"><i></i><span>Guardado automáticamente</span></span></div></header>
  <div class="set-grid">
    <section class="card" aria-labelledby="gH"><h2 class="card-t" id="gH" style="margin-bottom:6px">${icon('crosshair')}Juego</h2>
      ${slider('sens', 'Sensibilidad', 'Velocidad de giro de la cámara.', g.sens, RANGES.sens, fmt.sens)}
      ${slider('fov', 'Campo de visión', 'Más grande = ves más, pero más lejos parece todo.', g.fov, RANGES.fov, fmt.fov)}
      ${slider('vol', 'Volumen del juego', 'Efectos y disparos dentro de la partida.', g.vol, RANGES.vol, fmt.vol)}
      <div class="set-row"><div class="field"><label for="quality">Calidad gráfica</label>
        <select class="input" id="quality" aria-describedby="quality-d"><option value="low">Baja (móvil)</option><option value="med">Media</option><option value="high">Alta</option></select>
        <p class="set-desc" id="quality-d">Si el juego va a tirones, baja la calidad.</p></div></div>
      ${toggle('invert', 'Invertir eje vertical', 'Arriba/abajo al revés al apuntar.', g.invert)}
      ${toggle('adsToggle', 'Mirilla en modo alternar (PC)', 'Pulsa una vez para apuntar y otra para dejar de hacerlo.', g.adsToggle)}
      <div class="set-actions"><button type="button" class="btn btn-outline" id="resetGame">Restablecer ajustes del juego</button></div>
    </section>
    <div class="grid">
      <section class="card" aria-labelledby="aH"><h2 class="card-t" id="aH" style="margin-bottom:6px">${icon('sound')}Aplicación</h2>
        ${slider('appVol', 'Volumen de la app', 'Sonidos sintetizados de la interfaz (0 = silencio). Se silencian al reducir animaciones.', a.appVol, [0, 1, 0.05], fmt.appVol)}
        ${toggle('reduceMotion', 'Reducir animaciones', 'Quita transiciones y movimiento. Se activa solo si tu sistema lo pide.', a.reduceMotion)}
        <div class="set-actions" id="installRow" hidden><button type="button" class="btn btn-primary" data-install>${icon('download')}Instalar app</button></div>
        <p class="set-desc" id="installNote" hidden></p>
      </section>
      <section class="card" aria-labelledby="cH"><h2 class="card-t" id="cH" style="margin-bottom:6px">${icon('profile')}Cuenta</h2>
        ${me ? `<div class="acc-line"><span class="muted">Usuario</span><b>${esc(me.username)}</b></div>
          <div class="acc-line"><span class="muted">Correo</span><b>${esc(me.email || 'Sin correo')}</b></div>
          <div class="acc-line"><span class="muted">Nivel</span><b>${me.level} · ${esc(me.rank)}</b></div>`
          : session.guest ? `<div class="acc-line"><span class="muted">Jugando como</span><b>${esc(session.name)} (invitado)</b></div><p class="set-desc">Crea una cuenta para guardar tu progreso.</p>`
          : `<p class="set-desc">${session.meError ? 'No se pudo cargar tu cuenta: ' + esc(session.meError.message) : 'Sin sesión.'}</p>`}
        <div class="link-list"><a class="btn btn-outline" href="/">${icon('external')}Portada de EASY-SHOOTER</a>
          <a class="btn btn-outline" href="${GITHUB_URL}" target="_blank" rel="noopener noreferrer">${icon('external')}GitHub<span class="sr"> (se abre en otra pestaña)</span></a></div>
        <div class="set-actions"><button type="button" class="btn btn-danger" id="logout"><span class="spin" aria-hidden="true"></span>${icon('logout')}<span class="lbl-t">${session.token ? 'Cerrar sesión' : 'Salir'}</span></button></div>
        <div class="form-error" id="logoutErr" role="alert" hidden style="margin-top:12px"></div>
      </section>
    </div>
  </div>`;

  $('#quality', root).value = g.quality;
  const setFill = (el) => { const p = (el.value - el.min) / (el.max - el.min) * 100; el.style.setProperty('--p', p + '%'); };
  $$('input[type=range]', root).forEach(setFill);
  const savedNote = $('#saved', root);
  let tm;
  const flash = () => { savedNote.lastElementChild.textContent = 'Guardado'; clearTimeout(tm); tm = setTimeout(() => { savedNote.lastElementChild.textContent = 'Guardado automáticamente'; }, 1600); };
  const writeGame = () => { if (!store.set(KEY, JSON.stringify(g))) toast('No se pudo guardar (almacenamiento bloqueado).', 'error'); else flash(); };

  for (const id of ['sens', 'fov', 'vol']) {
    const el = $('#' + id, root);
    el.addEventListener('input', () => { g[id] = Number(el.value); $('#' + id + '-o', root).textContent = fmt[id](g[id]); setFill(el); writeGame(); });
  }
  $('#quality', root).addEventListener('change', (e) => { g.quality = e.target.value; writeGame(); });
  for (const id of ['invert', 'adsToggle']) $('#' + id, root).addEventListener('change', (e) => { g[id] = e.target.checked; writeGame(); });
  $('#resetGame', root).addEventListener('click', () => {
    Object.assign(g, DEFAULTS); store.set(KEY, JSON.stringify(g));
    for (const id of ['sens', 'fov', 'vol']) { const el = $('#' + id, root); el.value = g[id]; $('#' + id + '-o', root).textContent = fmt[id](g[id]); setFill(el); }
    $('#quality', root).value = g.quality; $('#invert', root).checked = false; $('#adsToggle', root).checked = false;
    flash(); toast('Ajustes del juego restablecidos', 'ok');
  });
  const av = $('#appVol', root);
  av.addEventListener('input', () => { appSettings.set({ appVol: Number(av.value) }); $('#appVol-o', root).textContent = fmt.appVol(av.value); setFill(av); });
  av.addEventListener('change', () => sfx.play('tick'));
  $('#reduceMotion', root).addEventListener('change', (e) => { appSettings.set({ reduceMotion: e.target.checked }); flash(); });

  // instalar
  const row = $('#installRow', root), note = $('#installNote', root);
  const syncInstall = () => {
    row.hidden = !pwa.canInstall;
    note.hidden = !(pwa.standalone || !pwa.canInstall);
    note.textContent = pwa.standalone ? 'La app ya está instalada en este dispositivo.' : 'Para instalar, usa el menú del navegador («Instalar app» o «Añadir a pantalla de inicio»).';
  };
  syncInstall(); const iv = setInterval(syncInstall, 1500);

  // cerrar sesión
  $('#logout', root).addEventListener('click', async (e) => {
    const btn = e.currentTarget, err = $('#logoutErr', root);
    err.hidden = true;
    if (session.token) {
      btn.classList.add('is-loading'); btn.disabled = true;
      try { await api('/api/logout', { method: 'POST', signal }); }
      catch (ex) {
        if (ex.name === 'AbortError') return;
        if (ex.status !== 401) {   // 401 = la sesión ya no existía: se puede cerrar igualmente
          btn.classList.remove('is-loading'); btn.disabled = false;
          err.hidden = false; err.innerHTML = `${icon('alert')}<span>No se pudo cerrar la sesión en el servidor: ${esc(ex.message)} <button type="button" class="btn-link" id="forceOut">Salir de todos modos en este dispositivo</button></span>`;
          $('#forceOut', err).addEventListener('click', () => { session.clear(); navigate('login'); });
          return;
        }
      }
    }
    session.clear(); toast('Sesión cerrada', 'ok'); navigate('login');
  });
  return () => clearInterval(iv);
}
