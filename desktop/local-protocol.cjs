'use strict';

const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { appUrl, GAME_SOCKET_ORIGIN, SERVER_ORIGIN, parseLocalTarget } = require('./navigation.cjs');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav'
};
const HTML_PAGES = new Set(['/app/index.html', '/play.html', '/launcher/index.html', '/launcher/local.html']);
const GET_API = /^\/api\/(?:health|servers|me|leaderboard|loadouts|catalog|unlocks|settings|mastery|players(?:\/[A-Za-z0-9_%-]+)?)$/;
const POST_API = /^\/api\/(?:register|login|logout)$/;
const PUT_API = /^\/api\/(?:settings|loadouts\/[A-Za-z0-9_-]+)$/;
const MAX_REQUEST_BODY = 8192;

function apiAllowed(method, pathname) {
  return (method === 'GET' && GET_API.test(pathname) && !/%(?:2e|2f|5c)/i.test(pathname)) ||
    (method === 'POST' && POST_API.test(pathname)) || (method === 'PUT' && PUT_API.test(pathname));
}

function assetPath(root, pathname) {
  const normalized = pathname === '/' || pathname === '/app/' ? '/app/index.html' :
    pathname === '/launcher/' ? '/launcher/index.html' : pathname;
  let name;
  try { name = decodeURIComponent(normalized); } catch { return null; }
  if (!/^\/[A-Za-z0-9._ /-]+$/.test(name) || name.split('/').slice(1).some((s) => !s || s === '.' || s === '..')) return null;
  if (!HTML_PAGES.has(name) && (!MIME[path.extname(name)] || path.extname(name) === '.html' ||
      !/^\/(?:app\/|launcher\/|js\/|lib\/|addons\/|shared\/|assets\/|(?:style|warpath)\.css$|desktop-config\.js$)/.test(name))) return null;
  return path.join(root, name);
}

function headers(type) {
  return { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
}

function jsonError(status, error) {
  return new Response(JSON.stringify({ error }), { status, headers: headers('application/json') });
}

async function limitedRequestBody(stream) {
  if (!stream) return undefined;
  const chunks = [];
  const reader = stream.getReader();
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return Buffer.concat(chunks, size);
      size += value.byteLength;
      if (size > MAX_REQUEST_BODY) { await reader.cancel(); return null; }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
}

async function proxyApi(request, url, fetcher) {
  if (!apiAllowed(request.method, url.pathname)) return jsonError(404, 'Ruta no encontrada');
  if (request.mode === 'navigate') return jsonError(403, 'Solicitud no permitida');
  const inputHeaders = new Headers({ Accept: 'application/json' });
  const authorization = request.headers.get('Authorization');
  if (authorization) inputHeaders.set('Authorization', authorization);
  try {
    const body = request.method === 'GET' ? undefined : await limitedRequestBody(request.body);
    if (body === null) return jsonError(413, 'Cuerpo demasiado grande (máx. 8 KB)');
    if (body?.length) {
      if (!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') || '')) return jsonError(415, 'Se requiere JSON');
      inputHeaders.set('Content-Type', 'application/json');
    }
    const response = await fetcher(`${SERVER_ORIGIN}${url.pathname}${url.search}`, {
      method: request.method, headers: inputHeaders, body, redirect: 'error', signal: AbortSignal.timeout(10000)
    });
    const responseType = response.headers.get('Content-Type') || '';
    if (!/^application\/json(?:;|$)/i.test(responseType)) return jsonError(502, 'Respuesta no válida del servidor');
    // Never relay response cookies, redirects, HTML, scripts, or CORS permissions.
    const outputHeaders = headers('application/json; charset=utf-8');
    const retry = response.headers.get('Retry-After');
    if (retry) outputHeaders['Retry-After'] = retry;
    return new Response(response.body, { status: response.status, headers: outputHeaders });
  } catch {
    return jsonError(502, 'No se pudo conectar con el servidor. Comprueba tu conexión.');
  }
}

function makeProtocolHandler({ root, isUnlocked, isLocalPlay = () => null, fetcher = fetch }) {
  let pageHashes;
  return async (request) => {
    const url = appUrl(request.url);
    if (!url) return jsonError(404, 'Ruta no encontrada');
    const launcher = url.pathname.startsWith('/launcher/');
    const local = isLocalPlay();
    const publicAsset = ['/assets/warpath-logo.webp', '/assets/warpath-icon.webp', '/warpath.css'].includes(url.pathname);
    const gameResource = /^\/(?:play\.html|style\.css|js\/|lib\/|addons\/|shared\/|assets\/|desktop-config\.js)/.test(url.pathname);
    if (!isUnlocked() && !launcher && !publicAsset && !(local && gameResource)) return jsonError(403, 'Comprueba primero la versión del cliente.');
    // En partida local no existe la API de cuentas: ni menú online ni peticiones al servidor público.
    if (local && !isUnlocked() && url.pathname.startsWith('/api/')) return jsonError(403, 'No disponible en partida local.');
    if (url.pathname.startsWith('/api/')) return proxyApi(request, url, fetcher);
    if (request.method !== 'GET') return jsonError(405, 'Método no permitido');
    const file = assetPath(root, url.pathname);
    if (!file) return jsonError(404, 'Ruta no encontrada');
    try {
      const type = MIME[path.extname(file)];
      const outputHeaders = headers(type);
      if (type.startsWith('text/html')) {
        // Pin packaged inline modules and the import map instead of allowing arbitrary inline JS.
        if (!launcher && !pageHashes) pageHashes = JSON.parse(await readFile(path.join(root, 'csp-hashes.json'), 'utf8'));
        const inline = launcher ? [] : (pageHashes[`/${path.relative(root, file).split(path.sep).join('/')}`] || []);
        outputHeaders['Content-Security-Policy'] = [
          "default-src 'none'", `script-src 'self' ${inline.join(' ')}`, "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data: blob:", "font-src 'self'", "media-src 'self' blob:",
          launcher ? "connect-src 'none'" : `connect-src 'self' ${GAME_SOCKET_ORIGIN}${local ? ' ' + local.origin : ''}`,
          "object-src 'none'", "frame-src 'none'", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'none'"
        ].join('; ');
      }
      if (url.pathname === '/desktop-config.js' && local) {
        const base = (await readFile(file, 'utf8')).replace('Object.freeze({', 'Object.freeze({ localPlay: true,');
        return new Response(base, { headers: outputHeaders });
      }
      return new Response(await readFile(file), { headers: outputHeaders });
    } catch {
      return jsonError(404, 'Recurso local no encontrado');
    }
  };
}

module.exports = { makeProtocolHandler, assetPath, apiAllowed };
