const { ipcRenderer, contextBridge } = require('electron');
const handoff = Symbol.for('BetterLoader.preload.environment');
delete globalThis[handoff];
// One synchronous snapshot preserves v4 startup timing; UI actions are asynchronous.
const snapshot = ipcRenderer.sendSync('LiteLoader.LiteLoader.LiteLoader', [], []);
const invoke = (method, ...args) => ipcRenderer.invoke('BetterLoader.invoke', method, args);
const api = {
    diagnostics: { report: (slug, phase, message) => invoke('diagnostics.report', slug, phase, message) },
    config: { get: (...args) => invoke('config.get', ...args), set: (...args) => invoke('config.set', ...args), setAsync: (...args) => invoke('config.set', ...args) },
    plugin: {
        ...Object.fromEntries(['install', 'delete', 'disable', 'setEnabled', 'setGlobalEnabled', 'rollback', 'cancel', 'chooseInstall'].map(name => [name, (...args) => invoke(`plugin.${name}`, ...args)])),
        reload: () => navigator.userActivation.isActive ? invoke('plugin.reload') : Promise.reject(new Error('请点击重载插件按钮'))
    },
    catalog: { list: () => invoke('catalog.list') },
    market: {
        list: () => invoke('market.list'),
        install: (slug, digest) => navigator.userActivation.isActive ? invoke('market.install', slug, digest) :
            Promise.reject(new Error('请点击市场中的安装按钮'))
    },
    status: () => invoke('status'), openExternal: value => invoke('openExternal', value), openPath: value => invoke('openPath', value)
};
if (snapshot) {
    module.exports.LiteLoader = { ...snapshot, api };
    if (!contextBridge.executeInMainWorld({ func: () => 'LiteLoader' in globalThis })) contextBridge.exposeInMainWorld('LiteLoader', module.exports.LiteLoader);
    // The next preload runs in this isolated world, not in this CJS module.
    globalThis[handoff] = module.exports.LiteLoader;
}
