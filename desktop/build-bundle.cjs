'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
// El origen se decide aquí (WARPATH_SERVER) y se fija en server-origin.json antes de cargar navigation.cjs.
const { resolveServerOrigin } = require('./navigation.cjs');
const SERVER_ORIGIN = resolveServerOrigin(process.env.WARPATH_SERVER);
const { version } = require('./package.json');

const project = path.resolve(__dirname, '..');
const bundle = path.join(__dirname, 'bundle');
const three = path.dirname(path.dirname(require.resolve('three', { paths: [project] })));
const copies = [
  ...['app', 'js', 'assets', 'play.html', 'style.css', 'warpath.css'].map((name) => [`public/${name}`, name]),
  ['shared', 'shared'],
  ['desktop/launcher', 'launcher'], ['desktop/icon.png', 'launcher/icon.png'],
  [path.join(three, 'build/three.module.js'), 'lib/three.module.js'],
  [path.join(three, 'examples/jsm/loaders/GLTFLoader.js'), 'addons/loaders/GLTFLoader.js'],
  [path.join(three, 'examples/jsm/utils/BufferGeometryUtils.js'), 'addons/utils/BufferGeometryUtils.js'],
  [path.join(three, 'LICENSE'), 'lib/LICENSE']
];
// Only this fixed generated directory is ever removed. An incomplete bundle is
// never usable by npm start or electron-builder: their generation step fails.
fs.writeFileSync(path.join(__dirname, 'server-origin.json'), JSON.stringify({ origin: SERVER_ORIGIN }));
fs.rmSync(bundle, { recursive: true, force: true });
for (const [source, destination] of copies) {
  const output = path.join(bundle, destination);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.cpSync(path.resolve(project, source), output, {
    recursive: true,
    filter(file) {
      if (fs.lstatSync(file).isSymbolicLink()) throw new Error(`No se empaquetan enlaces simbólicos: ${file}`);
      return path.resolve(file) !== path.join(project, 'public/app/sw.js');
    }
  });
}
const hashesByPage = {};
for (const name of ['app/index.html', 'play.html']) {
  const filename = path.join(bundle, name);
  const source = fs.readFileSync(filename, 'utf8').replace(/\r\n?/g, '\n');
  if (!/<head\b[^>]*>/i.test(source)) throw new Error(`Falta <head> en ${name}`);
  const html = source.replace(/<head\b[^>]*>/i, '$&\n<script src="/desktop-config.js"></script>');
  hashesByPage[`/${name}`] = [...html.matchAll(/<script\b(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script\s*>/ig)]
    .map(([, body]) => `'sha256-${createHash('sha256').update(body).digest('base64')}'`);
  fs.writeFileSync(filename, html);
}
fs.writeFileSync(path.join(bundle, 'csp-hashes.json'), JSON.stringify(hashesByPage));
const config = JSON.stringify({ baseUrl: SERVER_ORIGIN, version });
fs.writeFileSync(path.join(bundle, 'desktop-config.js'), `Object.defineProperty(window, 'EASY_SERVER', { value: Object.freeze(${config}) });\n`);
// Servidor local embebido: se empaqueta fuera del asar (necesita node:sqlite/ESM reales). Sin base de datos, sin pruebas.
const serverBundle = path.join(__dirname, 'server-bundle');
fs.rmSync(serverBundle, { recursive: true, force: true });
for (const [source, destination] of [['server', 'server'], ['shared', 'shared'], ['node_modules/ws', 'vendor/ws']]) {
  fs.cpSync(path.join(project, source), path.join(serverBundle, destination), {
    recursive: true,
    filter(file) { if (fs.lstatSync(file).isSymbolicLink()) throw new Error(`No se empaquetan enlaces simbólicos: ${file}`); return true; }
  });
}
fs.writeFileSync(path.join(serverBundle, 'package.json'), JSON.stringify({ type: 'module', private: true }));
console.log(`Recursos del cliente ${version} generados en desktop/bundle/`);
