import { DEFAULT_BINDINGS, normalizeSettings } from '/shared/preferences.js';
// Entrada unificada: teclado/ratón (PC) y controles táctiles (móvil)
export const isTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 1 || matchMedia('(pointer: coarse)').matches;

export const I = {
  mx: 0, my: 0,               // movimiento (-1..1)
  lookDX: 0, lookDY: 0,       // acumulado de vista (px)
  fire: false, ads: false, sprint: false, crouch: false,
  pressed: new Set(),         // acciones de un solo toque este frame
  scoreboard: false,
  locked: false,
  touchLookScale: 1,
};
const keys = new Set();
let bindings = DEFAULT_BINDINGS;
// Teclas configurables: TODAS las acciones (mantener: forward/back/left/right/sprint/scoreboard; un toque: el resto, vía
// consume(accion)) salen de este mapa. Se normaliza (acciones nuevas ausentes en ajustes antiguos reciben su tecla por
// defecto sin duplicar; un mapa no válido vuelve a los valores por defecto). Las teclas no asignadas (p. ej. Escape,
// que gestiona el navegador al soltar el puntero) no pasan por aquí.
export function setBindings(value) {
  bindings = normalizeSettings({ bindings: value }).bindings;
  keys.clear(); I.mx = I.my = 0; I.scoreboard = I.sprint = false;
}
export const getBindings = () => bindings;
// Acción de un toque que dispara la rueda del ratón (solo PC con puntero bloqueado). Lista cerrada por seguridad.
const WHEEL_ACTIONS = new Set(['swap', 'minimapZoom', 'none']);
let wheelAction = 'swap';
export function setWheelAction(act) { wheelAction = WHEEL_ACTIONS.has(act) ? act : 'swap'; }
let adsToggleMode = false;
export function setAdsToggle(v) { adsToggleMode = v; }

export function consume(act) { if (I.pressed.has(act)) { I.pressed.delete(act); return true; } return false; }
export function endFrame() { I.lookDX = 0; I.lookDY = 0; I.pressed.clear(); }

let enabled = false;
export function setEnabled(v) { enabled = v; if (!v) { I.fire = false; I.mx = 0; I.my = 0; keys.clear(); I.scoreboard = I.sprint = false; } }

export function initInput(canvas, handlers) {
  // ---------------------------------------- PC
  window.addEventListener('keydown', (e) => {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
    if (!enabled) return;
    const action = Object.keys(bindings).find((key) => bindings[key] === e.code);
    if (!action || e.ctrlKey && !e.code.startsWith('Control') || e.altKey || e.metaKey) return;
    e.preventDefault();
    if (e.repeat) return;
    keys.add(e.code);
    if (action === 'scoreboard') I.scoreboard = true;
    else I.pressed.add(action);
    updKeys();
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === bindings.scoreboard) I.scoreboard = false;
    keys.delete(e.code); updKeys();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { keys.clear(); updKeys(); I.fire = I.scoreboard = false; } });
  function updKeys() {
    const down = (action) => Number(keys.has(bindings[action]));
    I.mx = down('right') - down('left');
    I.my = down('forward') - down('back');
    I.sprint = Boolean(down('sprint'));
  }
  canvas.addEventListener('mousedown', (e) => {
    if (isTouch) return;
    if (!I.locked) { handlers.requestLock(); return; }
    if (!enabled) return;
    if (e.button === 0) I.fire = true;
    if (e.button === 2) { if (adsToggleMode) I.ads = !I.ads; else I.ads = true; }
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) I.fire = false;
    if (e.button === 2 && !adsToggleMode) I.ads = false;
  });
  window.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('mousemove', (e) => {
    if (!I.locked || !enabled) return;
    I.lookDX += e.movementX; I.lookDY += e.movementY;
  });
  window.addEventListener('wheel', () => { if (enabled && I.locked && wheelAction !== 'none') I.pressed.add(wheelAction); }, { passive: true });
  document.addEventListener('pointerlockchange', () => {
    I.locked = document.pointerLockElement === canvas;
    if (!I.locked) { I.fire = false; if (!adsToggleMode) I.ads = false; handlers.onUnlock && handlers.onUnlock(); }
  });
  window.addEventListener('blur', () => { keys.clear(); updKeys(); I.fire = I.scoreboard = false; });

  if (isTouch) initTouch(handlers);
}

