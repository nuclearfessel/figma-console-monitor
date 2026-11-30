const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('monitorApi', {
  getEndpoint: () => ipcRenderer.invoke('monitor:get-endpoint'),
  discover: () => ipcRenderer.invoke('monitor:discover'),
  onEndpoint: (cb) => {
    const handler = (_e, endpoint) => cb(endpoint);
    ipcRenderer.on('monitor:endpoint', handler);
    return () => ipcRenderer.removeListener('monitor:endpoint', handler);
  },
  setBridgeState: (connected) => ipcRenderer.send('monitor:bridge-state', connected),
  getRelayInfo: () => ipcRenderer.invoke('relay:get-info'),
  setRelayEnabled: (enabled) => ipcRenderer.invoke('relay:set-enabled', enabled),
  rotateToken: () => ipcRenderer.invoke('relay:rotate-token'),
  onRelayInfo: (cb) => {
    const handler = (_e, info) => cb(info);
    ipcRenderer.on('relay:info', handler);
    return () => ipcRenderer.removeListener('relay:info', handler);
  },
  getSystemStatus: (snapshot) => ipcRenderer.invoke('system-status:get', snapshot || null),
  resyncSystemStatus: () => ipcRenderer.invoke('system-status:resync'),
  getTheme: () => ipcRenderer.invoke('theme:get'),
  setTheme: (theme) => ipcRenderer.invoke('theme:set', theme),
  minimize: () => ipcRenderer.send('window:minimize'),
  quit: () => ipcRenderer.send('window:close'),
});
