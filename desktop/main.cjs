'use strict';

const { app, BrowserWindow, Menu, dialog, ipcMain, protocol, session, shell } = require('electron');
const path = require('node:path');
const { SCHEME, LAUNCHER_URL, MENU_URL, GAME_SOCKET_ORIGIN, appUrl, isExternalUrl, navigationAllowed } = require('./navigation.cjs');
const { makeProtocolHandler } = require('./local-protocol.cjs');
const { checkClientVersion } = require('./update.cjs');

protocol.registerSchemesAsPrivileged([{
  scheme: SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true }
}]);

let mainWindow;
let unlocked = false;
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

function openKnownExternal(url) {
  if (unlocked && isExternalUrl(url)) shell.openExternal(url).catch(() => {});
}

function createWindow(clientSession) {
  unlocked = false;
  manifest = undefined;
  mainWindow = new BrowserWindow({
    width: 1280, height: 800, minWidth: 800, minHeight: 600,
    title: 'Easy-Shooter', icon: path.join(__dirname, 'icon.png'), backgroundColor: '#10151b',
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
    if (!navigationAllowed(url, unlocked)) {
      event.preventDefault();
      openKnownExternal(url);
    }
  });
  contents.on('will-redirect', (event, url) => {
    if (!navigationAllowed(url, unlocked)) event.preventDefault();
  });
  contents.setWindowOpenHandler(({ url }) => {
    openKnownExternal(url);
    return { action: 'deny' };
  });
  contents.on('did-fail-load', async (_event, errorCode, _description, _url, isMainFrame) => {
    if (!isMainFrame || errorCode === -3 || window.isDestroyed()) return;
    const { response } = await dialog.showMessageBox(window, {
      type: 'warning', title: 'Error al abrir Easy-Shooter', message: 'No se pudo abrir un recurso local del juego.',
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
  const clientSession = session.fromPartition('persist:easy-shooter-client');
  clientSession.protocol.handle(SCHEME, makeProtocolHandler({
    root: path.join(__dirname, 'bundle'), isUnlocked: () => unlocked
  }));
  // Even a compromised renderer cannot make direct requests to remote pages or
  // API endpoints. The main process makes the allowlisted HTTP requests instead.
  clientSession.webRequest.onBeforeRequest((details, callback) => {
    let allowed = !!appUrl(details.url) || /^(?:data|blob):/.test(details.url);
    if (!allowed && unlocked && details.resourceType === 'webSocket') {
      try { const url = new URL(details.url); allowed = url.origin === GAME_SOCKET_ORIGIN && !url.username && !url.password; }
      catch { /* malformed URL */ }
    }
    callback({ cancel: !allowed });
  });
  const mayUse = (contents, permission, url) => unlocked && !!contents && contents === mainWindow?.webContents &&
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
