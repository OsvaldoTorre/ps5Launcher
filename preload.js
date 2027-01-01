const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  isFullscreen: () => ipcRenderer.invoke('window:is-fullscreen'),
  toggleFullscreen: () => ipcRenderer.invoke('window:toggle-fullscreen'),
  getGames: () => ipcRenderer.invoke('games:get'),
  rescan: () => ipcRenderer.invoke('games:rescan'),
  launch: id => ipcRenderer.invoke('game:launch', id),
  getSystem: () => ipcRenderer.invoke('system:get'),
  openStore: id => ipcRenderer.invoke('store:open', id),
  getExplore: () => ipcRenderer.invoke('explore:get'),
  getStoreDeals: () => ipcRenderer.invoke('store:deals:get'),
  openExploreItem: item => ipcRenderer.invoke('explore:open', item),
  getProfile: () => ipcRenderer.invoke('profile:get'),
  saveProfile: data => ipcRenderer.invoke('profile:save', data),
  pickAvatar: () => ipcRenderer.invoke('profile:avatar'),
  pickExe: () => ipcRenderer.invoke('game:pick-exe'),
  pickImage: () => ipcRenderer.invoke('game:pick-image'),
  addGame: data => ipcRenderer.invoke('game:add', data),
  updateGame: data => ipcRenderer.invoke('game:update', data),
  removeGame: id => ipcRenderer.invoke('game:remove', id)
});
