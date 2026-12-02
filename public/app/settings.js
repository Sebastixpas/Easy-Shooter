import { api, session, store, esc, icon, toast, pwa, appSettings, GITHUB_URL, sfx, $, $$, on, tablistKeys } from './lib.js';
import { DEFAULT_BINDINGS, BINDING_LABELS, DEFAULT_SETTINGS, normalizeSettings } from '/shared/preferences.js';

const KEY = 'ldf_settings';
const TABS = {
  graphics: ['Gráficos', 'map', 'Ajusta la imagen', 'Un campo de visión más amplio muestra más de la escena, pero hace que los objetivos parezcan más pequeños. Si notas tirones, prueba con una calidad más baja.'],
  controls: ['Controles', 'gamepad', 'Personaliza tus teclas', 'Selecciona una acción y pulsa la nueva tecla física. Si ya está en uso, se intercambia con la otra acción. Escape cancela la captura. Los controles táctiles no cambian.'],
  audio: ['Audio', 'sound', 'Equilibra la mezcla', 'El volumen general afecta al juego completo. Ajusta los efectos, el ambiente y la música por separado.'],
  app: ['Aplicación', 'settings', 'Solo en este dispositivo', 'Estos ajustes pertenecen a la interfaz de la aplicación. No se sincronizan con tu cuenta.'],
  account: ['Cuenta', 'profile', 'Tu sesión', 'El progreso de la partida y los ajustes del juego se vinculan a tu cuenta. El modo invitado no sincroniza datos.'],
};
const labelKey = (code) => ({ Space:'Espacio', Tab:'Tab', Enter:'Intro', ShiftLeft:'Mayús. izq.', ShiftRight:'Mayús. der.', ControlLeft:'Ctrl izq.', ControlRight:'Ctrl der.', ArrowUp:'↑', ArrowDown:'↓', ArrowLeft:'←', ArrowRight:'→' }[code] || code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num '));
const percent = (v) => `${Math.round(Number(v) * 100)} %`;
const RANGES = {
  fov: ['Campo de visión (FOV)', 'Amplitud de la cámara en primera persona.', 60, 100, 1, (v) => `${v}°`],
  sens: ['Sensibilidad', 'Velocidad de giro de la cámara.', 0.2, 3, 0.05, (v) => Number(v).toFixed(2)],
  vol: ['Volumen general', 'Nivel de toda la mezcla del juego.', 0, 1, 0.05, percent],
  sfx: ['Efectos', 'Disparos y otros efectos de la partida.', 0, 1, 0.05, percent],
  amb: ['Ambiente', 'Sonido de fondo del mapa.', 0, 1, 0.05, percent],
  music: ['Música', 'Nivel de la música del juego.', 0, 1, 0.05, percent],
  appVol: ['Volumen de la interfaz', 'Sonidos de la app, no de la partida.', 0, 1, 0.05, percent],
};
const TOGGLES = {
  invert: ['Invertir eje vertical', 'Invierte el movimiento al mirar arriba o abajo.'],
  adsToggle: ['Mirilla en modo alternar', 'Pulsa una vez para apuntar y otra para dejar de hacerlo.'],
  reduceMotion: ['Reducir animaciones', 'Reduce las transiciones y silencia los sonidos de la interfaz.'],
};

export function mount(root, { navigate, signal }) {
  const token = session.token;
  const me = session.me;
  const a = appSettings.get();
  let game = normalizeSettings(store.json(KEY, {}));
  let original = JSON.stringify(game);
  let ready = !token;
  let busy = false;
  let capture = null;
  let current = 'graphics';
  const active = () => !signal.aborted && session.token === token;

  const slider = (id) => {
    const [label, desc, min, max, step, fmt] = RANGES[id];
    const v = (id === 'appVol' ? a : game)[id];
    return `<div class="set-row"><div class="set-top"><label for="${id}">${label}</label><output class="set-val" id="${id}-o" for="${id}">${fmt(v)}</output></div>
      <p class="set-desc" id="${id}-d">${desc}</p><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${v}" aria-describedby="${id}-d"></div>`;
  };
  const toggle = (id) => {
    const [label, desc] = TOGGLES[id];
    return `<div class="set-row"><label class="switch"><span class="sw-t"><b>${label}</b><span class="set-desc" id="${id}-d">${desc}</span></span><input type="checkbox" id="${id}" aria-describedby="${id}-d" ${(id === 'reduceMotion' ? a : game)[id] ? 'checked' : ''}><span class="knob" aria-hidden="true"></span></label></div>`;
  };
  const bindings = Object.keys(DEFAULT_BINDINGS).map((action) => `<div class="bind-row"><span id="action-${action}">${esc(BINDING_LABELS[action] || action)}</span><button type="button" class="bind-key" data-binding="${action}" aria-labelledby="action-${action} key-${action}" aria-describedby="bindHelp"><kbd id="key-${action}">${esc(labelKey(game.bindings[action]))}</kbd></button></div>`).join('');
  const panel = (id, contents, editable = true) => `<section class="set-panel" id="set-${id}" role="tabpanel" aria-labelledby="set-tab-${id}" tabindex="0" ${id === current ? '' : 'hidden'}><h2>${TABS[id][0]}</h2>${editable ? `<fieldset class="game-fields" ${ready ? '' : 'disabled'}><legend class="sr">${TABS[id][0]}</legend>${contents}</fieldset>` : contents}</section>`;

  root.innerHTML = `<header class="ph settings-head"><div><p class="eyebrow">Centro de operaciones <span aria-hidden="true">/</span> Configuración</p><h1>Ajustes</h1><p class="lead">Personaliza cómo se ve, se escucha y se juega.</p></div></header>
    <div class="settings-workspace">
      <div class="set-nav" role="tablist" aria-label="Categorías de ajustes">
        ${Object.entries(TABS).map(([id, [name, glyph]], i) => `<button type="button" id="set-tab-${id}" role="tab" aria-controls="set-${id}" aria-selected="${id === current}" tabindex="${id === current ? 0 : -1}" data-tab="${id}"><span class="set-nav-index" aria-hidden="true">0${i + 1}</span>${icon(glyph)}<span>${name}</span></button>`).join('')}
      </div>
      <div class="set-main">
        ${panel('graphics', `<div class="set-row"><div class="field"><label for="quality">Calidad gráfica</label><p class="set-desc" id="quality-d">Equilibrio entre nivel de detalle y rendimiento.</p><select class="input" id="quality" aria-describedby="quality-d"><option value="low">Baja</option><option value="med">Media</option><option value="high">Alta</option></select></div></div>${slider('fov')}`)}
        ${panel('controls', `${slider('sens')}${toggle('invert')}${toggle('adsToggle')}<div class="bind-head"><h3>Asignación de teclas</h3><button class="btn-link" type="button" id="resetKeys">Restablecer teclas</button></div><p class="set-desc" id="bindHelp">Selecciona una tecla para cambiarla. Esc cancela.</p><p class="set-desc bind-status" role="status" id="keyStatus"></p><div class="bind-grid">${bindings}</div>`)}
        ${panel('audio', `${slider('vol')}${slider('sfx')}${slider('amb')}${slider('music')}`)}
        ${panel('app', `${slider('appVol')}${toggle('reduceMotion')}<div class="set-actions" id="installRow" hidden><button type="button" class="btn btn-primary" data-install>${icon('download')}Instalar app</button></div><p class="set-desc" id="installNote" hidden></p>`, false)}
        ${panel('account', `${me ? `<div class="acc-line"><span class="muted">Usuario</span><b>${esc(me.username)}</b></div><div class="acc-line"><span class="muted">Correo</span><b>${esc(me.email || 'Sin correo')}</b></div><div class="acc-line"><span class="muted">Nivel</span><b>${me.level} · ${esc(me.rank)}</b></div>`
          : session.guest ? `<div class="acc-line"><span class="muted">Jugando como</span><b>${esc(session.name)} (invitado)</b></div>` : `<p class="set-desc">${session.meError ? 'No se pudo cargar tu cuenta: ' + esc(session.meError.message) : 'Sin sesión.'}</p>`}
          <div class="link-list"><a class="btn btn-outline" href="/">${icon('external')}Portada de EASY-SHOOTER</a><a class="btn btn-outline" href="${GITHUB_URL}" target="_blank" rel="noopener noreferrer">${icon('external')}GitHub<span class="sr"> (se abre en otra pestaña)</span></a></div>
          <div class="set-actions"><button type="button" class="btn btn-danger" id="logout"><span class="spin" aria-hidden="true"></span>${icon('logout')}<span class="lbl-t">${token ? 'Cerrar sesión' : 'Salir'}</span></button></div><p class="form-error" id="logoutErr" role="alert" hidden></p>`, false)}
        <div class="set-footer" id="gameSave"><p class="set-status" id="setStatus" role="status"></p><div class="set-actions"><button class="btn btn-outline" id="resetGame" type="button">Restablecer juego</button><button class="btn btn-outline" id="retryLoad" type="button" hidden>Reintentar carga</button><button class="btn btn-primary" id="saveGame" type="button">${icon('check')}Guardar cambios</button></div></div>
      </div>
      <aside class="set-notes" aria-labelledby="setNoteTitle"><div class="set-schematic" aria-hidden="true"><svg viewBox="0 0 220 110"><path d="M110 9v92M16 55h188M110 83 61 19h98ZM110 83l-71-48m71 48 71-48"/><circle cx="110" cy="55" r="21"/><circle cx="110" cy="55" r="44"/></svg></div><p class="eyebrow">Guía de configuración</p><h2 id="setNoteTitle"></h2><p id="setNoteText"></p><p class="set-scope">${token ? 'Los ajustes guardados se sincronizan con tu cuenta.' : 'Modo invitado · se guarda solo en este dispositivo.'}</p></aside>
    </div>`;

  const el = (id) => $('#' + id, root);
  const status = (text, state = '') => { el('setStatus').textContent = text; el('setStatus').dataset.state = state; };
  const dirty = () => JSON.stringify(game) !== original;
  const updateButtons = () => {
    el('saveGame').disabled = !ready || busy || !dirty();
    el('resetGame').disabled = !ready || busy;
    $$('.game-fields', root).forEach((field) => { field.disabled = !ready || busy; });
  };
  const paintRange = (id) => {
    const input = el(id);
    el(`${id}-o`).value = RANGES[id][5](input.value);
    input.style.setProperty('--p', `${100 * (input.value - input.min) / (input.max - input.min)}%`);
  };
  const paintKeys = () => {
    for (const [action, code] of Object.entries(game.bindings)) {
      el(`key-${action}`).textContent = capture === action ? 'Pulsa una tecla…' : labelKey(code);
      $(`[data-binding="${action}"]`, root).classList.toggle('is-capturing', capture === action);
    }
  };
  const paintGame = () => {
    for (const id of Object.keys(RANGES).filter((id) => id !== 'appVol')) { el(id).value = game[id]; paintRange(id); }
    for (const id of ['invert', 'adsToggle']) el(id).checked = game[id];
    el('quality').value = game.quality;
    paintKeys();
  };
  const changed = () => { updateButtons(); status(dirty() ? 'Cambios sin guardar' : 'No hay cambios pendientes', dirty() ? 'pending' : ''); };
  const cancelCapture = () => { capture = null; el('keyStatus').textContent = ''; paintKeys(); };
  const activate = (id) => {
    if (capture) cancelCapture();
    current = id;
    for (const [key] of Object.entries(TABS)) {
      el(`set-tab-${key}`).setAttribute('aria-selected', String(key === id));
      el(`set-tab-${key}`).tabIndex = key === id ? 0 : -1;
      el(`set-${key}`).hidden = key !== id;
    }
    el('setNoteTitle').textContent = TABS[id][2];
    el('setNoteText').textContent = TABS[id][3];
    el('gameSave').hidden = id === 'app' || id === 'account';
  };
  tablistKeys($('.set-nav', root));
  $$('[data-tab]', root).forEach((button) => button.addEventListener('click', () => activate(button.dataset.tab)));
  activate(current);
  paintGame();
  paintRange('appVol');
  updateButtons();

  for (const id of Object.keys(RANGES).filter((id) => id !== 'appVol')) {
    el(id).addEventListener('input', () => { game[id] = Number(el(id).value); paintRange(id); changed(); });
  }
  for (const id of ['quality', 'invert', 'adsToggle']) {
    el(id).addEventListener('change', () => { game[id] = id === 'quality' ? el(id).value : el(id).checked; changed(); });
  }
  for (const button of $$('[data-binding]', root)) {
    const { binding } = button.dataset;
    button.addEventListener('click', () => {
      if (capture === binding) { cancelCapture(); return; }
      capture = binding; button.focus(); paintKeys();
      el('keyStatus').textContent = `Pulsa una tecla para ${BINDING_LABELS[binding].toLowerCase()}.`;
    });
    button.addEventListener('blur', () => { if (capture === binding) cancelCapture(); });
    button.addEventListener('keydown', (event) => {
      if (capture !== binding) return;
      // A modified Tab still allows normal focus navigation; bare Tab may be assigned.
      if (event.code === 'Tab' && (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey)) { cancelCapture(); return; }
      if ((event.ctrlKey && !event.code.startsWith('Control')) || event.altKey || event.metaKey) return;
      event.preventDefault();
      if (event.repeat) return;
      if (event.code === 'Escape') { cancelCapture(); el('keyStatus').textContent = 'Cambio de tecla cancelado.'; return; }
      const other = Object.keys(game.bindings).find((action) => action !== binding && game.bindings[action] === event.code);
      const proposed = { ...game.bindings, [binding]: event.code };
      if (other) proposed[other] = game.bindings[binding];
      const next = normalizeSettings({ ...game, bindings: proposed });
      if (!event.code || next.bindings[binding] !== event.code) { el('keyStatus').textContent = 'Esa tecla no se puede asignar. Prueba con otra o pulsa Esc.'; return; }
      game = next;
      cancelCapture();
      el('keyStatus').textContent = other ? `Teclas intercambiadas con ${BINDING_LABELS[other].toLowerCase()}.` : 'Tecla asignada.';
      changed();
    });
  }
  el('resetKeys').addEventListener('click', () => { game.bindings = { ...DEFAULT_BINDINGS }; cancelCapture(); changed(); });
  el('resetGame').addEventListener('click', () => { game = normalizeSettings(DEFAULT_SETTINGS); paintGame(); changed(); });

  const loadRemote = async () => {
    el('retryLoad').hidden = true;
    status('Cargando ajustes de la cuenta…');
    try {
      const data = await api('/api/settings', { signal });
      if (!active()) return;
      if (data?.settings === undefined) throw new Error('Respuesta no válida');
      if (data.settings !== null) {
        game = normalizeSettings(data.settings);
        original = JSON.stringify(game);
        if (!store.set(KEY, original)) status('Ajustes cargados; no se pudo actualizar la copia local.', 'error');
        else status('Ajustes de la cuenta cargados', 'saved');
        paintGame();
      } else status('La cuenta todavía no tiene ajustes guardados.');
      ready = true;
      updateButtons();
    } catch (error) {
      if (!active() || error.name === 'AbortError') return;
      status('No se pudieron cargar los ajustes de la cuenta.', 'error');
      el('retryLoad').hidden = false;
    }
  };
  el('retryLoad').addEventListener('click', loadRemote);
  el('saveGame').addEventListener('click', async () => {
    if (!active() || !ready || busy || !dirty()) return;
    busy = true;
    status('Guardando cambios…');
    updateButtons();
    try {
      let saved = normalizeSettings(game);
      if (token) {
        const data = await api('/api/settings', { method: 'PUT', body: { settings: saved } });
        if (session.token !== token) return;
        if (!data?.settings) throw new Error('Respuesta no válida');
        saved = normalizeSettings(data.settings);
      }
      const serialized = JSON.stringify(saved);
      const cached = store.set(KEY, serialized);
      if (!active()) return;
      if (!cached && !token) { status('No se pudo guardar en este dispositivo. Reintenta.', 'error'); return; }
      game = saved;
      original = serialized;
      paintGame();
      if (cached) status(token ? 'Guardado en tu cuenta' : 'Guardado en este dispositivo', 'saved');
      else status('Guardado en tu cuenta; no se pudo actualizar la copia local.', 'error');
    } catch {
      if (active()) status('No se pudieron guardar los cambios. Reintenta.', 'error');
    } finally {
      busy = false;
      if (active()) updateButtons();
    }
  });
  if (token) loadRemote();
  else status('No hay cambios pendientes');

  el('appVol').addEventListener('input', () => { appSettings.set({ appVol: Number(el('appVol').value) }); paintRange('appVol'); });
  el('appVol').addEventListener('change', () => sfx.play('tick'));
  el('reduceMotion').addEventListener('change', () => appSettings.set({ reduceMotion: el('reduceMotion').checked }));
  const syncInstall = () => {
    el('installRow').hidden = !pwa.canInstall;
    el('installNote').hidden = pwa.canInstall;
    el('installNote').textContent = pwa.standalone ? 'La app ya está instalada en este dispositivo.' : 'Para instalar, usa el menú del navegador («Instalar app» o «Añadir a pantalla de inicio»).';
  };
  syncInstall();
  const offInstall = on('pwa', syncInstall);

  el('logout').addEventListener('click', async () => {
    const btn = el('logout'), err = el('logoutErr');
    const signOut = () => { session.clear(); toast('Sesión cerrada', 'ok'); navigate('login'); };
    err.hidden = true;
    if (token) {
      btn.classList.add('is-loading'); btn.disabled = true;
      try { await api('/api/logout', { method: 'POST', signal }); }
      catch (ex) {
        if (!active() || ex.name === 'AbortError') return;
        if (ex.status !== 401) {
          btn.classList.remove('is-loading'); btn.disabled = false;
          err.hidden = false; err.innerHTML = `<span>No se pudo cerrar la sesión en el servidor: ${esc(ex.message)} <button type="button" class="btn-link" id="forceOut">Salir de todos modos en este dispositivo</button></span>`;
          el('forceOut').addEventListener('click', signOut);
          return;
        }
      }
    }
    if (active()) signOut();
  });
  return offInstall;
}
