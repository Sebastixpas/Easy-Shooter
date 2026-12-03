// WARPATH · Centro de operaciones: mosaicos con estado real (jugadores, nivel, XP), últimas partidas y ranking.
import { api, session, store, esc, num, dec, avatar, icon, stateBlock, retryBtn, joinServer, bestServer, dateText, pwa, appSettings, $, on } from './lib.js';
import { MAPS } from '/shared/maps.js';
import { MODES } from '/shared/modes.js';
import { CLASSES, WEAPONS } from '/shared/weapons.js';
import { normalizeSettings } from '/shared/preferences.js';

const mapName = (id) => MAPS[id]?.name || id;
const modeName = (id) => MODES[id]?.name || id;

export async function mount(root, { navigate, signal }) {
  const guest = !session.me;
  const me = session.me;
  const name = session.name || 'Soldado';
  const need = me && me.xp_to_next > 0 ? me.xp_into_level + me.xp_to_next : 0;
  const pctXp = me ? (need ? Math.round(100 * me.xp_into_level / need) : 100) : 0;

  const lo = store.json('ldf_loadout', {});
  const cls = CLASSES[lo.cls] || CLASSES.assault;
  const priId = lo.byClass?.[lo.cls]?.pri || cls.primaries[0];
  const priName = WEAPONS[priId]?.name || '';
  const gset = normalizeSettings(store.json('ldf_settings', {}));
  const QUALITY = { low: 'Baja', med: 'Media', high: 'Alta' };

  root.innerHTML = `
  <header class="home-mast"><div><p class="eyebrow">WARPATH <span aria-hidden="true">/</span> Total Dominion</p><h1>Centro de operaciones</h1></div><a class="operator" href="#/profile" aria-label="Tu perfil">
    ${avatar(name)}
    <span class="operator-t"><small>${me ? esc(me.rank) : 'Invitado'}</small><b>${esc(name)}</b></span>
    ${me ? `<div class="lvl-box" aria-label="Nivel ${me.level}"><small>Nivel</small><b class="num">${me.level}</b></div>` : '<span></span>'}
  </a></header>
  ${session.meError ? `<div class="form-error" role="alert" style="margin-bottom:16px">${icon('alert')}<span>No se pudo cargar tu perfil (${esc(session.meError.message)}). Mostramos lo que hay guardado.</span> <button type="button" class="btn-link" id="retryMe">Reintentar</button></div>` : ''}
  ${session.guest ? `<div class="guest-banner"><div><b>Estás jugando como invitado</b><p class="hint">Crea una cuenta gratis para guardar tu nivel, desbloquear armas y personalizar tus clases.</p></div><a class="btn btn-primary" href="#/login" id="toLogin">Crear cuenta</a></div>` : ''}

  <nav class="tiles" aria-label="Centro de operaciones">
    <section class="tile tile-play" aria-labelledby="playH">
      <span class="tile-n" aria-hidden="true">01 // DESPLIEGUE</span>
      <div class="tile-body"><h2 class="tile-t" id="playH">Jugar</h2>
        <div class="tile-live" aria-live="polite"><span><b id="liveOnline">–</b>jugadores en línea</span><span><b id="liveServers">–</b>servidores</span></div>
        <div class="where" id="where" aria-live="polite"><span>Buscando el mejor servidor…</span></div>
        <div class="tile-cta"><button type="button" class="btn btn-primary btn-lg" id="playBtn" disabled>${icon('play')}Inicio rápido</button><a class="btn btn-outline" href="#/servers">${icon('servers')}Servidores</a></div>
      </div>
    </section>
    <a class="tile tile-classes" href="#/classes"><span class="tile-n" aria-hidden="true">02</span>${icon('classes', 'tile-glyph')}
      <strong class="tile-t">Clases y armas</strong><span class="tile-s">${esc(cls.name)} · ${esc(priName)}</span></a>
    <a class="tile tile-profile" href="#/profile"><span class="tile-n" aria-hidden="true">03</span>${icon('profile', 'tile-glyph')}
      <strong class="tile-t">Perfil y progreso</strong>
      ${me ? `<span class="tile-big num">Nv ${me.level}<small>${num(me.xp)} XP</small></span><div class="fill" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pctXp}" aria-label="Progreso al siguiente nivel"><i style="width:${pctXp}%"></i></div>` : '<span class="tile-s">Crea una cuenta para guardar tu progreso</span>'}</a>
    <a class="tile tile-settings" href="#/settings"><span class="tile-n" aria-hidden="true">04</span>${icon('settings', 'tile-glyph')}
      <strong class="tile-t">Ajustes</strong><span class="tile-s">Gráficos ${esc(QUALITY[gset.quality])} · FOV ${Math.round(gset.fov)}° · Teclas</span></a>
    <a class="tile tile-community" href="#/home" id="commTile"><span class="tile-n" aria-hidden="true">05</span>${icon('users', 'tile-glyph')}
      <strong class="tile-t">Comunidad</strong><span class="tile-big num" id="commCount">–<small>cuentas</small></span><span class="tile-s">Ranking de jugadores</span></a>
  </nav>
  ${me ? `<div class="xp-box" style="margin-top:12px" aria-label="Experiencia">
      <div class="xp-top"><span><b>${num(me.xp)}</b> XP</span><span>${me.xp_to_next > 0 ? `${num(me.xp_to_next)} XP para el nivel ${me.level + 1}` : 'Nivel máximo'}</span></div>
      <div class="fill xp" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pctXp}" aria-label="Progreso al siguiente nivel"><i style="width:${pctXp}%"></i></div>
    </div>` : ''}

  ${me ? `<div class="sec-h"><h2>Estadísticas</h2><a href="#/profile" class="hint">Ver perfil completo</a></div>
  <div class="stat-grid">
    <div class="stat"><b>${dec(me.kd)}</b><span>K/D</span></div>
    <div class="stat"><b>${num(me.wins)}</b><span>Victorias</span></div>
    <div class="stat"><b>${num(me.matches)}</b><span>Partidas</span></div>
  </div>` : ''}

  <div class="home-grid ${me ? '' : 'home-grid-guest'}">
    ${me ? `<section class="card" aria-labelledby="recH"><div class="card-h"><h2 class="card-t" id="recH">${icon('flag')}Últimas partidas</h2></div><div id="recent"></div></section>` : ''}
    <section class="card" aria-labelledby="lbH"><div class="card-h"><h2 class="card-t" id="lbH">${icon('trophy')}Mejores jugadores</h2></div><div id="lb"><div class="skel" style="height:220px"></div></div></section>
    <section class="card install-card" id="installCard" hidden><div><h2 class="card-t">${icon('download')}Instala la app</h2><p>Añádela a tu pantalla de inicio para abrir la versión web en una ventana propia cuando el navegador lo permita.</p></div><button type="button" class="btn btn-primary" data-install>${icon('download')}Instalar app</button></section>
  </div>`;

  $('#commTile', root).addEventListener('click', (e) => { e.preventDefault(); $('#lbH', root)?.scrollIntoView({ behavior: appSettings.get().reduceMotion ? 'auto' : 'smooth', block: 'center' }); });
  $('#retryMe', root)?.addEventListener('click', async () => { await session.refresh(true); navigate('home'); });
  $('#toLogin', root)?.addEventListener('click', (e) => { e.preventDefault(); session.clear(); navigate('login'); });
  const ic = $('#installCard', root);
  const syncInstall = () => { ic.hidden = !pwa.canInstall; };
  syncInstall();
  const offInstall = on('pwa', syncInstall);

  // ---- recientes
  if (me) {
    const rec = $('#recent', root);
    if (!me.recent_matches?.length) rec.innerHTML = `<p class="mini-state">Aún no has jugado ninguna partida. ¡Pulsa Jugar para empezar!</p>`;
    else rec.innerHTML = `<ul class="rows">${me.recent_matches.slice(0, 5).map((m) => `
      <li class="row"><span class="res ${m.win ? 'res-win' : 'res-loss'}">${m.win ? 'VICTORIA' : 'DERROTA'}</span>
      <div style="min-width:0"><div class="nm">${esc(mapName(m.map_id))}</div><div class="meta">${esc(modeName(m.mode_id))} · ${esc(dateText(m.ended_at))}</div></div>
      <div class="val num">${m.kills}/${m.deaths}<div class="meta">+${num(m.xp_gained)} XP</div></div></li>`).join('')}</ul>`;
  }

  // ---- servidor + ranking en paralelo
  const where = $('#where', root), playBtn = $('#playBtn', root);
  let best = null;
  const loadServers = async () => {
    where.innerHTML = `<span class="muted">Buscando el mejor servidor…</span>`; playBtn.disabled = true;
    try {
      const list = await api('/api/servers', { auth: false, signal });
      best = bestServer(list);
      $('#liveOnline', root).textContent = num(list.reduce((n, s) => n + (s.humans || 0), 0));
      $('#liveServers', root).textContent = num(list.length);
      if (!best) where.innerHTML = list.length ? `<span class="tag tag-warn">Todos los servidores están llenos</span>` : `<span class="muted">No hay servidores disponibles ahora mismo.</span>`;
      else {
        where.innerHTML = `<b>${esc(best.name)}</b><span>${esc(best.map?.name || '')} · ${esc(best.mode?.name || '')}</span><span class="tag tag-ok">${best.humans}/${best.maxHumans} jugadores</span>`;
        playBtn.disabled = false;
      }
    } catch (e) {
      if (e.name === 'AbortError') return;
      where.innerHTML = `<span class="tag tag-err">${esc(e.message)}</span> <button type="button" class="btn-link" id="retrySrv">Reintentar</button>`;
      $('#retrySrv', where)?.addEventListener('click', loadServers);
    }
  };
  api('/api/players?limit=1', { auth: false, signal }).then((d) => { const c = $('#commCount', root); if (c) c.firstChild.textContent = num(d.total); }).catch(() => {});
  playBtn.addEventListener('click', () => { if (best) joinServer(best.id); });
  loadServers();

  const lb = $('#lb', root);
  const loadLb = async () => {
    try {
      const d = await api('/api/leaderboard?by=xp&limit=5', { auth: false, signal });
      const pl = d.players || [];
      if (!pl.length) { lb.innerHTML = `<p class="mini-state">Todavía no hay jugadores clasificados.</p>`; return; }
      lb.innerHTML = `<ol class="rows" style="padding:0">${pl.map((p, i) => `
        <li class="row top${i + 1} ${p.username === session.name ? 'me' : ''}"><span class="pos">${p.position ?? i + 1}</span>
        <div style="min-width:0"><div class="nm">${esc(p.username)}</div><div class="meta">${esc(p.rank)} · Nivel ${p.level}</div></div>
        <div class="val">${num(p.xp)} XP</div></li>`).join('')}</ol>`;
    } catch (e) {
      if (e.name === 'AbortError') return;
      lb.innerHTML = stateBlock({ kind: 'error', title: 'No se pudo cargar el ranking', text: e.message, action: retryBtn() });
      $('[data-retry]', lb)?.addEventListener('click', () => { lb.innerHTML = '<div class="skel" style="height:220px"></div>'; loadLb(); });
    }
  };
  loadLb();
  return offInstall;
}
