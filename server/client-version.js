const versionPattern = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
export function compareVersions(a,b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !versionPattern.test(a) || !versionPattern.test(b)) return null;
  const aa=a.split('.').map(Number), bb=b.split('.').map(Number);
  for (let i=0;i<3;i++) if (aa[i]!==bb[i]) return Math.sign(aa[i]-bb[i]);
  return 0;
}
export function clientVersionPolicy(env = process.env) {
  const latest = env.LINUX_LATEST_VERSION || '1.2.0';
  const minimum = env.LINUX_MIN_VERSION || '1.1.0';
  const versionsValid = compareVersions(latest,minimum);
  let downloadUrl = null;
  try {
    const url = new URL(env.LINUX_DOWNLOAD_URL ?? (latest === '1.2.0'
      ? 'https://github.com/Sebastixpas/WARPATH/releases/download/v1.2.0/WARPATH-1.2.0-x86_64.AppImage'
      : ''));
    if (url.protocol === 'https:' && !url.username && !url.password) downloadUrl = url.href;
  } catch {}
  return {latestVersion:versionsValid === null || versionsValid < 0 ? '1.1.0' : latest, minimumVersion:versionsValid === null || versionsValid < 0 ? '1.1.0' : minimum, downloadUrl};
}