// ---------------------------------------- Táctil
function initTouch(handlers) {
  document.body.classList.add('touch');
  const layer = document.getElementById('touch');
  const base = document.getElementById('stickBase');
  const knob = document.getElementById('stickKnob');
  const roles = new Map();
  const R = 60;
  let stickId = null, sx = 0, sy = 0;
  const homeLeft = 40, homeBottom = 40;

  const setStick = (cx, cy) => {
    base.style.left = (cx - 65) + 'px';
    base.style.bottom = (innerHeight - cy - 65) + 'px';
  };
  const resetStick = () => {
    base.style.left = homeLeft + 'px'; base.style.bottom = homeBottom + 'px';
    knob.style.transform = ''; I.mx = 0; I.my = 0; I.sprint = false; stickId = null;
  };

  layer.addEventListener('touchstart', (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.clientX < innerWidth * 0.4 && stickId === null) {
        stickId = t.identifier; sx = t.clientX; sy = t.clientY; setStick(sx, sy);
        roles.set(t.identifier, { role: 'move' });
      } else {
        roles.set(t.identifier, { role: 'look', x: t.clientX, y: t.clientY });
      }
    }
  }, { passive: false });

  for (const el of layer.querySelectorAll('.tb')) {
    const act = el.dataset.act;
    el.addEventListener('touchstart', (e) => {
      e.preventDefault(); e.stopPropagation();
      if (!enabled && act !== 'pause' && act !== 'score') return;
      for (const t of e.changedTouches) {
        roles.set(t.identifier, { role: 'btn', act, el, look: act === 'fire' || act === 'ads', x: t.clientX, y: t.clientY });
      }
      el.classList.add('on');
      if (act === 'fire') I.fire = true;
      else if (act === 'ads') I.ads = !I.ads;
      else if (act === 'score') I.scoreboard = !I.scoreboard;
      else if (act === 'pause') handlers.onPause && handlers.onPause();
      else I.pressed.add(act);
    }, { passive: false });
  }

  window.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      const r = roles.get(t.identifier);
      if (!r) continue;
      if (r.role === 'move') {
        let dx = t.clientX - sx, dy = t.clientY - sy;
        const d = Math.hypot(dx, dy);
        const k = d > R ? R / d : 1;
        knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
        I.mx = Math.max(-1, Math.min(1, dx / R));
        I.my = Math.max(-1, Math.min(1, -dy / R));
        I.sprint = d > R * 1.25 && -dy > Math.abs(dx);
      } else if (r.role === 'look' || r.look) {
        if (enabled) { I.lookDX += (t.clientX - r.x) * I.touchLookScale; I.lookDY += (t.clientY - r.y) * I.touchLookScale; }
        r.x = t.clientX; r.y = t.clientY;
      }
    }
    if (e.cancelable) e.preventDefault();
  }, { passive: false });

  const end = (e) => {
    for (const t of e.changedTouches) {
      const r = roles.get(t.identifier);
      if (!r) continue;
      roles.delete(t.identifier);
      if (r.role === 'move') resetStick();
      if (r.role === 'btn') {
        if (r.act === 'fire') {
          const still = [...roles.values()].some((o) => o.act === 'fire');
          if (!still) I.fire = false;
        }
        if (r.act !== 'ads') r.el.classList.remove('on');
      }
    }
  };
  window.addEventListener('touchend', end);
  window.addEventListener('touchcancel', end);
}

export function syncAdsButton() {
  const el = document.getElementById('tbAds');
  if (el) el.classList.toggle('on', I.ads);
}
