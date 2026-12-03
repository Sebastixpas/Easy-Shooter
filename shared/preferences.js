// Ajustes de jugador: valores por defecto, validación estricta y presets gráficos.
// JS puro ESM sin dependencias: lo importan el servidor (server/api.js) y el navegador (juego y app).

// Acciones que ya existían antes de ampliar las opciones; si dos colisionan se restablecen todas (contrato histórico).
const CORE_BINDINGS = { forward:'KeyW', back:'KeyS', left:'KeyA', right:'KeyD', sprint:'ShiftLeft', jump:'Space', crouch:'KeyC', reload:'KeyR', swap:'KeyQ', primary:'Digit1', secondary:'Digit2', gadgetWeapon:'Digit3', gadget:'KeyF', grenade:'KeyG', use:'KeyE', seat:'KeyX', chat:'Enter', thirdperson:'KeyV', scoreboard:'Tab' };
// Acciones añadidas después: nunca invalidan los atajos antiguos de un jugador (se les busca una tecla libre).
// 'minimapZoom': input.js la emite como acción de un toque; el juego (main.js) la consume con consume('minimapZoom').
const EXTRA_BINDINGS = { minimapZoom:'KeyM' };
const FALLBACK_KEYS = ['KeyM','KeyN','KeyB','KeyJ','KeyK','KeyL','KeyU','KeyI','KeyO','KeyP','KeyH','KeyY','KeyT','KeyZ'];

export const DEFAULT_BINDINGS = Object.freeze({ ...CORE_BINDINGS, ...EXTRA_BINDINGS });
export const BINDING_LABELS = Object.freeze({ forward:'Avanzar', back:'Retroceder', left:'Izquierda', right:'Derecha', sprint:'Correr', jump:'Saltar', crouch:'Agacharse', reload:'Recargar', swap:'Cambiar arma', primary:'Arma principal', secondary:'Arma secundaria', gadgetWeapon:'Arma de clase', gadget:'Usar equipo', grenade:'Granada', use:'Interactuar', seat:'Cambiar asiento', chat:'Chat', thirdperson:'Cambiar cámara', scoreboard:'Marcador', minimapZoom:'Zoom del minimapa' });

export const DEFAULT_SETTINGS = Object.freeze({
  sens:1, fov:78, vol:.7, quality:'med', invert:false, adsToggle:false, sfx:1, amb:.7, music:.5,
  // gráficos / interfaz (nuevos)
  shadows:'low', renderScale:1, aa:false, particles:'med', drawDistance:'mid', brightness:1,
  minimapRotate:true, minimapZoom:2, hudScale:1, showFps:false,
  bindings:DEFAULT_BINDINGS,
});

// Valores permitidos de las opciones enumeradas (para construir los selectores sin duplicar listas).
export const OPTIONS = Object.freeze({
  quality:Object.freeze(['low','med','high']), shadows:Object.freeze(['off','low','high']), particles:Object.freeze(['low','med','high']),
  drawDistance:Object.freeze(['near','mid','far']), minimapZoom:Object.freeze([1,2,3]),
});
// Rangos numéricos [min, max] de las opciones continuas.
export const RANGES = Object.freeze({
  sens:Object.freeze([.2,3]), fov:Object.freeze([60,100]), vol:Object.freeze([0,1]), sfx:Object.freeze([0,1]), amb:Object.freeze([0,1]), music:Object.freeze([0,1]),
  renderScale:Object.freeze([.5,1.5]), brightness:Object.freeze([.7,1.3]), hudScale:Object.freeze([.8,1.3]),
});

// Presets gráficos: solo claves gráficas (no tocan sensibilidad, audio ni teclas). Cada uno pasa normalizeSettings sin cambios.
export const PRESETS = Object.freeze({
  movil: Object.freeze({ quality:'low', shadows:'off', renderScale:.75, aa:false, particles:'low', drawDistance:'near' }),
  equilibrado: Object.freeze({ quality:'med', shadows:'low', renderScale:1, aa:false, particles:'med', drawDistance:'mid' }),
  maximo: Object.freeze({ quality:'high', shadows:'high', renderScale:1, aa:true, particles:'high', drawDistance:'far' }),
});

export function validKey(code) { return typeof code === 'string' && /^(?:Key[A-Z]|Digit[0-9]|Arrow(?:Up|Down|Left|Right)|Shift(?:Left|Right)|Control(?:Left|Right)|Space|Enter|Tab|Backspace|Home|End|PageUp|PageDown|Numpad[0-9])$/.test(code); }

function normalizeBindings(input) {
  const given = input && typeof input === 'object' ? input : {};
  const core = Object.entries(CORE_BINDINGS).map(([action, defaultCode]) => [action, validKey(given[action]) ? given[action] : defaultCode]);
  const out = new Set(core.map(([, code]) => code)).size === core.length ? Object.fromEntries(core) : { ...CORE_BINDINGS };
  const used = new Set(Object.values(out));
  for (const [action, defaultCode] of Object.entries(EXTRA_BINDINGS)) {
    const wanted = [given[action], defaultCode, ...FALLBACK_KEYS].find((code) => validKey(code) && !used.has(code));
    out[action] = wanted;
    used.add(wanted);
  }
  return out;
}

export function normalizeSettings(input) {
  const s = input && typeof input === 'object' ? input : {};
  const d = DEFAULT_SETTINGS;
  const n = (k, min = RANGES[k][0], max = RANGES[k][1]) => Number.isFinite(s[k]) ? Math.min(max, Math.max(min, s[k])) : d[k];
  const oneOf = (k) => OPTIONS[k].includes(s[k]) ? s[k] : d[k];
  const bool = (k) => typeof s[k] === 'boolean' ? s[k] : d[k];
  return {
    sens:n('sens'), fov:n('fov'), vol:n('vol'), sfx:n('sfx'), amb:n('amb'), music:n('music'),
    quality:oneOf('quality'), invert:s.invert === true, adsToggle:s.adsToggle === true,
    shadows:oneOf('shadows'), renderScale:n('renderScale'), aa:bool('aa'), particles:oneOf('particles'), drawDistance:oneOf('drawDistance'), brightness:n('brightness'),
    minimapRotate:bool('minimapRotate'), minimapZoom:oneOf('minimapZoom'), hudScale:n('hudScale'), showFps:bool('showFps'),
    bindings:normalizeBindings(s.bindings),
  };
}
