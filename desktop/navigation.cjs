'use strict';

const SCHEME = 'warpath';
const HOST = 'client';
const ORIGIN = `${SCHEME}://${HOST}`;
// Servidor público al que se conecta esta compilación. WARPATH_SERVER (solo al compilar) permite apuntar a otro;
// debe ser https sin credenciales, ruta ni parámetros.
function resolveServerOrigin(value) {
  const fallback = 'https://sebastixpasdev.prod.page';
  if (!value) return fallback;
  try {
    const u = new URL(value);
    if (u.protocol === 'https:' && !u.username && !u.password && u.pathname === '/' && !u.search && !u.hash) return u.origin;
  } catch { /* se usa el valor por defecto */ }
  throw new Error(`WARPATH_SERVER no es válido: debe ser https://host sin ruta ni credenciales (recibido: ${String(value).slice(0, 80)})`);
}
// Al compilar, build-bundle.cjs guarda el origen en server-origin.json (la app instalada no ve variables de entorno).
let baked;
try { baked = require('./server-origin.json').origin; } catch { /* sin compilar: se usa WARPATH_SERVER o el valor por defecto */ }
const SERVER_ORIGIN = resolveServerOrigin(baked || process.env.WARPATH_SERVER);
const GAME_SOCKET_ORIGIN = SERVER_ORIGIN.replace(/^https:/, 'wss:');
const LAUNCHER_URL = `${ORIGIN}/launcher/`;
const MENU_URL = `${ORIGIN}/app/`;
const LOCAL_URL = `${ORIGIN}/launcher/local.html`;

function appUrl(value) {
  try {
    // Node's URL.origin is null for custom schemes, even if registered as
    // standard in Chromium. Check the complete authority instead.
    const url = new URL(value);
    if (url.protocol === `${SCHEME}:` && url.host === HOST && !url.username && !url.password) return url;
  } catch { /* malformed URL */ }
  return null;
}

function isExternalUrl(value) {
  try {
    const url = new URL(value);
    return url.origin === 'https://github.com' && !url.username && !url.password &&
      (url.pathname === '/Sebastixpas/WARPATH' || url.pathname === '/Sebastixpas/WARPATH/');
  } catch {
    return false;
  }
}

// Destinos de partida local o en red: solo este equipo o direcciones privadas (RFC 1918), nunca internet abierto.
const PRIVATE_V4 = /^(?:127\.\d{1,3}\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})$/;
function parseLocalTarget(value) {
  if (typeof value !== 'string' || value.length > 64) return null;
  const m = /^(?:wss?:\/\/|https?:\/\/)?([0-9.]+|localhost):(\d{1,5})\/?$/.exec(value.trim());
  if (!m) return null;
  const host = m[1] === 'localhost' ? '127.0.0.1' : m[1];
  const octets = host.split('.');
  if (octets.length !== 4 || octets.some((o) => o === '' || Number(o) > 255 || (o.length > 1 && o[0] === '0'))) return null;
  if (!PRIVATE_V4.test(host)) return null;
  const port = Number(m[2]);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) return null;
  return { host, port, origin: `ws://${host}:${port}`, http: `http://${host}:${port}` };
}

// locked: sin verificar versión; localOnly: se permite el juego contra una partida local/en red, sin el menú online.
function navigationAllowed(value, unlocked, localOnly = false) {
  const url = appUrl(value);
  if (!url) return false;
  if (url.pathname === '/launcher/' || url.pathname === '/launcher/local.html') return true;
  if (unlocked) return ['/', '/app/', '/play.html'].includes(url.pathname);
  return localOnly && url.pathname === '/play.html';
}

module.exports = { resolveServerOrigin, LOCAL_URL, parseLocalTarget, SCHEME, ORIGIN, SERVER_ORIGIN, GAME_SOCKET_ORIGIN, LAUNCHER_URL, MENU_URL, appUrl, isExternalUrl, navigationAllowed };
