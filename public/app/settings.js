// WARPATH · Ajustes: categorías a la izquierda, opciones al centro, notas a la derecha.
import { api, session, store, esc, icon, toast, pwa, appSettings, GITHUB_URL, sfx, $, $$, on, tablistKeys } from './lib.js';
import { DEFAULT_BINDINGS, BINDING_LABELS, DEFAULT_SETTINGS, normalizeSettings } from '/shared/preferences.js';

const KEY = 'ldf_settings';
const TABS = {
  graphics: ['Gráficos', 'map', 'Ajusta la imagen', 'Elige un preajuste y afínalo después. Un FOV más amplio muestra más escena pero hace los objetivos más pequeños; si notas tirones, baja la escala de render, las sombras o la distancia de dibujado.'],
  controls: ['Controles', 'gamepad', 'Personaliza tus teclas', 'Selecciona una acción y pulsa la nueva tecla física. Si ya está en uso, se intercambia con la otra acción. Escape cancela la captura. Los controles táctiles no cambian.'],
  hud: ['Interfaz', 'radar', 'Mapa y HUD', 'Ajusta el minimapa y el tamaño de la interfaz durante la partida. El contador de FPS ayuda a medir el efecto de los ajustes gráficos.'],
  audio: ['Audio', 'sound', 'Equilibra la mezcla', 'El volumen general afecta al juego completo. Ajusta los efectos, el ambiente y la música por separado.'],
  app: ['Aplicación', 'settings', 'Solo en este dispositivo', 'Estos ajustes pertenecen a la interfaz de la aplicación. No se sincronizan con tu cuenta.'],
  account: ['Cuenta', 'profile', 'Tu sesión', 'El progreso de la partida y los ajustes del juego se vinculan a tu cuenta. El modo invitado no sincroniza datos.'],
};
const labelKey = (code) => ({ Space:'Espacio', Tab:'Tab', Enter:'Intro', ShiftLeft:'Mayús. izq.', ShiftRight:'Mayús. der.', ControlLeft:'Ctrl izq.', ControlRight:'Ctrl der.', ArrowUp:'↑', ArrowDown:'↓', ArrowLeft:'←', ArrowRight:'→' }[code] || code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num '));
const percent = (v) => `${Math.round(Number(v) * 100)} %`;
const RANGES = {
  fov: ['Campo de visión (FOV)', 'Amplitud de la cámara en primera persona.', 60, 100, 1, (v) => `${v}°`],
  sens: ['Sensibilidad', 'Velocidad de giro de la cámara.', 0.2, 3, 0.05, (v) => Number(v).toFixed(2)],
  renderScale: ['Escala de render', 'Resolución interna del juego. Menos es más rápido; más es más nítido.', 0.5, 1.5, 0.05, (v) => `${Math.round(Number(v) * 100)} %`],
  brightness: ['Brillo', 'Luminosidad global de la imagen.', 0.7, 1.3, 0.05, (v) => Number(v).toFixed(2)],
  hudScale: ['Escala del HUD', 'Tamaño de los elementos de la interfaz en partida.', 0.8, 1.3, 0.05, percent],
  vol: ['Volumen general', 'Nivel de toda la mezcla del juego.', 0, 1, 0.05, percent],
  sfx: ['Efectos', 'Disparos y otros efectos de la partida.', 0, 1, 0.05, percent],
  amb: ['Ambiente', 'Sonido de fondo del mapa.', 0, 1, 0.05, percent],
  music: ['Música', 'Nivel de la música del juego.', 0, 1, 0.05, percent],
  appVol: ['Volumen de la interfaz', 'Sonidos de la app, no de la partida.', 0, 1, 0.05, percent],
};
const TOGGLES = {
  aa: ['Antialiasing', 'Suaviza los bordes dentados. Cuesta algo de rendimiento.'],
  invert: ['Invertir eje vertical', 'Invierte el movimiento al mirar arriba o abajo.'],
  adsToggle: ['Mirilla en modo alternar', 'Pulsa una vez para apuntar y otra para dejar de hacerlo.'],
  minimapRotate: ['Minimapa rotatorio', 'El minimapa gira con tu mirada en lugar de mantener el norte arriba.'],
  showFps: ['Mostrar FPS', 'Muestra los fotogramas por segundo en una esquina de la pantalla.'],
  reduceMotion: ['Reducir animaciones', 'Reduce las transiciones y silencia los sonidos de la interfaz.'],
};
// Opciones discretas: [etiqueta, descripción, [[valor, texto], …], numérico]
const SEGS = {
  quality: ['Calidad gráfica', 'Equilibrio entre nivel de detalle y rendimiento.', [['low', 'Baja'], ['med', 'Media'], ['high', 'Alta']]],
  shadows: ['Sombras', 'Calidad de las sombras proyectadas. Desactivarlas ahorra mucho rendimiento.', [['off', 'Apagadas'], ['low', 'Bajas'], ['high', 'Altas']]],
  particles: ['Partículas', 'Cantidad de humo, polvo y chispas.', [['low', 'Pocas'], ['med', 'Normal'], ['high', 'Muchas']]],
  drawDistance: ['Distancia de dibujado', 'Hasta dónde se dibuja el escenario.', [['near', 'Cerca'], ['mid', 'Media'], ['far', 'Lejos']]],
  minimapZoom: ['Zoom del minimapa', 'Alcance del radar: 1 muestra más terreno, 3 más detalle.', [[1, '×1'], [2, '×2'], [3, '×3']], true],
};
// Claves nuevas: si /shared/preferences.js aún no las normaliza se usan estos valores seguros.
const EXTRA = {
  shadows: { def: 'low', ok: (v) => ['off', 'low', 'high'].includes(v) },
  renderScale: { def: 1, num: [0.5, 1.5] },
  aa: { def: false, bool: true },
  particles: { def: 'med', ok: (v) => ['low', 'med', 'high'].includes(v) },
  drawDistance: { def: 'mid', ok: (v) => ['near', 'mid', 'far'].includes(v) },
  brightness: { def: 1, num: [0.7, 1.3] },
  minimapRotate: { def: true, bool: true },
  minimapZoom: { def: 2, ok: (v) => [1, 2, 3].includes(v) },
  hudScale: { def: 1, num: [0.8, 1.3] },
  showFps: { def: false, bool: true },
};
const ORDER = ['sens', 'fov', 'vol', 'quality', 'invert', 'adsToggle', 'sfx', 'amb', 'music', ...Object.keys(EXTRA), 'bindings'];
function norm(input) {
  const base = normalizeSettings(input);
  const src = input && typeof input === 'object' ? input : {};
  const out = {};
  for (const k of ORDER) {
    if (k in EXTRA) {
      const d = EXTRA[k]; let v = k in base ? base[k] : src[k];
      if (d.bool) v = typeof v === 'boolean' ? v : d.def;
      else if (d.num) v = Number.isFinite(v) ? Math.round(Math.min(d.num[1], Math.max(d.num[0], v)) * 100) / 100 : d.def;
      else v = d.ok(v) ? v : d.def;
      out[k] = v;
    } else out[k] = base[k];
  }
  return out;
}
const PRESETS = {
  mobile:   ['Móvil', 'Máximo ahorro', { quality: 'low', shadows: 'off', renderScale: 0.75, aa: false, particles: 'low', drawDistance: 'near' }],
  balanced: ['Equilibrado', 'Recomendado', { quality: 'med', shadows: 'low', renderScale: 1, aa: false, particles: 'med', drawDistance: 'mid' }],
  max:      ['Máximo', 'Mejor imagen', { quality: 'high', shadows: 'high', renderScale: 1, aa: true, particles: 'high', drawDistance: 'far' }],
};
const presetOf = (g) => Object.entries(PRESETS).find(([, [, , p]]) => Object.entries(p).every(([k, v]) => g[k] === v))?.[0] || '';
const GROUPS = {
  graphics: [['Preajustes', ['@presets']], ['Calidad y rendimiento', ['quality', 'shadows', 'renderScale', 'aa', 'particles', 'drawDistance']], ['Imagen', ['fov', 'brightness']]],
  controls: [['Ratón y cámara', ['sens', 'invert', 'adsToggle']]],
  hud: [['Minimapa', ['minimapRotate', 'minimapZoom']], ['Interfaz', ['hudScale', 'showFps']]],
  audio: [['Mezcla', ['vol', 'sfx', 'amb', 'music']]],
};

export function mount(root, { navigate, signal }) {
  const token = session.token;
  const me = session.me;
  const a = appSettings.get();
  let game = norm(store.json(KEY, {}));
  let original = JSON.stringify(game);
  let ready = !token;
  let busy = false;
  let capture = null;
  let current = 'graphics';
  const active = () => !signal.aborted && session.token === token;

  const slider = (id) => {
    const [label, desc, min, max, step, fmt] = RANGES[id];
    const v = (id === 'appVol' ? a : game)[id];
    return `<div class="set-row" data-note="${esc(label)}: ${esc(desc)}"><div class="set-top"><label for="${id}">${label}</label><output class="set-val" id="${id}-o" for="${id}">${fmt(v)}</output></div>
      <p class="set-desc" id="${id}-d">${desc}</p><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${v}" aria-describedby="${id}-d"></div>`;
  };
  const toggle = (id) => {
    const [label, desc] = TOGGLES[id];
    return `<div class="set-row" data-note="${esc(label)}: ${esc(desc)}"><label class="switch"><span class="sw-t"><b>${label}</b><span class="set-desc" id="${id}-d">${desc}</span></span><input type="checkbox" id="${id}" aria-describedby="${id}-d" ${(id === 'reduceMotion' ? a : game)[id] ? 'checked' : ''}><span class="knob" aria-hidden="true"></span></label></div>`;
  };
  const seg = (id) => {
    const [label, desc, opts] = SEGS[id];
    return `<div class="set-row" data-note="${esc(label)}: ${esc(desc)}"><fieldset class="seg" id="${id}" aria-describedby="${id}-d"><legend class="set-top"><span class="lbl" style="color:var(--txt)">${label}</span></legend>
      ${opts.map(([v, t]) => `<label><input type="radio" name="${id}" value="${v}" ${String(game[id]) === String(v) ? 'checked' : ''}><span>${t}</span></label>`).join('')}</fieldset><p class="set-desc" id="${id}-d">${desc}</p></div>`;
  };
  const presets = () => `<div class="set-row" data-note="Preajustes: rellenan calidad, sombras, escala, antialiasing, partículas y distancia de una vez. Después puedes ajustar cada opción."><div class="presets" role="group" aria-label="Preajustes gráficos">${Object.entries(PRESETS).map(([id, [n, d]]) => `<button type="button" class="preset" data-preset="${id}" aria-pressed="false"><b>${n}</b><small>${d}</small></button>`).join('')}</div><p class="set-desc">Rellenan varias opciones a la vez; luego puedes afinarlas.</p></div>`;
  const ctl = (id) => id === '@presets' ? presets() : id in RANGES ? slider(id) : id in SEGS ? seg(id) : toggle(id);
  const groups = (tab) => GROUPS[tab].map(([name, ids]) => `<div class="set-group"><h3>${name}</h3>${ids.map(ctl).join('')}</div>`).join('');
  const bindings = Object.keys(DEFAULT_BINDINGS).map((action) => `<div class="bind-row"><span id="action-${action}">${esc(BINDING_LABELS[action] || action)}</span><button type="button" class="bind-key" data-binding="${action}" aria-labelledby="action-${action} key-${action}" aria-describedby="bindHelp"><kbd id="key-${action}">${esc(labelKey(game.bindings[action]))}</kbd></button></div>`).join('');
  const panel = (id, contents, editable = true) => `<section class="set-panel" id="set-${id}" role="tabpanel" aria-labelledby="set-tab-${id}" tabindex="0" ${id === current ? '' : 'hidden'}><h2>${TABS[id][0]}</h2>${editable ? `<fieldset class="game-fields" ${ready ? '' : 'disabled'}><legend class="sr">${TABS[id][0]}</legend>${contents}</fieldset>` : contents}</section>`;

  root.innerHTML = `<header class="ph settings-head"><div><p class="eyebrow">Centro de operaciones <span aria-hidden="true">/</span> Configuración</p><h1>Ajustes</h1><p class="lead">Personaliza cómo se ve, se escucha y se juega.</p></div></header>
    <div class="settings-workspace">
      <div class="set-nav" role="tablist" aria-label="Categorías de ajustes">
        ${Object.entries(TABS).map(([id, [name, glyph]], i) => `<button type="button" id="set-tab-${id}" role="tab" aria-controls="set-${id}" aria-selected="${id === current}" tabindex="${id === current ? 0 : -1}" data-tab="${id}"><span class="set-nav-index" aria-hidden="true">0${i + 1}</span>${icon(glyph)}<span>${name}</span></button>`).join('')}
      </div>
      <div class="set-main">
        ${panel('graphics', groups('graphics'))}
        ${panel('controls', `${groups('controls')}<div class="bind-head"><h3>Asignación de teclas</h3><button class="btn-link" type="button" id="resetKeys">Restablecer teclas</button></div><p class="set-desc" id="bindHelp">Selecciona una tecla para cambiarla. Esc cancela.</p><p class="set-desc bind-status" role="status" id="keyStatus"></p><div class="bind-grid">${bindings}</div>`)}
        ${panel('hud', groups('hud'))}
        ${panel('audio', groups('audio'))}
        ${panel('app', `<div class="set-group"><h3>Interfaz de la app</h3>${slider('appVol')}${toggle('reduceMotion')}</div><div class="set-actions" id="installRow" hidden><button type="button" class="btn btn-primary" data-install>${icon('download')}Instalar app</button></div><p class="set-desc" id="installNote" hidden></p>`, false)}
        ${panel('account', `${me ? `<div class="acc-line"><span class="muted">Usuario</span><b>${esc(me.username)}</b></div><div class="acc-line"><span class="muted">Correo</span><b>${esc(me.email || 'Sin correo')}</b></div><div class="acc-line"><span class="muted">Nivel</span><b>${me.level} · ${esc(me.rank)}</b></div>`
          : session.guest ? `<div class="acc-line"><span class="muted">Jugando como</span><b>${esc(session.name)} (invitado)</b></div>` : `<p class="set-desc">${session.meError ? 'No se pudo cargar tu cuenta: ' + esc(session.meError.message) : 'Sin sesión.'}</p>`}
          <div class="link-list"><a class="btn btn-outline" href="/">${icon('external')}Portal de WARPATH</a><a class="btn btn-outline" href="${GITHUB_URL}" target="_blank" rel="noopener noreferrer">${icon('external')}GitHub<span class="sr"> (se abre en otra pestaña)</span></a></div>
          <div class="set-actions"><button type="button" class="btn btn-danger" id="logout"><span class="spin" aria-hidden="true"></span>${icon('logout')}<span class="lbl-t">${token ? 'Cerrar sesión' : 'Salir'}</span></button></div><p class="form-error" id="logoutErr" role="alert" hidden></p>`, false)}
        <div class="set-footer" id="gameSave"><p class="set-status" id="setStatus" role="status"></p><div class="set-actions"><button class="btn btn-outline" id="resetGame" type="button">Restablecer juego</button><button class="btn btn-outline" id="retryLoad" type="button" hidden>Reintentar carga</button><button class="btn btn-primary" id="saveGame" type="button">${icon('check')}Guardar cambios</button></div></div>
      </div>
      <aside class="set-notes" aria-labelledby="setNoteTitle"><div class="set-schematic" aria-hidden="true"><svg viewBox="0 0 220 110"><path d="M110 9v92M16 55h188M110 83 61 19h98ZM110 83l-71-48m71 48 71-48"/><rect x="89" y="34" width="42" height="42"/><rect x="66" y="11" width="88" height="88"/></svg></div><p class="eyebrow">Notas</p><h2 id="setNoteTitle"></h2><p id="setNoteText"></p><p id="setNoteFocus" class="set-scope" aria-live="polite"></p><p class="set-scope">${token ? 'Los ajustes guardados se sincronizan con tu cuenta.' : 'Modo invitado · se guarda solo en este dispositivo.'}</p></aside>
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
  const paintPresets = () => { const p = presetOf(game); $$('[data-preset]', root).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.preset === p))); };
  const paintGame = () => {
    for (const id of Object.keys(RANGES).filter((id) => id !== 'appVol')) { el(id).value = game[id]; paintRange(id); }
    for (const id of ['invert', 'adsToggle', 'aa', 'minimapRotate', 'showFps']) el(id).checked = game[id];
    for (const id of Object.keys(SEGS)) for (const r of $$('input', el(id))) r.checked = String(r.value) === String(game[id]);
    paintPresets();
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
    el('setNoteFocus').textContent = '';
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
  for (const id of ['invert', 'adsToggle', 'aa', 'minimapRotate', 'showFps']) {
    el(id).addEventListener('change', () => { game[id] = el(id).checked; paintPresets(); changed(); });
  }
  for (const id of Object.keys(SEGS)) {
    el(id).addEventListener('change', (e) => { const v = e.target.value; game[id] = SEGS[id][3] ? Number(v) : v; paintPresets(); changed(); });
  }
  for (const b of $$('[data-preset]', root)) b.addEventListener('click', () => {
    Object.assign(game, PRESETS[b.dataset.preset][2]);
    paintGame(); changed();
    el('setNoteFocus').textContent = `Preajuste «${PRESETS[b.dataset.preset][0]}» aplicado. Guarda los cambios para conservarlo.`;
  });
  // las notas de la derecha muestran la ayuda de la opción enfocada
  root.addEventListener('focusin', (e) => { const row = e.target.closest?.('[data-note]'); if (row) el('setNoteFocus').textContent = row.dataset.note; });
  root.addEventListener('pointerover', (e) => { const row = e.target.closest?.('[data-note]'); if (row) el('setNoteFocus').textContent = row.dataset.note; });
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
      const next = norm({ ...game, bindings: proposed });
      if (!event.code || next.bindings[binding] !== event.code) { el('keyStatus').textContent = 'Esa tecla no se puede asignar. Prueba con otra o pulsa Esc.'; return; }
      game = next;
      cancelCapture();
      el('keyStatus').textContent = other ? `Teclas intercambiadas con ${BINDING_LABELS[other].toLowerCase()}.` : 'Tecla asignada.';
      changed();
    });
  }
  el('resetKeys').addEventListener('click', () => { game.bindings = { ...DEFAULT_BINDINGS }; cancelCapture(); changed(); });
  el('resetGame').addEventListener('click', () => { game = norm(DEFAULT_SETTINGS); paintGame(); changed(); });

  const loadRemote = async () => {
    el('retryLoad').hidden = true;
    status('Cargando ajustes de la cuenta…');
    try {
      const data = await api('/api/settings', { signal });
      if (!active()) return;
      if (data?.settings === undefined) throw new Error('Respuesta no válida');
      if (data.settings !== null) {
        game = norm(data.settings);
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
      let saved = norm(game);
      if (token) {
        const data = await api('/api/settings', { method: 'PUT', body: { settings: saved } });
        if (session.token !== token) return;
        if (!data?.settings) throw new Error('Respuesta no válida');
        saved = norm(data.settings);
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
