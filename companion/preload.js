const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('companionApi', {
  getSession: () => ipcRenderer.invoke('companion:getSession'),
  generate: (prompt, theme, opts = {}) =>
    ipcRenderer.invoke('companion:generate', {
      prompt,
      theme,
      refine: Boolean(opts.refine),
      priorPrompt: opts.priorPrompt || null,
      priorMessages: opts.priorMessages || null,
    }),
  runFlow: (flowId, theme) => ipcRenderer.invoke('companion:runFlow', { flowId, theme }),
  buildPreview: (messages, theme, flowId) =>
    ipcRenderer.invoke('companion:buildPreview', { messages, theme, flowId }),
  applyCode: (code, theme, priorMessages) =>
    ipcRenderer.invoke('companion:applyCode', {
      code,
      theme,
      priorMessages: priorMessages || null,
    }),
  getSettings: () => ipcRenderer.invoke('companion:getSettings'),
  saveSettings: (partial) => ipcRenderer.invoke('companion:saveSettings', partial),
  getTheme: () => ipcRenderer.invoke('companion:theme:get'),
  setTheme: (theme) => ipcRenderer.invoke('companion:theme:set', theme),
  validate: (messages) => ipcRenderer.invoke('companion:validate', { messages }),
  onSession: (cb) => {
    const handler = (_e, session) => cb(session);
    ipcRenderer.on('companion:session', handler);
    return () => ipcRenderer.removeListener('companion:session', handler);
  },
  minimize: () => ipcRenderer.send('companion:minimize'),
  close: () => ipcRenderer.send('companion:close'),
});
