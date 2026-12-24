const { contextBridge, ipcRenderer, webFrame } = require('electron');

function applyZoom(zoom) {
  try {
    if (webFrame && typeof webFrame.setZoomFactor === 'function') {
      webFrame.setZoomFactor(zoom / 100);
    }
  } catch { /* Handled in main process via webContents.setZoomFactor. */ }
}

const initialZoom = ipcRenderer.sendSync('zamzam:get-zoom-sync');
applyZoom(initialZoom);

contextBridge.exposeInMainWorld('electron', Object.freeze({
  isElectron: true,
  platform: process.platform,
  getZoomLevel: () => ipcRenderer.sendSync('zamzam:get-zoom-sync'),
  setZoomLevel: (zoom) => {
    const saved = ipcRenderer.sendSync('zamzam:set-zoom-sync', zoom);
    applyZoom(saved);
    return saved;
  },
  isFullscreen: () => ipcRenderer.sendSync('zamzam:is-fullscreen-sync'),
  toggleFullscreen: () => ipcRenderer.sendSync('zamzam:toggle-fullscreen-sync'),
  setFullscreen: (value) => ipcRenderer.sendSync('zamzam:set-fullscreen-sync', Boolean(value)),
  minimizeWindow: () => ipcRenderer.send('zamzam:minimize-window'),
  hideWindow: () => ipcRenderer.send('zamzam:hide-window'),
  quitApp: () => ipcRenderer.send('zamzam:quit-app'),
  printHtml: (html) => ipcRenderer.invoke('zamzam:print-html', html),
}));
