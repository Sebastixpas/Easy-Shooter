// Inicio: saludo, nivel/XP, JUGAR (mejor servidor), accesos, estadísticas, últimas partidas y ranking.
import { api, session, esc, num, dec, avatar, icon, stateBlock, retryBtn, joinServer, bestServer, dateText, pwa, $, on } from './lib.js';
import { MAPS } from '/shared/maps.js';
import { MODES } from '/shared/modes.js';

const mapName = (id) => MAPS[id]?.name || id;
const modeName = (id) => MODES[id]?.name || id;

export async function mount(root, { navigate, signal }) {
  const guest = !session.me;
  const me = session.me;
  const name = session.name || 'Soldado';
  const need = me && me.xp_to_next > 0 ? me.xp_into_level + me.xp_to_next : 0;
  const pctXp = me ? (need ? Math.round(100 * me.xp_into_level / need) : 100) : 0;

  root.innerHTML = `
  <header class="home-mast"><div><p class="eyebrow">Easy-Shooter <span aria-hidden="true">/</span> Multijugador</p><h1>Centro de operaciones</h1></div><a class="operator" href="#/profile">
    ${avatar(name)}
    <span><small>${me ? esc(me.rank) : 'Invitado'}</small><b>${esc(name)}</b></span>
    ${me ? `<div class="lvl-badge" aria-label="Nivel ${me.level}"><small>Nivel</small><b class="num">${me.level}</b></div>` : ''}
  </a></header>
  ${session.meError ? `<div class="form-error" role="alert" style="margin-bottom:16px">${icon('alert')}<span>No se pudo cargar tu perfil (${esc(session.meError.message)}). Mostramos lo que hay guardado.</span> <button type="button" class="btn-link" id="retryMe">Reintentar</button></div>` : ''}
  ${me ? `<div class="xp-box" aria-label="Experiencia">
      <div class="xp-top"><span><b>${num(me.xp)}</b> XP</span><span>${me.xp_to_next > 0 ? `${num(me.xp_to_next)} XP para el nivel ${me.level + 1}` : 'Nivel máximo'}</span></div>
      <div class="fill xp" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pctXp}" aria-label="Progreso al siguiente nivel"><i style="width:${pctXp}%"></i></div>
    </div>` : session.guest ? `<div class="guest-banner"><div><b>Estás jugando como invitado</b><p class="hint">Crea una cuenta gratis para guardar tu nivel, desbloquear armas y personalizar tus clases.</p></div><a class="btn btn-primary" href="#/login" id="toLogin">Crear cuenta</a></div>` : ''}

  <div class="operations-grid">
    <section class="play-card" aria-labelledby="playH">
      <span class="play-index" aria-hidden="true">01 <b>//</b> RED MULTIJUGADOR</span>
      <div class="play-content"><p class="eyebrow">Acceso prioritario</p><h2 id="playH">Despliegue</h2><p class="play-copy">Entra en la mejor sala disponible o elige dónde jugar.</p>
      <div class="where" id="where" aria-live="polite"><span>Buscando el mejor servidor…</span></div>
      <div class="play-cta"><button type="button" class="btn btn-primary btn-lg" id="playBtn" disabled>${icon('play')}Inicio rápido</button><a class="btn btn-outline" href="#/servers">Elegir servidor</a></div></div>
    </section>
    <nav class="quick-links" aria-label="Accesos rápidos">
      ${[['servers', '02', 'Servidores', 'Explora salas y mapas'], ['classes', '03', 'Clases', 'Personaliza tu equipamiento'], ['settings', '04', 'Ajustes', 'Configura la partida']].map(([id, i, title, text]) => `<a class="qlink qlink-${id}" href="#/${id}"><span class="qlink-number" aria-hidden="true">${i} /</span>${icon(id)}<span class="qlink-copy"><strong>${title}</strong><small>${text}</small></span><span class="qlink-arrow" aria-hidden="true">↗</span></a>`).join('')}
    </nav>
  </div>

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
