'use strict';
// Servidor local embebido: arranca el servidor real de WARPATH dentro de la app, sin cuentas ni progreso.
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

// Direcciones privadas de la red (LAN). Se excluyen loopback, enlace-local y interfaces virtuales.
function lanAddresses(interfaces = os.networkInterfaces()) {
  const out = [];
  for (const [name, list] of Object.entries(interfaces)) {
    if (/^(docker|br-|veth|virbr|vmnet|vboxnet|lo)/i.test(name)) continue;
    for (const i of list || []) {
      if (i.family !== 'IPv4' || i.internal) continue;
      if (/^169\.254\./.test(i.address)) continue;
      if (/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(i.address)) out.push({ name, address: i.address });
    }
  }
  return out;
}

function createLocalServerController({ serverRoot, toServerLocal, normalizeLocalConfig }) {
  let running = null;

  async function start(rawConfig) {
    if (running) throw new Error('Ya hay una partida local en marcha.');
    const cfg = normalizeLocalConfig(rawConfig);
    const { createWarpathServer } = await import(pathToFileURL(path.join(serverRoot, 'server/index.js')).href);
    const app = createWarpathServer({ local: toServerLocal(cfg) });
    await new Promise((resolve, reject) => {
      app.server.once('error', reject);
      app.server.listen(cfg.port, '0.0.0.0', resolve);
    }).catch((e) => { app.close(); throw new Error(e.code === 'EADDRINUSE' ? `El puerto ${cfg.port} ya está en uso.` : e.message); });
    const port = app.server.address().port;
    running = { app, cfg, port };
    return status();
  }

  function status() {
    if (!running) return { running: false };
    return { running: true, port: running.port, config: running.cfg,
      lan: lanAddresses().map((a) => ({ ...a, url: `http://${a.address}:${running.port}/` })) };
  }

  function stop() {
    if (!running) return { running: false };
    running.app.close();
    running = null;
    return { running: false };
  }

  return { start, stop, status, get port() { return running?.port; } };
}

module.exports = { createLocalServerController, lanAddresses };
