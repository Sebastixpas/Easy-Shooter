'use strict';

const SCHEME = 'easy-shooter';
const HOST = 'client';
const ORIGIN = `${SCHEME}://${HOST}`;
const SERVER_ORIGIN = 'https://sebastixpasdev.prod.page';
const GAME_SOCKET_ORIGIN = 'wss://sebastixpasdev.prod.page';
const LAUNCHER_URL = `${ORIGIN}/launcher/`;
const MENU_URL = `${ORIGIN}/app/`;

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
      (url.pathname === '/Sebastixpas/Easy-Shooter' || url.pathname === '/Sebastixpas/Easy-Shooter/');
  } catch {
    return false;
  }
}

function navigationAllowed(value, unlocked) {
  const url = appUrl(value);
  return !!url && (url.pathname === '/launcher/' || (unlocked && ['/', '/app/', '/play.html'].includes(url.pathname)));
}

module.exports = { SCHEME, ORIGIN, SERVER_ORIGIN, GAME_SOCKET_ORIGIN, LAUNCHER_URL, MENU_URL, appUrl, isExternalUrl, navigationAllowed };
