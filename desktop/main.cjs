'use strict';

const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, session, shell } = require('electron');
const path = require('node:path');
const { SCHEME, LAUNCHER_URL, LOCAL_URL, MENU_URL, GAME_SOCKET_ORIGIN, appUrl, isExternalUrl, navigationAllowed, parseLocalTarget } = require('./navigation.cjs');
const { createLocalServerController } = require('./local-server.cjs');
const { loadLocalMatch, serverRoot } = require('./local-options.cjs');
const { makeProtocolHandler } = require('./local-protocol.cjs');
const { checkClientVersion } = require('./update.cjs');

protocol.registerSchemesAsPrivileged([{
  scheme: SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true }
}]);

let mainWindow;
let unlocked = false;
// Modo local/red: permite /play.html contra un servidor privado sin verificar la versión online. Nunca abre el menú de cuentas.
let localTarget = null;
let localController;
let manifest;
let checking;
const version = app.getVersion();
const clientPlatform = `${process.platform}-${process.arch}`;

function isLauncher(event) {
  const contents = mainWindow?.webContents;
  const frame = event.senderFrame;
  return !!contents && event.sender === contents && !!frame && frame === contents.mainFrame && frame.url === LAUNCHER_URL;
}

ipcMain.handle('launcher:check', async (event) => {
  if (!isLauncher(event)) return null;
  if (!checking) {
    checking = checkClientVersion(version, { platform: clientPlatform }).finally(() => { checking = undefined; });
  }
  manifest = await checking;
  if (!isLauncher(event)) return null;
  unlocked = manifest.state === 'ready';
  return { state: manifest.state, installedVersion: version, minimumVersion: manifest.minimumVersion,
    latestVersion: manifest.latestVersion, downloadAvailable: !!manifest.downloadUrl };
});

ipcMain.handle('launcher:open-download', async (event) => {
  if (!isLauncher(event) || manifest?.state !== 'update-required' || !manifest.downloadUrl) return false;
  try { await shell.openExternal(manifest.downloadUrl); return true; } catch { return false; }
});


