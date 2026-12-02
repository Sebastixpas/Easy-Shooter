// Intro cinemática: precarga /api/health y los módulos de la app con barra de progreso real.
import { sstore, appSettings, wait, icon } from './lib.js';

const PRELOAD = [
  '/shared/weapons.js', '/shared/progression.js', '/shared/maps.js', '/shared/modes.js',
  './auth.js', './home.js', './servers.js', './classes.js', './settings.js', './profile.js',
];
const LOGO = 'EASY-SHOOTER';

export async function mount(root, { navigate }) {
  const reduce = appSettings.get().reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
  const letters = [...LOGO].map((c, i) => `<span class="${c === '-' ? 'dash' : ''}" style="--i:${i}">${c}</span>`).join('');
  const parts = Array.from({ length: 16 }, (_, i) => {
    const r = (n) => ((i * 9301 + n * 49297) % 233280) / 233280;
    return `<i style="--x:${(r(1) * 100).toFixed(1)}%;--s:${(2 + r(2) * 3).toFixed(1)}px;--d:${(6 + r(3) * 7).toFixed(1)}s;--dl:${(r(4) * -9).toFixed(1)}s;--dx:${((r(5) - .5) * 80).toFixed(0)}px"></i>`;
  }).join('');
  root.innerHTML = `
  <section class="intro" id="introRoot" aria-label="Introducción de EASY-SHOOTER">
    <div class="intro-lines"></div><div class="intro-vignette"></div>
    <div class="parts" aria-hidden="true">${parts}</div>
    <button type="button" class="btn btn-outline intro-skip" id="introSkip">Saltar</button>
    <div class="intro-stage">
      <svg class="intro-reticle" viewBox="0 0 200 200" aria-hidden="true" focusable="false">
        <circle class="ring ring-o" cx="100" cy="100" r="92"/>
        <circle class="ring ring-m" cx="100" cy="100" r="70"/>
        <g class="tick"><line class="t-n" x1="100" y1="6" x2="100" y2="58"/><line class="t-s" x1="100" y1="142" x2="100" y2="194"/><line class="t-w" x1="6" y1="100" x2="58" y2="100"/><line class="t-e" x1="142" y1="100" x2="194" y2="100"/></g>
        <circle class="flash" cx="100" cy="100" r="30"/>
        <circle class="dot" cx="100" cy="100" r="9"/>
      </svg>
      <h1 class="intro-logo" aria-label="EASY-SHOOTER">${letters}</h1>
      <p class="intro-tag">Shooter multijugador</p>
      <div class="intro-load">
        <div class="intro-bar" role="progressbar" aria-label="Cargando" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" id="introBarWrap"><i id="introBar"></i></div>
        <div class="intro-status" id="introStatus" role="status" aria-live="polite">Conectando…</div>
      </div>
      <div class="intro-err" id="introErr" hidden></div>
    </div>
    <p class="intro-hint">Toca, pulsa una tecla o usa «Saltar» para continuar</p>
  </section>`;
  const el = root.querySelector('#introRoot');
  const bar = root.querySelector('#introBar');
  const wrap = root.querySelector('#introBarWrap');
  const status = root.querySelector('#introStatus');
  const errBox = root.querySelector('#introErr');
  let done = false, gone = false;
  const total = PRELOAD.length + 1;
  let step = 0;
  const setProg = (txt) => {
    const p = Math.round((step / total) * 100);
    bar.style.width = p + '%'; wrap.setAttribute('aria-valuenow', String(p));
    if (txt) status.textContent = txt;
  };

  const leave = async () => {
    if (gone) return; gone = true;
    sstore.set('es_app_intro', '1');
    cleanupListeners();
    if (!reduce) { el.classList.add('leaving'); await wait(380); }
    navigate('', { replace: true });
  };
  const onKey = (e) => { if (e.key === 'Tab' || e.key === 'Shift') return; e.preventDefault?.(); leave(); };
  const onClick = () => leave();
  const cleanupListeners = () => { window.removeEventListener('keydown', onKey); el.removeEventListener('click', onClick); };
  window.addEventListener('keydown', onKey);
  el.addEventListener('click', onClick);
  root.querySelector('#introSkip').focus({ preventScroll: true });

  async function preload() {
    errBox.hidden = true; step = 0; setProg('Conectando con el servidor…');
    let healthOk = true;
    try {
      const r = await fetch('/api/health', { cache: 'no-store' });
      if (!r.ok) throw new Error('health ' + r.status);
      await r.json();
    } catch { healthOk = false; }
    step++; setProg(healthOk ? 'Cargando módulos…' : 'Cargando módulos…');
    await Promise.all(PRELOAD.map((m) => import(m).catch(() => null).then(() => { step++; setProg(); })));
    if (gone) return;
    if (!healthOk) {
      status.textContent = 'No se pudo contactar con el servidor.';
      errBox.hidden = false;
      errBox.innerHTML = `<button type="button" class="btn btn-outline" id="introRetry">${icon('refresh')}Reintentar</button><button type="button" class="btn btn-primary" id="introGo">Continuar</button>`;
      const retry = errBox.querySelector('#introRetry');
      retry.addEventListener('click', (e) => { e.stopPropagation(); preload(); });
      errBox.querySelector('#introGo').addEventListener('click', (e) => { e.stopPropagation(); leave(); });
      retry.focus();
      window.removeEventListener('keydown', onKey);   // evita saltarse el error con una tecla
      return;
    }
    step = total; setProg('¡Listo!');
    done = true;
    await wait(reduce ? 500 : 2300);   // deja ver la animación del logo
    if (!gone) leave();
  }
  preload();
  return () => { gone = true; cleanupListeners(); };
}
