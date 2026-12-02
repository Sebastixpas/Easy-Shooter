// Pantalla de acceso: iniciar sesión / crear cuenta (API real) o jugar como invitado.
import { api, session, store, esc, icon, toast, tablistKeys, sfx, $, showDialog } from './lib.js';

const USER_RE = /^[A-Za-z0-9_]{3,16}$/;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@.]+(\.[^\s@.]+)+$/;

export async function mount(root, { navigate, signal }) {
  let mode = 'login';
  root.innerHTML = `
  <section class="auth" aria-labelledby="authH">
    <div class="auth-hero">
      <a class="brand" href="/" title="Ir a la portada web"><svg class="brand-mark" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="14" fill="none" stroke="currentColor" stroke-width="2.4"/><circle cx="16" cy="16" r="4" fill="currentColor"/><path d="M16 0v8M16 24v8M0 16h8M24 16h8" stroke="currentColor" stroke-width="2.4"/></svg><span>EASY<b>-</b>SHOOTER</span></a>
      <h1 id="authH">Entra en el <span>campo de batalla</span></h1>
      <p>Tu cuenta guarda tu nivel, tus armas desbloqueadas y tus clases personalizadas en cualquier dispositivo.</p>
      <ul class="auth-feats">
        <li>${icon('servers')}Servidores en vivo con bots y jugadores</li>
        <li>${icon('classes')}Personaliza tus 4 clases al estilo Battlefield</li>
        <li>${icon('trophy')}Sube de rango y desbloquea equipamiento</li>
      </ul>
    </div>
    <div class="card auth-card">
      <div class="tabs" role="tablist" aria-label="Acceso" id="tabs">
        <button type="button" role="tab" id="tab-login" aria-selected="true" aria-controls="panel" tabindex="0">Iniciar sesión</button>
        <button type="button" role="tab" id="tab-register" aria-selected="false" aria-controls="panel" tabindex="-1">Crear cuenta</button>
      </div>
      <div id="panel" role="tabpanel" aria-labelledby="tab-login"></div>
      <div class="sep"><span>o</span></div>
      <div class="guest-box" id="guestBox">
        <div><b>Jugar como invitado</b><p class="hint">Sin cuenta usas el equipamiento inicial y no se guarda tu progreso.</p></div>
        <form id="guestForm" novalidate>
          <div class="field"><label for="guestName">Tu nombre</label>
            <input class="input" id="guestName" name="guest" maxlength="16" autocomplete="nickname" placeholder="Soldado123" aria-describedby="guestErr">
            <div class="field-err" id="guestErr" role="alert" hidden></div></div>
          <button class="btn btn-outline btn-block" type="submit" style="margin-top:12px">${icon('gamepad')}Continuar como invitado</button>
        </form>
      </div>
      <div class="auth-foot"><a href="/">← Portada</a><a href="https://github.com/Sebastixpas/Easy-Shooter" target="_blank" rel="noopener">GitHub</a>
        <button type="button" class="btn-link" data-install hidden>Instalar app</button></div>
    </div>
  </section>`;

  const panel = $('#panel', root);
  const tabs = $('#tabs', root);
  tablistKeys(tabs);
  const tabBtns = [...tabs.querySelectorAll('[role=tab]')];
  tabBtns.forEach((b) => b.addEventListener('click', () => { mode = b.id === 'tab-login' ? 'login' : 'register'; draw(); }));

  const pwField = (id, label, auto, extra = '') => `
    <div class="field"><label for="${id}">${label}</label>
      <div class="pw"><input class="input" id="${id}" name="${id}" type="password" autocomplete="${auto}" ${extra} aria-describedby="${id}-e">
        <button type="button" class="pw-toggle" data-for="${id}" aria-label="Mostrar contraseña" aria-pressed="false">Ver</button></div>
      <div class="field-err" id="${id}-e" role="alert" hidden></div></div>`;
  const textField = (id, label, auto, type = 'text', extra = '', hint = '') => `
    <div class="field"><label for="${id}">${label}</label>
      <input class="input" id="${id}" name="${id}" type="${type}" autocomplete="${auto}" ${extra} aria-describedby="${id}-e${hint ? ` ${id}-h` : ''}">
      ${hint ? `<div class="hint" id="${id}-h">${hint}</div>` : ''}<div class="field-err" id="${id}-e" role="alert" hidden></div></div>`;

  function draw() {
    tabBtns.forEach((b) => { const sel = (b.id === 'tab-login') === (mode === 'login'); b.setAttribute('aria-selected', sel); b.tabIndex = sel ? 0 : -1; });
    panel.setAttribute('aria-labelledby', mode === 'login' ? 'tab-login' : 'tab-register');
    panel.innerHTML = mode === 'login' ? `
      <form id="form" novalidate>
        <div class="form-error" id="formErr" role="alert" hidden></div>
        ${textField('ident', 'Usuario o correo', 'username', 'text', 'autocapitalize="none" spellcheck="false" required')}
        ${pwField('pw', 'Contraseña', 'current-password', 'required')}
        <button class="btn btn-primary btn-lg btn-block" type="submit"><span class="spin" aria-hidden="true"></span><span class="lbl-t">Entrar</span></button>
      </form>` : `
      <form id="form" novalidate>
        <div class="form-error" id="formErr" role="alert" hidden></div>
        ${textField('user', 'Usuario', 'username', 'text', 'autocapitalize="none" spellcheck="false" maxlength="16" required', '3–16 caracteres: letras, números o _')}
        ${textField('mail', 'Correo electrónico', 'email', 'email', 'autocapitalize="none" spellcheck="false" required')}
        ${pwField('pw', 'Contraseña', 'new-password', 'required minlength="6"')}
        ${pwField('pw2', 'Confirmar contraseña', 'new-password', 'required')}
        <p class="hint" style="margin-top:-6px">Mínimo 6 caracteres.</p>
        <button class="btn btn-primary btn-lg btn-block" type="submit"><span class="spin" aria-hidden="true"></span><span class="lbl-t">Crear cuenta</span></button>
      </form>`;
    $('#form', panel).addEventListener('submit', submit);
    for (const b of panel.querySelectorAll('.pw-toggle')) b.addEventListener('click', () => {
      const i = document.getElementById(b.dataset.for); const show = i.type === 'password';
      i.type = show ? 'text' : 'password'; b.textContent = show ? 'Ocultar' : 'Ver';
      b.setAttribute('aria-pressed', show); b.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
    });
    // validación al salir del campo
    for (const i of panel.querySelectorAll('input.input')) i.addEventListener('blur', () => { if (i.value) validate(i.id); });
  }

  const fieldErr = (id, msg) => {
    const i = document.getElementById(id), e = document.getElementById(id + '-e');
    if (!i || !e) return;
    e.hidden = !msg; e.textContent = msg || '';
    if (msg) i.setAttribute('aria-invalid', 'true'); else i.removeAttribute('aria-invalid');
  };
  function validate(id) {
    const v = (document.getElementById(id)?.value) ?? '';
    let m = '';
    if (id === 'ident' && !v.trim()) m = 'Escribe tu usuario o correo.';
    if (id === 'user' && !USER_RE.test(v)) m = 'El usuario debe tener entre 3 y 16 caracteres (letras, números o _).';
    if (id === 'mail' && !EMAIL_RE.test(v.trim())) m = 'Escribe un correo electrónico válido.';
    if (id === 'pw') {
      if (!v) m = 'Escribe tu contraseña.';
      else if (mode === 'register' && v.length < 6) m = 'La contraseña debe tener al menos 6 caracteres.';
    }
    if (id === 'pw2' && v !== document.getElementById('pw').value) m = 'Las contraseñas no coinciden.';
    fieldErr(id, m);
    return !m;
  }
  const formErr = (msg) => { const e = $('#formErr', panel); e.hidden = !msg; e.innerHTML = msg ? `${icon('alert')}<span>${esc(msg)}</span>` : ''; };

  async function submit(ev) {
    ev.preventDefault();
    formErr('');
    const ids = mode === 'login' ? ['ident', 'pw'] : ['user', 'mail', 'pw', 'pw2'];
    const bad = ids.filter((id) => !validate(id));
    if (bad.length) { document.getElementById(bad[0]).focus(); return; }
    const btn = panel.querySelector('button[type=submit]');
    btn.classList.add('is-loading'); btn.disabled = true; btn.querySelector('.lbl-t').textContent = mode === 'login' ? 'Entrando…' : 'Creando cuenta…';
    try {
      const pw = document.getElementById('pw').value;
      const data = mode === 'login'
        ? await api('/api/login', { method: 'POST', auth: false, body: { username: document.getElementById('ident').value.trim(), password: pw }, signal })
        : await api('/api/register', { method: 'POST', auth: false, body: { username: document.getElementById('user').value, email: document.getElementById('mail').value.trim(), password: pw }, signal });
      if (!data?.token || !data?.account) throw new Error('Respuesta inesperada del servidor');
      session.setAccount(data);
      sfx.play('ok');
      toast(mode === 'login' ? `¡Bienvenido, ${data.account.username}!` : 'Cuenta creada. ¡Bienvenido!', 'ok');
      navigate('home');
    } catch (e) {
      if (e.name === 'AbortError') return;
      let msg = e.message || 'Error inesperado';
      if (e.status === 429) msg = `Demasiados intentos. ${e.retryAfter ? `Espera ${e.retryAfter} s e inténtalo de nuevo.` : 'Espera un momento e inténtalo de nuevo.'}`;
      if (e.status === 0) msg = 'No hay conexión con el servidor. Comprueba tu red e inténtalo de nuevo.';
      formErr(msg); sfx.play('err');
      btn.classList.remove('is-loading'); btn.disabled = false; btn.querySelector('.lbl-t').textContent = mode === 'login' ? 'Entrar' : 'Crear cuenta';
    }
  }

  // invitado
  const gn = $('#guestName', root);
  gn.value = (store.get('es_name') && store.get('es_app_guest') === '1') ? store.get('es_name') : '';
  $('#guestForm', root).addEventListener('submit', (ev) => {
    ev.preventDefault();
    const name = gn.value.trim().replace(/[^\p{L}\p{N}_ \-]/gu, '').slice(0, 16);
    const err = $('#guestErr', root);
    if (name.length < 2) { err.hidden = false; err.textContent = 'Escribe un nombre de al menos 2 caracteres.'; gn.setAttribute('aria-invalid', 'true'); gn.focus(); return; }
    err.hidden = true; gn.removeAttribute('aria-invalid');
    session.setGuest(name);
    navigate('home');
  });

  draw();
  return () => {};
}
