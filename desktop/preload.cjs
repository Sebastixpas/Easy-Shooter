'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Menu and game get no Electron APIs, only the generated web config script.
if (process.isMainFrame && location.href === 'easy-shooter://client/launcher/') {
  contextBridge.exposeInMainWorld('launcher', {
    check: () => ipcRenderer.invoke('launcher:check'),
    openDownload: () => ipcRenderer.invoke('launcher:open-download')
  });
}
