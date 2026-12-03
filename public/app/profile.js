// Perfil: estadísticas completas de /api/me
import { api, session, esc, num, dec, pct, avatar, icon, duration, dateText, stateBlock, retryBtn, $ } from './lib.js';
import { MAPS } from '/shared/maps.js';
import { MODES } from '/shared/modes.js';

export async function mount(root, { navigate, signal }) {
  if (!session.token) {
    root.innerHTML = `<header class="ph"><div><span class="eyebrow">Tu cuenta</span><h1>Perfil</h1></div></header>${stateBlock({ title: 'Perfil no disponible para invitados', text: 'Crea una cuenta o inicia sesión para ver tus estadísticas, nivel e historial.', action: '<a class="btn btn-primary" href="#/login" id="goLogin">Iniciar sesión</a>' })}`;
    $('#goLogin', root).addEventListener('click', (e) => { e.preventDefault(); session.clear(); navigate('login'); });
    return;
  }
  const draw = (me, mastery) => {
    const need = me.xp_to_next > 0 ? me.xp_into_level + me.xp_to_next : 0;
    const p = need ? Math.round(100 * me.xp_into_level / need) : 100;
    const acc = (() => { const sh = me.weapons.reduce((t, w) => t + w.shots, 0), ht = me.weapons.reduce((t, w) => t + w.hits, 0); return sh ? ht / sh : 0; })();
    const maxCls = Math.max(1, ...me.classes.map((c) => c.seconds));
    root.innerHTML = `
    <div class="prof-head">${avatar(me.username, 'avatar-xl')}<div style="min-width:0;flex:1"><span class="eyebrow">Perfil</span><h1>${esc(me.username)}</h1>
      <p class="prof-sub">${esc(me.rank)} · Nivel ${me.level} <small>${me.created_at ? '· Miembro desde ' + esc(dateText(me.created_at)) : ''}</small></p></div></div>
    <div class="xp-box" style="margin-top:18px"><div class="xp-top"><span><b>${num(me.xp)}</b> XP totales</span><span>${me.xp_to_next > 0 ? `${num(me.xp_to_next)} XP para el nivel ${me.level + 1}` : 'Nivel máximo'}</span></div>
      <div class="fill xp" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p}" aria-label="Progreso al siguiente nivel"><i style="width:${p}%"></i></div></div>
    <div class="stat-grid cols-10" style="margin-top:6px">
      <div class="stat"><b>${dec(me.kd)}</b><span>K/D</span></div><div class="stat"><b>${num(me.kills)}</b><span>Bajas</span></div>
      <div class="stat"><b>${num(me.deaths)}</b><span>Muertes</span></div><div class="stat"><b>${num(me.wins)}</b><span>Victorias</span></div>
      <div class="stat"><b>${num(me.matches)}</b><span>Partidas</span></div><div class="stat"><b>${num(me.headshots)}</b><span>Cabezazos</span></div>
      <div class="stat"><b>${pct(acc)}</b><span>Precisión</span></div><div class="stat"><b>${num(me.score)}</b><span>Puntos</span></div>
      <div class="stat"><b>${esc(duration(me.play_seconds))}</b><span>Tiempo</span></div><div class="stat"><b>${num(me.credits)}</b><span>Créditos</span></div></div>
    <div class="prof-cols">
      <section class="card" aria-labelledby="clH"><h2 class="card-t" id="clH" style="margin-bottom:12px">${icon('classes')}Clases</h2>
        ${me.classes.length ? `<div class="bars">${me.classes.map((c) => `<div class="bar-row"><div class="top"><span>${esc(c.name)}</span><b>${num(c.kills)} bajas</b></div>
          <div class="fill" role="img" aria-label="Tiempo jugado: ${esc(duration(c.seconds))}"><i style="width:${Math.max(3, Math.round(100 * c.seconds / maxCls))}%"></i></div><span class="sub">${esc(duration(c.seconds))} · ${num(c.xp)} XP · ${num(c.deaths)} muertes</span></div>`).join('')}</div>`
          : '<p class="mini-state">Aún no has jugado con ninguna clase.</p>'}</section>
      <section class="card" aria-labelledby="wpH"><h2 class="card-t" id="wpH" style="margin-bottom:12px">${icon('crosshair')}Armas</h2>
        ${me.weapons.length ? `<ul class="rows">${me.weapons.slice(0, 6).map((w) => `<li class="row"><span class="pos">${icon('crosshair')}</span><div style="min-width:0"><div class="nm">${esc(w.name)}</div><div class="meta">Precisión ${pct(w.accuracy)} · ${num(w.headshots)} cabezazos</div></div><div class="val">${num(w.kills)}</div></li>`).join('')}</ul>`
          : '<p class="mini-state">Aún no hay estadísticas de armas.</p>'}</section>
      <section class="card span2" aria-labelledby="masteryH"><h2 class="card-t" id="masteryH">Dominio de armas y vehículos</h2>
        ${mastery ? `<ul class="rows">${[...mastery.weapons, ...mastery.vehicles].map(m => `<li class="row"><div><div class="nm">${esc(m.name)}</div><div class="meta">${m.weaponId ? `${num(m.points)} puntos de dominio` : `${num(m.xp)} XP · ${esc(duration(m.seconds))}`}</div></div><div class="val">Nivel ${num(m.level)} / ${num(m.maxLevel)}</div></li>`).join('')}</ul>` : '<p class="mini-state">El dominio no está disponible en este servidor por ahora.</p>'}</section>
      <section class="card span2" aria-labelledby="hiH"><h2 class="card-t" id="hiH" style="margin-bottom:12px">${icon('flag')}Historial de partidas</h2>
        ${me.recent_matches.length ? `<ul class="rows">${me.recent_matches.map((m) => `<li class="row"><span class="res ${m.win ? 'res-win' : 'res-loss'}">${m.win ? 'VICTORIA' : 'DERROTA'}</span>
          <div style="min-width:0"><div class="nm">${esc(MAPS[m.map_id]?.name || m.map_id)}</div><div class="meta">${esc(MODES[m.mode_id]?.name || m.mode_id)} · ${esc(dateText(m.ended_at))}</div></div>
          <div class="val num">${m.kills}/${m.deaths}<div class="meta">${num(m.score)} pts · +${num(m.xp_gained)} XP</div></div></li>`).join('')}</ul>`
          : '<p class="mini-state">Todavía no has jugado partidas. ¡Entra a un servidor y empieza!</p>'}</section>
    </div>`;
  };
  root.innerHTML = `<div class="skel" style="height:140px"></div><div class="skel" style="height:260px;margin-top:16px"></div>`;
  const me = await session.refresh(true);
  if (signal.aborted) return;
  if (!me) {
    if (!session.token) return;     // sesión caducada: el router vuelve a login
    root.innerHTML = stateBlock({ kind: session.meError?.status === 0 ? 'offline' : 'error', title: 'No se pudo cargar tu perfil', text: session.meError?.message || '', action: retryBtn() });
    $('[data-retry]', root).addEventListener('click', () => navigate('profile'));
    return;
  }
  const mastery = await api('/api/mastery', { signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]) }).catch(() => null);
  if (!signal.aborted) draw(me, mastery);
}
