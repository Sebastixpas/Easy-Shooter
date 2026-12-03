'use strict';
// Puente CJS -> ESM: server/local-match.js es la única fuente de verdad de las opciones de partida local.
const path = require('node:path');
const { pathToFileURL } = require('node:url');
let cache;
function serverRoot(app) { return app.isPackaged ? path.join(process.resourcesPath, 'server-bundle') : path.join(__dirname, '..'); }
function loadLocalMatch(app) {
  if (!cache) cache = import(pathToFileURL(path.join(serverRoot(app), 'server/local-match.js')).href);
  return cache;
}
module.exports = { loadLocalMatch, serverRoot };
