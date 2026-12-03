// Política de versiones de los clientes (AppImage, instalador de Windows, APK).
// Una única versión por lanzamiento para todas las plataformas; cada una tiene su archivo.
// Contrato de versiones: mayor <= 2146, menor <= 999, parche <= 999. Así el versionCode de Android
// (mayor*1.000.000 + menor*1.000 + parche) cabe en 32 bits y nunca colisiona entre versiones distintas.
const versionPattern = /^(?:[0-9]|[1-9][0-9]{1,2}|1[0-9]{3}|20[0-9]{2}|21[0-3][0-9]|214[0-6])\.(?:[0-9]|[1-9][0-9]{1,2})\.(?:[0-9]|[1-9][0-9]{1,2})$/;
export function compareVersions(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !versionPattern.test(a) || !versionPattern.test(b)) return null;
  const aa = a.split('.').map(Number), bb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (aa[i] !== bb[i]) return Math.sign(aa[i] - bb[i]);
  return 0;
}

const REPO = 'https://github.com/Sebastixpas/WARPATH/releases/download';
const bundledLatest = '1.4.0';
const bundledMinimum = '1.1.0';
// Versiones cuyos archivos están publicados en GitHub Releases. Un número nuevo no se anuncia hasta añadirlo aquí.
const published = new Set(['1.2.0', '1.2.1', '1.3.0', '1.4.0']);

// Nombre del archivo publicado según la plataforma que pregunta (process.platform-arch o 'android').
const ASSETS = {
  'linux-x64': (v) => `WARPATH-${v}-x86_64.AppImage`,
  'win32-x64': (v) => `WARPATH-Setup-${v}.exe`,
  'android': (v) => `WARPATH-${v}.apk`,
};
export const SUPPORTED_PLATFORMS = Object.keys(ASSETS);

export function clientVersionPolicy(env = process.env, platform = 'linux-x64') {
  let latest = env.LATEST_VERSION || env.LINUX_LATEST_VERSION || bundledLatest;
  let minimum = env.MIN_VERSION || env.LINUX_MIN_VERSION || bundledMinimum;
  const order = compareVersions(latest, minimum);
  if (order === null || order < 0) { latest = bundledLatest; minimum = bundledMinimum; }
  const asset = ASSETS[platform];
  let downloadUrl = null;
  if (asset && published.has(latest)) {
    try {
      const url = new URL(`${REPO}/v${latest}/${asset(latest)}`);
      if (url.protocol === 'https:' && !url.username && !url.password) downloadUrl = url.href;
    } catch { /* sin enlace */ }
  }
  return { latestVersion: latest, minimumVersion: minimum, downloadUrl };
}
