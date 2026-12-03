'use strict';

const $ = (id) => document.getElementById(id);
const api = window.warpathLocal;
const fb = $('feedback');
let options = null;
const say = (text, ok = false) => { fb.textContent = text; fb.className = ok ? 'ok' : ''; };

function fill(select, items, value) {
  select.replaceChildren(...items.map((i) => Object.assign(document.createElement('option'), { value: i.id, textContent: i.name })));
  if (value) select.value = value;
}
function describeMode() {
  const m = options.modes.find((x) => x.id === $('mode').value);
  $('modeDesc').textContent = m ? `${m.desc} (por defecto: ${m.bots} bots por equipo, hasta ${m.maxHumans} jugadores)` : '';
  if (m && !$('bots').dataset.touched) $('bots').value = m.bots;
  if (m && !$('maxHumans').dataset.touched) $('maxHumans').value = m.maxHumans;
}
function showTab(which) {
  for (const id of ['create', 'join']) {
    const on = id === which;
    $('tab-' + id).setAttribute('aria-selected', String(on));
    $('tab-' + id).tabIndex = on ? 0 : -1;
    $('pane-' + id).hidden = !on;
  }
  say('');
}
function render(status) {
  const on = !!status?.running;
  $('form').hidden = on;
  $('running').hidden = !on;
  if (!on) return;
  const c = status.config, map = options.maps.find((m) => m.id === c.map)?.name, mode = options.modes.find((m) => m.id === c.mode)?.name;
  $('runInfo').textContent = `${map} · ${mode} · bots ${options.botLevels.find((b) => b.id === c.botLevel)?.name} · puerto ${status.port}`;
  const list = $('lan');
  list.replaceChildren(...(status.lan.length
    ? status.lan.map((a) => Object.assign(document.createElement('li'), { textContent: `${a.address}:${status.port}` }))
    : [Object.assign(document.createElement('li'), { textContent: 'No se detectó una red local. Conéctate a Wi-Fi o cable.' })]));
}

async function init() {
  if (!api) { say('Esta pantalla solo funciona dentro de la aplicación WARPATH.'); return; }
  options = await api.options();
  if (!options) { say('No se pudieron cargar las opciones.'); return; }
  fill($('map'), options.maps, options.defaults.map);
  fill($('mode'), options.modes, options.defaults.mode);
  fill($('botLevel'), options.botLevels, options.defaults.botLevel);
  $('port').value = options.defaults.port;
  describeMode();
  render(await api.status());
  const saved = localStorage.getItem('warpath_local_name');
  if (saved) $('name').value = $('joinName').value = saved;
}

$('mode').addEventListener('change', () => { delete $('bots').dataset.touched; delete $('maxHumans').dataset.touched; describeMode(); });
for (const id of ['bots', 'maxHumans']) $(id).addEventListener('input', () => { $(id).dataset.touched = '1'; });
$('tab-create').addEventListener('click', () => showTab('create'));
$('tab-join').addEventListener('click', () => showTab('join'));

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('start').disabled = true; say('Iniciando…', true);
  const res = await api.start({ map: $('map').value, mode: $('mode').value, botLevel: $('botLevel').value,
    botsPerTeam: $('bots').value, maxHumans: $('maxHumans').value, port: $('port').value });
  $('start').disabled = false;
  if (!res.ok) { say(res.error || 'No se pudo iniciar la partida.'); return; }
  say(''); render(res.status);
});
$('play').addEventListener('click', async () => {
  const name = $('name').value.trim();
  localStorage.setItem('warpath_local_name', name);
  const res = await api.play(name);
  if (!res.ok) say(res.error || 'No se pudo entrar.');
});
$('stop').addEventListener('click', async () => { await api.stop(); render({ running: false }); });
$('joinForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('joinName').value.trim();
  localStorage.setItem('warpath_local_name', name);
  const res = await api.join($('target').value, name);
  if (!res.ok) say(res.error || 'No se pudo unir.');
});
$('back').addEventListener('click', async () => { await api.back(); });

void init();
