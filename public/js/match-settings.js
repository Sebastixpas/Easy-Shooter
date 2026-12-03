import { DEFAULT_BINDINGS, BINDING_LABELS, normalizeSettings, validKey } from '/shared/preferences.js';

const fields = {
  sSens:'sens', sFov:'fov', sVol:'vol', sSfx:'sfx', sAmb:'amb', sMusic:'music',
  sQual:'quality', sInvert:'invert', sAdsToggle:'adsToggle', sHud:'hudScale',
  sMmRot:'minimapRotate', sMmZoom:'minimapZoom', sFps:'showFps', sShadow:'shadows',
  sScale:'renderScale', sAA:'aa', sPart:'particles', sDraw:'drawDistance', sBright:'brightness',
};
export function bindMatchSettings(settings, apply, $) {
  let draft = {...settings.bindings};
  const restore = $('setReset');
  const tabs = [...$('setTabs').querySelectorAll('button')];
  function tab(id) {
    for (const b of tabs) {
      const selected = b.dataset.tab === id;
      b.classList.toggle('sel', selected); b.setAttribute('aria-selected', String(selected));
    }
    for (const p of $('setBody').querySelectorAll('[data-pane]')) p.classList.toggle('hidden', p.dataset.pane !== id);
    restore.classList.toggle('hidden', id !== 'keys');
  }
  function labels() {
    for (const [id] of Object.entries(fields)) {
      const label = $(id+'V'); if (!label) continue;
      label.textContent = id === 'sFov' ? $(id).value+'°' : ['sVol','sSfx','sAmb','sMusic','sHud','sScale'].includes(id) ? Math.round($(id).value*100)+'%' : Number($(id).value).toFixed(2);
    }
  }
  function keys() {
    $('bindList').replaceChildren();
    for (const [action,code] of Object.entries(draft)) {
      const row = document.createElement('label'), b = document.createElement('button');
      row.className='bindRow'; b.type='button';
      row.append(BINDING_LABELS[action]+' ',b); $('bindList').append(row);
      const reset = () => { b.textContent = draft[action]; b.dataset.capture=''; };
      reset();
      b.onclick = () => { b.dataset.capture='1'; b.textContent='Pulsa una tecla…'; };
      b.onblur = reset;
      b.onkeydown = e => {
        if (!b.dataset.capture) return;
        if (e.code === 'Tab' && e.shiftKey) { reset(); return; }
        e.preventDefault(); e.stopPropagation();
        if (e.repeat) return;
        if (e.code === 'Escape') { reset(); return; }
        if (!validKey(e.code) || e.altKey || e.metaKey) return;
        const other = Object.keys(draft).find(k => k !== action && draft[k] === e.code);
        if (other) draft[other] = code;
        draft[action] = e.code; keys(); $('bindList').children[Object.keys(draft).indexOf(action)]?.querySelector('button').focus();
      };
    }
  }
  for (const b of tabs) b.onclick=()=>tab(b.dataset.tab);
  for (const id of Object.keys(fields)) $(id).addEventListener('input',labels);
  restore.onclick=()=>{draft={...DEFAULT_BINDINGS};keys();};
  $('settingsClose').onclick=()=>{
    const values={bindings:draft};
    for (const [id,key] of Object.entries(fields)) {
      const el=$(id); values[key]=el.type==='checkbox'?el.checked:typeof settings[key]==='number'?Number(el.value):el.value;
    }
    $('settings').classList.add('hidden');
    apply(normalizeSettings(values));
  };
  function open() {
    draft={...settings.bindings};
    for (const [id,key] of Object.entries(fields)) {
      const el=$(id); if(el.type==='checkbox') el.checked=settings[key]; else el.value=settings[key];
    }
    labels(); keys(); tab('game');
    $('gfxNote').textContent='El suavizado de bordes se aplica al volver a abrir la partida.';
    $('settings').classList.remove('hidden'); tabs[0].focus();
  }
  $('settingsBtn').onclick=open; $('pauseSettingsBtn').onclick=open;
}
