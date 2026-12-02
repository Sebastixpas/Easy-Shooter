'use strict';

const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const path = require('node:path');
const { ORIGIN, isAppUrl, isExternalUrl } = require('./navigation.cjs');

let mainWindow;

function openKnownExternal(url) {
  if (isExternalUrl(url)) shell.openExternal(url).catch(() => {});
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    title: 'Línea de Fuego',
    icon: path.join(__dirname, 'icon.png'),
    backgroundColor: '#10151b',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false
    }
  });

  const window = mainWindow;
  const contents = window.webContents;
  // Only game display/input permissions, and only for this app's origin.
  const allowedPermission = (permission) => ['fullscreen', 'pointerLock'].includes(permission);
  contents.session.setPermissionCheckHandler((webContents, permission, requestingOrigin) =>
    webContents === contents && isAppUrl(requestingOrigin) && allowedPermission(permission));
  contents.session.setPermissionRequestHandler((webContents, permission, callback, details) => {
    callback(webContents === contents && isAppUrl(details.requestingUrl || '') && allowedPermission(permission));
  });
  contents.session.on('will-download', (event) => event.preventDefault());

  contents.on('will-navigate', (event, url) => {
    if (!isAppUrl(url)) {
      event.preventDefault();
      openKnownExternal(url);
    }
  });
  contents.on('will-redirect', (event, url) => {
    if (!isAppUrl(url)) event.preventDefault();
  });
  contents.setWindowOpenHandler(({ url }) => {
    openKnownExternal(url);
    return { action: 'deny' };
  });
  contents.on('did-fail-load', (_event, errorCode, _description, _url, isMainFrame) => {
    if (!isMainFrame || errorCode === -3 || window.isDestroyed()) return;
    dialog.showMessageBox(window, {
      type: 'warning',
      title: 'No se pudo conectar',
      message: 'No se pudo abrir Línea de Fuego.',
      detail: 'Comprueba tu conexión y vuelve a intentarlo. El juego necesita el servidor en línea.',
      buttons: ['Reintentar', 'Cerrar'],
      defaultId: 0,
      cancelId: 1,
      noLink: true
    }).then(({ response }) => {
      if (window.isDestroyed()) return;
      if (response === 0) window.loadURL(`${ORIGIN}/app/`);
      else window.close();
    });
  });
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.loadURL(`${ORIGIN}/app/`);
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
