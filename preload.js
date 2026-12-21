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
  getInspectionSnapshot: (snapshot) => ipcRenderer.invoke('inspection:snapshot', snapshot || null),
  resyncSystemStatus: () => ipcRenderer.invoke('system-status:resync'),
  dismissUntracked: (entries) => ipcRenderer.invoke('system-status:dismiss-untracked', entries || []),
  listDismissedUntracked: () => ipcRenderer.invoke('system-status:list-dismissed'),
  clearDismissedUntracked: () => ipcRenderer.invoke('system-status:clear-dismissed'),
  fixLiveDrifts: (payload) => ipcRenderer.invoke('system-status:fix-live-drifts', payload || {}),
  getTheme: () => ipcRenderer.invoke('theme:get'),
  setTheme: (theme) => ipcRenderer.invoke('theme:set', theme),
  getAlwaysOnTop: () => ipcRenderer.invoke('window:get-always-on-top'),
  setAlwaysOnTop: (enabled) => ipcRenderer.invoke('window:set-always-on-top', enabled),
  getAbout: () => ipcRenderer.invoke('app:get-about'),
  getDesignSystem: (snapshot) => ipcRenderer.invoke('design-system:get', snapshot || null),
  setDesignSystem: (payload) => ipcRenderer.invoke('design-system:set', payload || {}),
  onDesignSystemChanged: (cb) => {
    const handler = (_e, info) => cb(info);
    ipcRenderer.on('design-system:changed', handler);
    return () => ipcRenderer.removeListener('design-system:changed', handler);
  },
  minimize: () => ipcRenderer.send('window:minimize'),
  quit: () => ipcRenderer.send('window:close'),
});
