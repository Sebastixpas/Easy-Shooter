'use strict';

const title = document.getElementById('title');
const detail = document.getElementById('detail');
const versions = document.getElementById('versions');
const download = document.getElementById('download');
const retry = document.getElementById('retry');
const feedback = document.getElementById('feedback');
const step = document.getElementById('step');
const scan = document.getElementById('scan');

function mode(kind, label) {
  document.body.classList.toggle('is-error', kind === 'error');
  document.body.classList.toggle('is-update', kind === 'update');
  scan.classList.toggle('done', kind !== 'check');
  step.textContent = label;
}

async function check() {
  retry.hidden = download.hidden = versions.hidden = true;
  feedback.textContent = '';
  mode('check', 'Verificación de versión');
  title.textContent = 'Comprobando la versión…';
  detail.textContent = 'Conectando con el servidor para comprobar si tu cliente puede iniciar.';
  let result;
  try { result = await window.launcher.check(); } catch { /* Show retry. */ }
  if (result?.state === 'ready') {
    location.replace('/app/');
    return;
  }
  if (result?.state === 'update-required') {
    mode('update', 'Actualización obligatoria');
    title.textContent = 'Actualización obligatoria';
    detail.textContent = result.downloadAvailable
      ? 'Abre la descarga en tu navegador. Después, cierra esta aplicación e inicia la versión nueva.'
      : 'El servidor aún no ofrece un enlace de descarga válido. Vuelve a intentarlo más tarde.';
    versions.textContent = `Instalada: ${result.installedVersion} · Mínima: ${result.minimumVersion} · Última: ${result.latestVersion}`;
    versions.hidden = false;
    download.hidden = !result.downloadAvailable;
  } else {
    mode('error', 'Sin verificación');
    title.textContent = 'No se pudo comprobar la versión';
    detail.textContent = 'Comprueba tu conexión e inténtalo otra vez. El juego no puede iniciar sin verificar la versión.';
  }
  retry.hidden = false;
  (download.hidden ? retry : download).focus();
}

retry.addEventListener('click', check);
document.getElementById('local').addEventListener('click', () => window.launcher.openLocal());
download.addEventListener('click', async () => {
  download.disabled = true;
  feedback.textContent = '';
  let opened;
  try { opened = await window.launcher.openDownload(); } catch { /* Show recovery. */ }
  feedback.textContent = opened ? 'Se envió el enlace al navegador.' : 'No se pudo abrir el navegador. Vuelve a intentarlo.';
  download.disabled = false;
});

void check();
