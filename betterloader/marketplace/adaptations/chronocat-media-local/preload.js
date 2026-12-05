const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('betterLoaderLocalSilk', {
    encode: wav => ipcRenderer.invoke('BetterLoader.plugin:chronocat-media-local:encode',wav)
});
