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
  getAbout: () => ipcRenderer.invoke('app:get-about'),
  getDesignSystem: () => ipcRenderer.invoke('design-system:get'),
  setDesignSystem: (payload) => ipcRenderer.invoke('design-system:set', payload || {}),
  onDesignSystemChanged: (cb) => {
    const handler = (_e, info) => cb(info);
    ipcRenderer.on('design-system:changed', handler);
    return () => ipcRenderer.removeListener('design-system:changed', handler);
  },
  getAgentCommand: () => ipcRenderer.invoke('agent-command:current'),
  sendAgentCommand: (payload) => ipcRenderer.invoke('agent-command:send', payload || {}),
  clearAgentCommand: () => ipcRenderer.invoke('agent-command:clear'),
  getAgentStatus: () => ipcRenderer.invoke('agent-command:status'),
  getAgentRuntimes: () => ipcRenderer.invoke('agent-command:runtimes'),
  setAgentRuntime: (runtime) => ipcRenderer.invoke('agent-command:set-runtime', { runtime }),
  hasCursorApiKey: () => ipcRenderer.invoke('agent-command:has-api-key'),
  setCursorApiKey: (apiKey) => ipcRenderer.invoke('agent-command:set-api-key', { apiKey }),
  onAgentCommandDelivery: (cb) => {
    const handler = (_e, info) => cb(info);
    ipcRenderer.on('agent-command:delivery', handler);
    return () => ipcRenderer.removeListener('agent-command:delivery', handler);
  },
  onAgentCommandStatus: (cb) => {
    const handler = (_e, info) => cb(info);
    ipcRenderer.on('agent-command:status', handler);
    return () => ipcRenderer.removeListener('agent-command:status', handler);
  },
  minimize: () => ipcRenderer.send('window:minimize'),
  quit: () => ipcRenderer.send('window:close'),
});
