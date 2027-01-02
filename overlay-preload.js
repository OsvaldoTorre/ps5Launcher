// Puente de la superposición multitarea (botón guía).
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('overlayApi', {
  getState: () => ipcRenderer.invoke('multitask:state'),
  action: (action, id) => ipcRenderer.invoke('overlay:action', action, id),
  onState: fn => ipcRenderer.on('overlay:state', (_e, state) => fn(state)),
  onShow: fn => ipcRenderer.on('overlay:show', () => fn()),
  recordingChunk: data => ipcRenderer.invoke('overlay:recording-chunk', data)
});
