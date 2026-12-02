'use strict';

const ORIGIN = 'https://sebastixpasdev.prod.page';

function isAppUrl(value) {
  try {
    const url = new URL(value);
    return url.origin === ORIGIN && !url.username && !url.password;
  } catch {
    return false;
  }
}

// Only the explicitly known project link can leave the app; never pass arbitrary
// schemes or URLs supplied by the remote page to the operating system.
function isExternalUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'github.com' &&
      !url.port && !url.username && !url.password &&
      (url.pathname === '/Sebastixpas/Easy-Shooter' || url.pathname === '/Sebastixpas/Easy-Shooter/');
  } catch {
    return false;
  }
}

module.exports = { ORIGIN, isAppUrl, isExternalUrl };
