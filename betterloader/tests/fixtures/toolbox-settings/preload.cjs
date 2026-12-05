const { contextBridge, ipcRenderer } = require('electron');
const snapshot = ipcRenderer.sendSync('fixture:snapshot');
const config = {
    get: (slug, defaults) => ipcRenderer.invoke('fixture:config:get', slug, defaults),
    set: (slug, value) => ipcRenderer.invoke('fixture:config:set', slug, value)
};
contextBridge.exposeInMainWorld('LiteLoader', {
    ...snapshot, api: { config, diagnostics: { report: (slug, phase, message) => ipcRenderer.invoke('fixture:report', message) } }
});
// No account session starts. An existing QQ process can still have the old main module.
const noop = () => {};
contextBridge.exposeInMainWorld('lite_tools', {
    getOptions: (forSettings = false) => ipcRenderer.sendSync('LiteLoader.lite_tools.getOptions', forSettings),
    updateOptions: fn => ipcRenderer.on('LiteLoader.lite_tools.updateOptions', (_event, options) => fn({}, options)),
    updateStyle: noop, updateGlobalStyle: noop, updateSettingStyle: noop, updateEvent: noop, windowOnload: noop,
    getWebContentId: () => 1, getFrameworkType: () => 'liteloader', onSystemAccentColorChanged: noop,
    getRecallListNum: () => 0, onUpdateRecallListNum: noop, updateProxyStatus: noop,
    onToast: noop, clearToast: noop, onDownloadTgStickerEvent: noop, updateLocalEmoticonsConfig: noop,
    checkUpdate: async () => ({ tag_name: 'v2.33.14' }),
    setOptions: value => ipcRenderer.send('LiteLoader.lite_tools.setOptions', value)
});
