// Clases / personalizar (estilo Battlefield): arma, secundaria, mira, cañón y empuñadura con estadísticas y candados.
import { api, session, store, esc, icon, stateBlock, retryBtn, toast, sfx, $, $$ } from './lib.js';
import { WEAPONS, SIGHTS, BARRELS, GRIPS, CLASSES, SECONDARIES, GADGETS, validLoadout, attachMods } from '/shared/weapons.js';
import { unlockedForLevel, unlockLevel, restrictLoadout, sightAllowed, unlocksAtLevel } from '/shared/progression.js';

const SAVE_KEY = 'ldf_loadout';            // mismo formato que public/js/hud.js
const SHORT = { recon: 'Recon.' };
const KIND_LABEL = { weapon: 'Arma', sight: 'Mira', barrel: 'Cañón', grip: 'Empuñadura', vehicle: 'Vehículo' };
const KIND_ICON = { weapon: 'crosshair', sight: 'crosshair', barrel: 'bolt', grip: 'bolt', vehicle: 'servers' };

// ---------------------------------------------------------------- silueta del arma (SVG simple)
const SHAPES = {
  ar:      { body: [40, 40, 120, 14], barrel: [160, 44, 44, 5], stock: [10, 42, 32, 16], mag: [96, 54, 16, 24, 8], grip: [66, 54, 12, 18], top: [70, 34, 56, 6] },
  carbine: { body: [48, 40, 104, 14], barrel: [152, 44, 36, 5], stock: [18, 42, 32, 14], mag: [92, 54, 14, 22, 6], grip: [64, 54, 12, 18], top: [70, 34, 48, 6] },
  smg:     { body: [56, 40, 88, 15], barrel: [144, 44, 26, 6], stock: [30, 44, 28, 8], mag: [96, 55, 12, 30, 0], grip: [70, 55, 12, 18], top: [76, 34, 40, 6] },
  lmg:     { body: [38, 38, 130, 18], barrel: [168, 44, 44, 6], stock: [8, 40, 32, 20], mag: [86, 56, 40, 24, 10], grip: [62, 56, 12, 18], top: [60, 30, 70, 8] },
  shotgun: { body: [48, 40, 110, 12], barrel: [158, 42, 48, 8], stock: [12, 42, 38, 16], mag: [100, 52, 52, 8, 4], grip: [70, 52, 12, 18], top: [80, 34, 30, 5] },
  dmr:     { body: [44, 40, 124, 13], barrel: [168, 44, 50, 5], stock: [8, 42, 38, 18], mag: [92, 53, 14, 20, 4], grip: [66, 53, 12, 18], top: [66, 30, 62, 9] },
  sniper:  { body: [48, 41, 112, 11], barrel: [160, 44, 62, 4], stock: [4, 40, 46, 20], mag: [94, 52, 12, 14, 4], grip: [68, 52, 12, 18], top: [68, 28, 64, 11] },
  pistol:  { body: [70, 38, 70, 14], barrel: [140, 40, 10, 8], stock: null, mag: [80, 52, 22, 28, 4], grip: [84, 52, 20, 30], top: [100, 34, 26, 4] },
  revolver:{ body: [70, 38, 76, 14], barrel: [146, 42, 38, 8], stock: null, mag: [90, 36, 24, 20, 10], grip: [76, 52, 20, 30], top: [100, 32, 22, 4] },
  rpg:     { body: [20, 40, 170, 16], barrel: [190, 38, 22, 20], stock: null, mag: null, grip: [90, 56, 12, 20], top: [80, 32, 50, 6] },
};
function weaponArt(model, wood) {
  const s = SHAPES[model] || SHAPES.ar;
  const r = (a, rx = 3, fill) => a ? `<rect x="${a[0]}" y="${a[1]}" width="${a[2]}" height="${a[3]}" rx="${a[4] ?? rx}" ${fill ? `fill="${fill}"` : ''}/>` : '';
  const woodC = wood ? '#a4703c' : null;
  return `<svg viewBox="0 0 220 90" role="img" aria-hidden="true" focusable="false">
    ${r(s.stock, 4, woodC)}${r(s.mag, 3, '#cfd6dc')}${r(s.grip, 3, woodC)}${r(s.body, 3)}${r(s.barrel, 2)}${r(s.top, 2, '#aeb9c2')}
  </svg>`;
}

