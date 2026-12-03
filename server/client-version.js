const versionPattern = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
export function compareVersions(a,b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !versionPattern.test(a) || !versionPattern.test(b)) return null;
  const aa=a.split('.').map(Number), bb=b.split('.').map(Number);
  for (let i=0;i<3;i++) if (aa[i]!==bb[i]) return Math.sign(aa[i]-bb[i]);
  return 0;
}
const bundledLatest = '1.3.0';
const bundledMinimum = '1.1.0';
const packagedReleases = new Set(['1.2.0', '1.2.1', bundledLatest]);

export function clientVersionPolicy(env = process.env) {
  let latest = env.LINUX_LATEST_VERSION || bundledLatest;
  let minimum = env.LINUX_MIN_VERSION || bundledMinimum;
  const order = compareVersions(latest, minimum);
  if (order === null || order < 0) { latest = bundledLatest; minimum = bundledMinimum; }
  let downloadUrl = null;
  try {
    const asset = packagedReleases.has(latest)
      ? `https://github.com/Sebastixpas/WARPATH/releases/download/v${latest}/WARPATH-${latest}-x86_64.AppImage`
      : '';
    const url = new URL(env.LINUX_DOWNLOAD_URL ?? asset);
    if (url.protocol === 'https:' && !url.username && !url.password) downloadUrl = url.href;
  } catch {}
  return {latestVersion:latest, minimumVersion:minimum, downloadUrl};
}
