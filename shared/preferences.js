export const DEFAULT_BINDINGS = Object.freeze({ forward:'KeyW', back:'KeyS', left:'KeyA', right:'KeyD', sprint:'ShiftLeft', jump:'Space', crouch:'KeyC', reload:'KeyR', swap:'KeyQ', primary:'Digit1', secondary:'Digit2', gadgetWeapon:'Digit3', gadget:'KeyF', grenade:'KeyG', use:'KeyE', seat:'KeyX', chat:'Enter', thirdperson:'KeyV', scoreboard:'Tab' });
export const BINDING_LABELS = Object.freeze({ forward:'Avanzar', back:'Retroceder', left:'Izquierda', right:'Derecha', sprint:'Correr', jump:'Saltar', crouch:'Agacharse', reload:'Recargar', swap:'Cambiar arma', primary:'Arma principal', secondary:'Arma secundaria', gadgetWeapon:'Arma de clase', gadget:'Usar equipo', grenade:'Granada', use:'Interactuar', seat:'Cambiar asiento', chat:'Chat', thirdperson:'Cambiar cámara', scoreboard:'Marcador' });
export const DEFAULT_SETTINGS = Object.freeze({ sens:1, fov:78, vol:.7, quality:'med', invert:false, adsToggle:false, sfx:1, amb:.7, music:.5, bindings:DEFAULT_BINDINGS });
export function validKey(code) { return typeof code === 'string' && /^(?:Key[A-Z]|Digit[0-9]|Arrow(?:Up|Down|Left|Right)|Shift(?:Left|Right)|Control(?:Left|Right)|Space|Enter|Tab|Backspace|Home|End|PageUp|PageDown|Numpad[0-9])$/.test(code); }
export function normalizeSettings(input) {
  const s = input && typeof input === 'object' ? input : {};
  const n = (k,min,max) => Number.isFinite(s[k]) ? Math.min(max,Math.max(min,s[k])) : DEFAULT_SETTINGS[k];
  const proposed = Object.entries(DEFAULT_BINDINGS).map(([action, defaultCode]) => [action, validKey(s.bindings?.[action]) ? s.bindings[action] : defaultCode]);
  const bindings = new Set(proposed.map(([, code]) => code)).size === proposed.length ? Object.fromEntries(proposed) : {...DEFAULT_BINDINGS};
  return {sens:n('sens',.2,3), fov:n('fov',60,100), vol:n('vol',0,1), sfx:n('sfx',0,1), amb:n('amb',0,1), music:n('music',0,1), quality:['low','med','high'].includes(s.quality) ? s.quality : 'med', invert:s.invert === true, adsToggle:s.adsToggle === true, bindings};
}
