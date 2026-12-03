// WARPATH · Servidores: lista en vivo (refresco 8 s), filtros por modo, orden, inicio rápido, mapas y modos.
import { api, session, esc, icon, stateBlock, retryBtn, joinServer, bestServer, isFull, $, $$, toast, sfx } from './lib.js';
import { MAPS, MAP_ORDER } from '/shared/maps.js';
import { MODES, MODE_ORDER } from '/shared/modes.js';

const css = (n) => '#' + Number(n).toString(16).padStart(6, '0');
const REFRESH = 8000;

export async function mount(root, { signal }) {
  let list = null, error = null, loading = true, filter = 'all', sort = 'players', lastOk = 0, stale = false;
  let timer = null, busy = false;

  root.innerHTML = `
  <header class="ph"><div><span class="eyebrow">En vivo</span><h1>Servidores</h1><p class="lead">Elige una sala y entra a la partida. Se actualiza automáticamente.</p></div>
    <div class="ph-actions"><span class="live-note" id="live"><i></i><span>Actualizando…</span></span>
    <button type="button" class="btn btn-outline" id="refresh" aria-label="Actualizar lista">${icon('refresh')}</button>
    <button type="button" class="btn btn-primary" id="quick">${icon('bolt')}Inicio rápido</button></div></header>
  <div class="stat-grid srv-sum" aria-label="Resumen en vivo">
    <div class="stat"><b id="sumOnline">–</b><span>Jugadores</span></div>
    <div class="stat"><b id="sumServers">–</b><span>Servidores</span></div>
    <div class="stat"><b id="sumFree">–</b><span>Plazas libres</span></div>
  </div>
  <div class="srv-tools">
    <div class="chips" role="group" aria-label="Filtrar por modo" id="chips"></div>
    <div class="srv-sort"><label class="lbl" for="sort">Ordenar por</label>
      <select class="input" id="sort"><option value="players">Más jugadores</option><option value="free">Más plazas libres</option><option value="name">Nombre</option></select></div>
  </div>
  <div id="srvBox" aria-live="polite" aria-busy="true"></div>
  <div class="sec-h"><h2>Mapas</h2><span class="hint">Rotan automáticamente en cada ronda</span></div>
  <div class="maps" id="maps"></div>
  <div class="sec-h"><h2>Modos de juego</h2></div>
  <div class="modes" id="modes"></div>`;

  // mapas y modos (informativo)
  $('#maps', root).innerHTML = MAP_ORDER.map((id) => {
    const m = MAPS[id], t = m.theme;
    return `<article class="card map"><div class="map-art" style="--sky:${css(t.sky)};--g1:${css(t.grassA)};--g2:${css(t.grassB)}" aria-hidden="true"></div>
      <div class="map-b"><h3>${esc(m.name)}</h3><p>${esc(m.desc)}</p></div></article>`;
  }).join('');
  $('#modes', root).innerHTML = MODE_ORDER.map((id) => {
    const m = MODES[id];
    return `<article class="card mode"><h3>${icon(m.flags ? 'flag' : 'crosshair')}${esc(m.name)}</h3><p>${esc(m.desc)}</p>
      <div class="tags"><span class="tag">${m.tickets} tickets</span><span class="tag">hasta ${m.maxHumans} jugadores</span>${m.vehicles !== 'none' ? `<span class="tag tag-acc">${m.vehicles === 'heavy' ? 'Vehículos pesados' : 'Vehículos ligeros'}</span>` : ''}</div></article>`;
  }).join('');

  const chips = $('#chips', root);
  chips.innerHTML = [['all', 'Todos'], ...MODE_ORDER.map((id) => [id, MODES[id].name])].map(([id, n]) =>
    `<button type="button" class="chip" data-f="${id}" aria-pressed="${id === filter}">${esc(n)}</button>`).join('');
  chips.addEventListener('click', (e) => {
    const b = e.target.closest('[data-f]'); if (!b) return;
    filter = b.dataset.f; $$('.chip', chips).forEach((c) => c.setAttribute('aria-pressed', c.dataset.f === filter)); draw();
  });
  $('#sort', root).addEventListener('change', (e) => { sort = e.target.value; draw(); });
  $('#refresh', root).addEventListener('click', () => load(true));
  $('#quick', root).addEventListener('click', () => {
    const b = bestServer(list || []);
    if (!b) return toast(list ? 'No hay servidores con plazas libres ahora mismo.' : 'Todavía no hay datos de servidores.', 'error');
    joinServer(b.id);
  });

  const box = $('#srvBox', root);
  const live = $('#live', root);

  function draw() {
    box.setAttribute('aria-busy', String(loading));
    const quick = $('#quick', root); quick.disabled = !list || !bestServer(list);
    if (list) {
      $('#sumOnline', root).textContent = list.reduce((n, s) => n + (s.humans || 0), 0);
      $('#sumServers', root).textContent = list.length;
      $('#sumFree', root).textContent = list.reduce((n, s) => n + Math.max(0, (s.maxHumans || 0) - (s.humans || 0)), 0);
    }
    if (loading && !list) { box.innerHTML = `<div class="servers">${'<div class="skel skel-card"></div>'.repeat(3)}</div>`; return; }
    if (error && !list) {
      box.innerHTML = stateBlock({ kind: error.status === 0 ? 'offline' : 'error', title: 'No se pudo cargar la lista de servidores', text: error.message, action: retryBtn() });
      $('[data-retry]', box).addEventListener('click', () => load(true)); return;
    }
    let rows = list.filter((s) => filter === 'all' || s.mode?.id === filter);
    rows = [...rows].sort((a, b) => sort === 'name' ? String(a.name).localeCompare(b.name, 'es')
      : sort === 'free' ? ((b.maxHumans - b.humans) - (a.maxHumans - a.humans)) : (b.humans - a.humans) || String(a.name).localeCompare(b.name, 'es'));
    if (!list.length) { box.innerHTML = stateBlock({ title: 'No hay servidores disponibles', text: 'El servidor no tiene salas abiertas ahora mismo. Vuelve a intentarlo en unos segundos.', action: retryBtn('Actualizar') }); $('[data-retry]', box).addEventListener('click', () => load(true)); return; }
    if (!rows.length) { box.innerHTML = stateBlock({ title: 'Ningún servidor con ese modo', text: 'Prueba con otro filtro o elige «Todos».', action: '<button type="button" class="btn btn-outline" data-all>Ver todos</button>' }); $('[data-all]', box).addEventListener('click', () => chips.querySelector('[data-f=all]').click()); return; }
    box.innerHTML = `<ul class="servers">${rows.map((s) => {
      const full = isFull(s), p = s.maxHumans ? Math.round(100 * s.humans / s.maxHumans) : 0;
      return `<li class="card server ${full ? 'is-full' : ''}"><div><h3>${esc(s.name)}</h3>
        <div class="tags" style="margin-top:8px"><span class="tag tag-acc">${esc(s.mode?.name || '')}</span><span class="tag">${esc(s.map?.name || '')}</span>
        ${full ? '<span class="tag tag-err">Lleno</span>' : s.roundOver ? '<span class="tag tag-warn">Fin de ronda</span>' : '<span class="tag tag-ok">En juego</span>'}</div></div>
        <div class="srv-meta"><div class="fill ${full ? 'full' : ''}" role="img" aria-label="${s.humans} de ${s.maxHumans} jugadores"><i style="width:${p}%"></i></div>
          <div class="srv-row"><span>Jugadores</span><b class="num">${s.humans}/${s.maxHumans}</b></div>
          <div class="srv-row"><span>Bots</span><b class="num">${s.bots ?? 0}</b></div>
          ${s.next ? `<div class="srv-row"><span>Siguiente</span><b>${esc(s.next.map)}</b></div>` : ''}</div>
        <button type="button" class="btn ${full ? 'btn-outline' : 'btn-primary'}" data-join="${esc(s.id)}" ${full ? 'disabled' : ''} aria-label="${full ? 'Servidor lleno: ' : 'Unirse a '}${esc(s.name)}">${full ? 'Lleno' : `${icon('play')}Unirse`}</button></li>`;
    }).join('')}</ul>`;
    box.querySelectorAll('[data-join]').forEach((b) => b.addEventListener('click', () => { sfx.play('ok'); joinServer(b.dataset.join); }));
  }
  function note() {
    live.classList.toggle('stale', stale);
    live.lastElementChild.textContent = stale ? 'Sin actualizar · reintentando' : loading ? 'Actualizando…' : `Actualizado ${new Date(lastOk).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
  }
  async function load(manual) {
    if (busy) return; busy = true;
    if (manual) { loading = true; if (!list) draw(); note(); }
    try {
      const d = await api('/api/servers', { auth: false, signal });
      list = Array.isArray(d) ? d : []; error = null; stale = false; lastOk = Date.now();
    } catch (e) {
      if (e.name === 'AbortError') { busy = false; return; }
      error = e; stale = !!list;
      if (list && manual) toast(e.message, 'error');
    }
    loading = false; busy = false; draw(); note();
  }
  const tick = () => { if (!document.hidden) load(false); };
  timer = setInterval(tick, REFRESH);
  const vis = () => { if (!document.hidden) load(false); };
  document.addEventListener('visibilitychange', vis);
  draw(); note(); load(false);
  return () => { clearInterval(timer); document.removeEventListener('visibilitychange', vis); };
}
