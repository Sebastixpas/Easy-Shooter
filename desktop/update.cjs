'use strict';

const { SERVER_ORIGIN } = require('./navigation.cjs');
const VERSION_PATTERN = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;

function compareVersions(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !VERSION_PATTERN.test(a) || !VERSION_PATTERN.test(b)) return null;
  const aa = a.split('.').map(Number);
  const bb = b.split('.').map(Number);
  for (let i = 0; i < aa.length; i++) if (aa[i] !== bb[i]) return Math.sign(aa[i] - bb[i]);
  return 0;
}

function parseDownloadUrl(value) {
  if (typeof value !== 'string' || !/^https:\/\//i.test(value) || value.length > 2048 || /[\s\\]/u.test(value)) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

async function checkClientVersion(version, { fetcher = fetch, platform = 'linux-x64' } = {}) {
  try {
    const url = new URL('/api/client-version', SERVER_ORIGIN);
    url.searchParams.set('platform', platform);
    const response = await fetcher(url, {
      headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
      redirect: 'error',
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) return { state: 'unavailable' };
    const { minimumVersion, latestVersion, downloadUrl } = await response.json();
    const installedVsMinimum = compareVersions(version, minimumVersion);
    const latestVsMinimum = compareVersions(latestVersion, minimumVersion);
    if (installedVsMinimum === null || latestVsMinimum === null || latestVsMinimum < 0) return { state: 'unavailable' };
    if (installedVsMinimum >= 0) return { state: 'ready' };
    return {
      state: 'update-required', minimumVersion, latestVersion,
      downloadUrl: parseDownloadUrl(downloadUrl)
    };
  } catch {
    return { state: 'unavailable' };
  }
}

module.exports = { checkClientVersion, compareVersions, parseDownloadUrl };
