const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('betterPin', {
    get: () => ipcRenderer.invoke('BetterLoader.plugin:window_on_top:get'),
    toggle: () => ipcRenderer.invoke('BetterLoader.plugin:window_on_top:toggle')
});