function isLocalPage(event) {
  const contents = mainWindow?.webContents;
  const frame = event.senderFrame;
  return !!contents && event.sender === contents && !!frame && frame === contents.mainFrame && frame.url === LOCAL_URL;
}
async function controller() {
  if (!localController) {
    const { toServerLocal, normalizeLocalConfig } = await loadLocalMatch(app);
    localController = createLocalServerController({ serverRoot: serverRoot(app), toServerLocal, normalizeLocalConfig });
  }
  return localController;
}
ipcMain.handle('local:open-page', (event) => {
  if (!isLauncher(event)) return false;
  void mainWindow.loadURL(LOCAL_URL);
  return true;
});
ipcMain.handle('local:back', (event) => {
  if (!isLocalPage(event)) return false;
  localTarget = null;
  void mainWindow.loadURL(LAUNCHER_URL);
  return true;
});
ipcMain.handle('local:options', async (event) => (isLocalPage(event) ? (await loadLocalMatch(app)).describeLocalOptions() : null));
ipcMain.handle('local:status', async (event) => (isLocalPage(event) ? (await controller()).status() : null));
ipcMain.handle('local:start', async (event, config) => {
  if (!isLocalPage(event)) return { ok: false, error: 'No permitido.' };
  try { return { ok: true, status: await (await controller()).start(config) }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('local:stop', async (event) => (isLocalPage(event) ? { ok: true, status: (await controller()).stop() } : { ok: false }));
function startPlay(target, name) {
  localTarget = target;
  const clean = String(name || '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 16) || 'Soldado';
  const url = `${ORIGIN_PLAY}?room=local&autoplay=1&local=1&name=${encodeURIComponent(clean)}&target=${encodeURIComponent(target.http)}`;
  void mainWindow.loadURL(url);
}
const ORIGIN_PLAY = 'warpath://client/play.html';
ipcMain.handle('local:play', async (event, name) => {
  if (!isLocalPage(event)) return { ok: false };
  const st = (await controller()).status();
  if (!st.running) return { ok: false, error: 'Inicia primero la partida local.' };
  startPlay(parseLocalTarget(`127.0.0.1:${st.port}`), name);
  return { ok: true };
});
ipcMain.handle('local:join', (event, rawTarget, name) => {
  if (!isLocalPage(event)) return { ok: false };
  const target = parseLocalTarget(rawTarget);
  if (!target) return { ok: false, error: 'Dirección no válida. Usa la IP privada que muestra quien creó la partida, por ejemplo 192.168.1.20:3000.' };
  startPlay(target, name);
  return { ok: true };
});

function openKnownExternal(url) {
  if (unlocked && isExternalUrl(url)) shell.openExternal(url).catch(() => {});
}

function createWindow(clientSession) {
  unlocked = false;
  manifest = undefined;
  mainWindow = new BrowserWindow({
    width: 1280, height: 800, minWidth: 800, minHeight: 600,
    title: 'WARPATH', icon: path.join(__dirname, 'icon.png'), backgroundColor: '#10151b',
    autoHideMenuBar: true,
    webPreferences: {
      session: clientSession,
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false, contextIsolation: true, sandbox: true,
      webSecurity: true, allowRunningInsecureContent: false, webviewTag: false
    }
  });

  const window = mainWindow;
  const contents = window.webContents;
  contents.on('will-navigate', (event, url) => {
    if (!navigationAllowed(url, unlocked, !!localTarget)) {
      event.preventDefault();
      openKnownExternal(url);
    }
  });
  contents.on('will-redirect', (event, url) => {
    if (!navigationAllowed(url, unlocked, !!localTarget)) event.preventDefault();
  });
  contents.setWindowOpenHandler(({ url }) => {
    openKnownExternal(url);
    return { action: 'deny' };
  });
  contents.on('did-fail-load', async (_event, errorCode, _description, _url, isMainFrame) => {
    if (!isMainFrame || errorCode === -3 || window.isDestroyed()) return;
    const { response } = await dialog.showMessageBox(window, {
      type: 'warning', title: 'Error al abrir WARPATH', message: 'No se pudo abrir un recurso local del juego.',
      detail: 'Vuelve a intentarlo. Si el error persiste, descarga de nuevo la aplicación desde su fuente oficial.',
      buttons: ['Reintentar', 'Cerrar'], defaultId: 0, cancelId: 1, noLink: true
    });
    if (window.isDestroyed()) return;
    if (response === 0) void window.loadURL(unlocked ? MENU_URL : LAUNCHER_URL).catch(() => {});
    else window.close();
  });
  window.on('closed', () => { mainWindow = null; });
  void window.loadURL(LAUNCHER_URL).catch(() => {});
}

function createSession() {
  const clientSession = session.fromPartition('persist:warpath-client');
  clientSession.protocol.handle(SCHEME, makeProtocolHandler({
    root: path.join(__dirname, 'bundle'), isUnlocked: () => unlocked, isLocalPlay: () => localTarget
  }));
  // Even a compromised renderer cannot make direct requests to remote pages or
  // API endpoints. The main process makes the allowlisted HTTP requests instead.
  clientSession.webRequest.onBeforeRequest((details, callback) => {
    let allowed = !!appUrl(details.url) || /^(?:data|blob):/.test(details.url);
    if (!allowed && localTarget && details.resourceType === 'webSocket') {
      try { const u = new URL(details.url); allowed = u.origin === localTarget.origin && !u.username && !u.password; } catch { /* malformed */ }
    }
    if (!allowed && unlocked && details.resourceType === 'webSocket') {
      try { const url = new URL(details.url); allowed = url.origin === GAME_SOCKET_ORIGIN && !url.username && !url.password; }
      catch { /* malformed URL */ }
    }
    callback({ cancel: !allowed });
  });
  const mayUse = (contents, permission, url) => (unlocked || !!localTarget) && !!contents && contents === mainWindow?.webContents &&
    !!appUrl(url) && ['fullscreen', 'pointerLock'].includes(permission);
  clientSession.setPermissionCheckHandler((contents, permission, origin) => mayUse(contents, permission, origin));
  clientSession.setPermissionRequestHandler((contents, permission, callback, details) => {
    callback(mayUse(contents, permission, details.requestingUrl));
  });
  clientSession.on('will-download', (event) => event.preventDefault());
  return clientSession;
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  const clientSession = createSession();
  createWindow(clientSession);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(clientSession); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
