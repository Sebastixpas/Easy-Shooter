'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Menu and game get no Electron APIs, only the generated web config script.
if (process.isMainFrame && /^warpath:\/\/client\/launcher\/(?:local\.html)?$/.test(location.href)) {
  contextBridge.exposeInMainWorld('launcher', {
    check: () => ipcRenderer.invoke('launcher:check'),
    openDownload: () => ipcRenderer.invoke('launcher:open-download'),
    openLocal: () => ipcRenderer.invoke('local:open-page')
  });
  contextBridge.exposeInMainWorld('warpathLocal', {
    options: () => ipcRenderer.invoke('local:options'),
    start: (config) => ipcRenderer.invoke('local:start', config),
    stop: () => ipcRenderer.invoke('local:stop'),
    status: () => ipcRenderer.invoke('local:status'),
    play: (name) => ipcRenderer.invoke('local:play', name),
    join: (target, name) => ipcRenderer.invoke('local:join', target, name),
    back: () => ipcRenderer.invoke('local:back')
  });
}