// ---------------------------------------------------------------- estadísticas (misma derivación que el menú de despliegue del juego)
function statsOf(wid, lo) {
  const W = WEAPONS[wid];
  const m = attachMods(lo);
  const dmg = W.dmg ? W.dmg * (W.pellets || 1) * m.dmgMult : 0;
  const range = (W.r1 || 0) * m.rangeMult;
  const recoil = W.recoil * m.recoilMult;
  return [
    { k: 'Daño', v: dmg / 100, t: W.dmg ? `${Math.round(dmg)}${W.pellets ? ` <small>×${W.pellets}</small>` : ''}` : '—' },
    { k: 'Cadencia', v: W.rpm / 900, t: `${W.rpm} <small>dpm</small>` },
    { k: 'Alcance', v: range / 220, t: W.r1 ? `${Math.round(range)} <small>m</small>` : '—' },
    { k: 'Control', v: 1 - recoil / 4, t: `${Math.round(Math.max(0, 1 - recoil / 4) * 100)}<small> %</small>` },
    { k: 'Movilidad', v: (W.speed - 0.85) / 0.25, t: `${Math.round(W.speed * 100)}<small> %</small>` },
  ];
}

export async function mount(root, { signal }) {
  const level = session.me ? session.me.level : 1;
  const account = !!session.me;
  const unlocked = unlockedForLevel(level);

  root.innerHTML = `<header class="ph"><div><span class="eyebrow">Equipamiento</span><h1>Clases</h1><p class="lead">Personaliza el kit de cada clase. Lo que elijas aquí se aplica al entrar en una partida.</p></div></header>
    <div id="clsBox">${'<div class="skel" style="height:360px"></div>'}</div>`;
  const boxEl = $('#clsBox', root);

  // ---- estado: mismo formato que el juego
  const local = store.json(SAVE_KEY, {});
  const sel = { ...local };
  if (!CLASSES[sel.cls]) sel.cls = 'assault';
  if (!sel.byClass || typeof sel.byClass !== 'object') sel.byClass = {};
  if (!SECONDARIES.includes(sel.sec)) sel.sec = SECONDARIES[0];
  if (!sel.sp) sel.sp = 'base';

  // carga previa desde la cuenta
  let loadErr = null;
  if (account) {
    try {
      const remote = await api('/api/loadouts', { signal });
      for (const [cls, lo] of Object.entries(remote || {})) {
        if (!CLASSES[cls] || !lo) continue;
        sel.byClass[cls] = { pri: lo.pri, sight: lo.sight, barrel: lo.barrel, grip: lo.grip };
        if (cls === sel.cls) sel.sec = lo.sec;
      }
    } catch (e) { if (e.name === 'AbortError') return; loadErr = e; }
  }
  const lo = (cls) => {
    const c = sel.byClass[cls] || {};
    return { cls, pri: c.pri, sec: sel.sec, sight: c.sight, barrel: c.barrel, grip: c.grip };
  };
  // normaliza todo contra lo desbloqueado
  const normalize = () => {
    for (const cls of Object.keys(CLASSES)) {
      const r = restrictLoadout(unlocked, lo(cls));
      if (!r) continue;
      sel.byClass[cls] = { pri: r.pri, sight: r.sight, barrel: r.barrel, grip: r.grip };
      if (cls === sel.cls) sel.sec = r.sec;
    }
  };
  normalize();
  const snapshot = () => JSON.stringify([sel.sec, sel.byClass]);
  let saved = snapshot();
  const dirtyClasses = new Set();
  let status = { kind: 'idle', msg: '' };
  let focusId = null;

  const cur = () => lo(sel.cls);
  const change = (patch) => {
    const c = sel.byClass[sel.cls] = { ...sel.byClass[sel.cls] };
    if ('sec' in patch) sel.sec = patch.sec;
    for (const k of ['pri', 'sight', 'barrel', 'grip']) if (k in patch) c[k] = patch[k];
    const r = restrictLoadout(unlocked, cur());
    if (r) { sel.byClass[sel.cls] = { pri: r.pri, sight: r.sight, barrel: r.barrel, grip: r.grip }; sel.sec = r.sec; }
    dirtyClasses.add(sel.cls);
    status = { kind: 'dirty', msg: 'Cambios sin guardar' };
  };

  const lockTag = (kind, id) => `<span class="lock-tag">${icon('lock')}Nivel ${unlockLevel(kind, id)}</span>`;
  function radio({ name, value, checked, locked, kind, label, sub, cls = '', title }) {
    const id = `${name}-${value}`;
    return `<label class="opt ${cls} ${locked ? 'locked' : ''}" ${locked ? `data-lock-name="${esc(title || value)}" data-lock-lv="${unlockLevel(kind, value)}"` : ''}>
      <input type="radio" name="${name}" id="${id}" value="${esc(value)}" ${checked ? 'checked' : ''} ${locked ? 'disabled' : ''}>
      <span class="opt-b">${label}${sub || ''}</span></label>`;
  }

  function draw() {
    const L = cur(), W = WEAPONS[L.pri], C = CLASSES[sel.cls];
    const dirty = snapshot() !== saved;
    const stats = statsOf(L.pri, L);
    boxEl.innerHTML = `
    ${loadErr ? `<div class="form-error" role="alert" style="margin-bottom:14px">${icon('alert')}<span>No se pudieron cargar tus clases guardadas (${esc(loadErr.message)}). Se usa el equipamiento de este dispositivo.</span></div>` : ''}
    ${!account ? `<div class="guest-banner"><div><b>Kit inicial (invitado)</b><p class="hint">Con una cuenta desbloqueas más armas, miras y accesorios al subir de nivel, y se guardan en tu cuenta.</p></div><a class="btn btn-outline" href="#/login" id="toLogin">Crear cuenta</a></div>` : ''}
    <fieldset style="border:0;padding:0;margin:0"><legend class="sr">Clase</legend>
    <div class="cls-tabs">${Object.entries(CLASSES).map(([id, c]) => radio({
      name: 'cls', value: id, checked: sel.cls === id, cls: 'cls-opt', locked: false,
      label: `<span class="cls-glyph" aria-hidden="true">${c.icon}</span><span class="cls-nm"><span class="full">${esc(c.name)}</span><span class="short" aria-hidden="true">${esc(SHORT[id] || c.name)}</span></span>`,
    })).join('')}</div></fieldset>
    <div class="cls-layout">
      <div class="cls-col-sticky">
        <section class="card wpn-hero" aria-labelledby="wName" aria-live="polite">
          <div class="wpn-art">${weaponArt(W.model, W.wood)}</div>
          <div><div class="wpn-type">${esc(W.type)}</div><h2 class="wpn-name" id="wName">${esc(W.name)}</h2></div>
          <div class="sbars">${stats.map((s) => `<div class="sbar"><span>${s.k}</span><div class="sbar-t" role="img" aria-label="${s.k}: ${Math.round(Math.max(0, Math.min(1, s.v)) * 100)} %"><i style="width:${Math.max(4, Math.min(100, s.v * 100))}%"></i></div><span class="sbar-v">${s.t}</span></div>`).join('')}</div>
          <p class="cls-desc"><b>${esc(C.name)}.</b> ${esc(C.desc)}</p>
          <div class="tags"><span class="tag tag-acc gadget">${icon('bolt')}Gadget: ${esc(GADGETS[C.gadget].name)}</span><span class="tag">Cargador ${W.mag}</span><span class="tag">Recarga ${W.reload}s</span></div>
        </section>
      </div>
      <div class="grid">
        <section class="card" aria-labelledby="priH"><h2 class="card-t" id="priH" style="margin-bottom:12px">${icon('crosshair')}Arma principal</h2>
          <fieldset style="border:0;padding:0;margin:0"><legend class="sr">Arma principal</legend><div class="pri-list">${C.primaries.map((wid) => {
            const w = WEAPONS[wid], lk = !unlocked.weapons.has(wid);
            return radio({ name: 'pri', value: wid, checked: L.pri === wid, locked: lk, kind: 'weapon', cls: 'pri-opt', title: w.name,
              label: `<span class="nm">${esc(w.name)}${lk ? lockTag('weapon', wid) : ''}</span>`, sub: `<span class="ty">${esc(w.type)} · ${w.rpm} dpm · cargador ${w.mag}</span>` });
          }).join('')}</div></fieldset>
          <div class="att-group"><span class="lbl">Arma secundaria</span><fieldset style="border:0;padding:0;margin:0"><legend class="sr">Arma secundaria</legend><div class="att-opts">${SECONDARIES.map((wid) => {
            const lk = !unlocked.weapons.has(wid);
            return radio({ name: 'sec', value: wid, checked: L.sec === wid, locked: lk, kind: 'weapon', cls: 'att-opt', title: WEAPONS[wid].name, label: `${esc(WEAPONS[wid].name)}${lk ? lockTag('weapon', wid) : ''}` });
          }).join('')}</div></fieldset></div>
        </section>
        <section class="card" aria-labelledby="attH"><h2 class="card-t" id="attH" style="margin-bottom:4px">${icon('settings')}Accesorios</h2>
          <div class="att-group"><span class="lbl">Mira</span><fieldset style="border:0;padding:0;margin:0"><legend class="sr">Mira</legend><div class="att-opts">${W.sights.map((sid) => {
            const lk = !sightAllowed(unlocked, L.pri, sid);
            return radio({ name: 'sight', value: sid, checked: L.sight === sid, locked: lk, kind: 'sight', cls: 'att-opt', title: SIGHTS[sid].name, label: `${esc(SIGHTS[sid].name)}${lk ? lockTag('sight', sid) : ''}` });
          }).join('')}</div></fieldset></div>
          ${W.noAttach ? `<p class="hint" style="margin-top:14px">Esta arma no admite cañón ni empuñadura.</p>` : `
          <div class="att-group"><span class="lbl">Cañón</span><fieldset style="border:0;padding:0;margin:0"><legend class="sr">Cañón</legend><div class="att-opts">${Object.entries(BARRELS).map(([k, v]) => {
            const lk = !unlocked.barrels.has(k);
            return radio({ name: 'barrel', value: k, checked: L.barrel === k, locked: lk, kind: 'barrel', cls: 'att-opt', title: v.name, label: `${esc(v.name)}${lk ? lockTag('barrel', k) : ''}` });
          }).join('')}</div></fieldset></div>
          <div class="att-group"><span class="lbl">Empuñadura</span><fieldset style="border:0;padding:0;margin:0"><legend class="sr">Empuñadura</legend><div class="att-opts">${Object.entries(GRIPS).map(([k, v]) => {
            const lk = !unlocked.grips.has(k);
            return radio({ name: 'grip', value: k, checked: L.grip === k, locked: lk, kind: 'grip', cls: 'att-opt', title: v.name, label: `${esc(v.name)}${lk ? lockTag('grip', k) : ''}` });
          }).join('')}</div></fieldset></div>`}
        </section>
        <section class="card" aria-labelledby="nuH"><h2 class="card-t" id="nuH" style="margin-bottom:12px">${icon('trophy')}Próximos desbloqueos</h2>${nextUnlocks()}</section>
      </div>
    </div>
    <div class="savebar" role="group" aria-label="Guardar equipamiento">
      <div class="st ${dirty ? 'dirty' : status.kind === 'ok' ? 'ok' : ''}" role="status" aria-live="polite">${icon(dirty ? 'alert' : 'check')}<span>${esc(dirty ? 'Cambios sin guardar' : status.kind === 'ok' ? 'Guardado' : 'Al día')}</span></div>
      <div class="ph-actions"><button type="button" class="btn btn-outline" id="reset" ${dirty ? '' : 'disabled'}>Descartar</button>
      <button type="button" class="btn btn-primary" id="save" ${dirty ? '' : 'disabled'}><span class="spin" aria-hidden="true"></span><span class="lbl-t">Guardar</span></button></div>
    </div>`;
    if (focusId) { document.getElementById(focusId)?.focus({ preventScroll: true }); }
    wire();
  }

  function nextUnlocks() {
    if (!account) return `<p class="mini-state">Inicia sesión para ver qué desbloquearás al subir de nivel.</p>`;
    const list = session.me.next_unlocks?.length ? session.me.next_unlocks : [];
    if (!list.length) return `<p class="mini-state">${level >= 100 ? '¡Lo tienes todo desbloqueado!' : `Nada nuevo en el nivel ${level + 1}. Sigue subiendo.`}</p>`;
    return `<p class="hint" style="margin-bottom:10px">Al llegar al nivel ${level + 1}:</p><ul class="unlock-list">${list.map((u) =>
      `<li>${icon(KIND_ICON[u.kind] || 'lock')}<span><b>${esc(u.name)}</b></span><small>${KIND_LABEL[u.kind] || u.kind} · Nivel ${u.level}</small></li>`).join('')}</ul>`;
  }

  function wire() {
    $('#toLogin', boxEl)?.addEventListener('click', (e) => { e.preventDefault(); session.clear(); location.hash = '#/login'; });
    for (const inp of $$('input[type=radio]', boxEl)) {
      inp.addEventListener('change', () => {
        focusId = inp.id; sfx.play('tick');
        const v = inp.value;
        if (inp.name === 'cls') { sel.cls = v; status = { kind: 'idle', msg: '' }; }
        else change({ [inp.name]: v });
        draw();
      });
    }
    for (const lab of $$('label.locked', boxEl)) {
      lab.addEventListener('click', () => {
        const name = lab.dataset.lockName, lv = lab.dataset.lockLv;
        sfx.play('err');
        toast(`${name} se desbloquea en el nivel ${lv}${account ? '' : '. Crea una cuenta para progresar'}.`, 'error');
        lab.animate?.([{ transform: 'translateX(-3px)' }, { transform: 'translateX(3px)' }, { transform: 'none' }], { duration: 160 });
      });
    }
    $('#reset', boxEl).addEventListener('click', () => {
      const [s, b] = JSON.parse(saved); sel.sec = s; sel.byClass = b; dirtyClasses.clear(); status = { kind: 'idle', msg: '' }; draw();
    });
    $('#save', boxEl).addEventListener('click', save);
  }

  async function save() {
    const btn = $('#save', boxEl);
    btn.classList.add('is-loading'); btn.disabled = true; btn.querySelector('.lbl-t').textContent = 'Guardando…';
    normalize();
    // 1) localStorage en el formato del juego
    const out = { ...local, cls: sel.cls, byClass: sel.byClass, sec: sel.sec, sp: sel.sp };
    const okLocal = store.set(SAVE_KEY, JSON.stringify(out));
    // 2) cuenta
    let remoteFail = null;
    if (account) {
      const toSave = dirtyClasses.size ? [...dirtyClasses] : [sel.cls];
      for (const cls of toSave) {
        try { await api(`/api/loadouts/${encodeURIComponent(cls)}`, { method: 'PUT', body: lo(cls), signal }); dirtyClasses.delete(cls); }
        catch (e) { if (e.name === 'AbortError') return; remoteFail = e; break; }
      }
    } else dirtyClasses.clear();
    if (remoteFail) {
      status = { kind: 'dirty', msg: '' };
      toast(`${okLocal ? 'Guardado en este dispositivo, pero ' : ''}no se pudo guardar en tu cuenta: ${remoteFail.message}`, 'error');
      saved = snapshot(); dirtyClasses.size || dirtyClasses.add(sel.cls);
      status = { kind: 'dirty', msg: 'Guardado solo en este dispositivo · reintenta para sincronizar' };
      saved = '';   // mantiene el botón activo para reintentar
      sfx.play('err');
    } else {
      saved = snapshot(); status = { kind: 'ok', msg: '' };
      toast(account ? 'Equipamiento guardado en tu cuenta' : 'Equipamiento guardado en este dispositivo', 'ok'); sfx.play('ok');
    }
    draw();
  }

  draw();
  return () => {};
}
