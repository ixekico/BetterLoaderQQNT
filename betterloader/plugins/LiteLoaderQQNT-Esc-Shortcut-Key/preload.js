const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('betterEscape', { hide: () => ipcRenderer.invoke('BetterLoader.plugin:LiteLoaderQQNT-Esc-Shortcut-Key:hide') });
