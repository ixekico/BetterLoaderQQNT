const path = require('node:path');
const { protocolRegister } = require('./api.js');
const { Runtime } = require('./runtime.js');
const { attachWindow } = require('../adapters/qqnt.js');
const sessions = new WeakSet();
const constructors = new WeakMap();
function proxyWindow(target) {
    if (constructors.has(target)) return constructors.get(target);
    const wrapped = new Proxy(target, { construct(Target, args, NewTarget) {
        Runtime.triggerHooks('onBrowserWindowCreating', [Target, args, NewTarget]);
        const window = Reflect.construct(Target, args, NewTarget);
        attachWindow(window);
        protocolRegister(window.webContents.session.protocol);
        const files = ['api.js', 'module.js'].map(file => path.join(LiteLoader.path.root, 'src/preload', file));
        if (typeof window.webContents._getPreloadPaths === 'function') {
            const original = window.webContents._getPreloadPaths;
            window.webContents._getPreloadPaths = function (...args) { return [...new Set([...files, ...Reflect.apply(original, this, args)])]; };
        }
        const session = window.webContents.session;
        if (!sessions.has(session) && typeof session.getPreloadScripts === 'function') {
            sessions.add(session);
            const original = session.getPreloadScripts;
            session.getPreloadScripts = function (...args) {
                const scripts = Reflect.apply(original, this, args);
                return [...files.map(filePath => ({ filePath, type: 'frame' })), ...scripts.filter(script => !files.includes(script.filePath))];
            };
        }
        Runtime.triggerHooks('onBrowserWindowCreated', [window]);
        return window;
    } });
    constructors.set(target, wrapped); return wrapped;
}
exports.installHook = () => {
    const cached = require.cache.electron;
    if (!cached) throw new Error('宿主 Electron 模块入口不受支持');
    require.cache.electron = new Proxy(cached, { get(target, property, receiver) {
        const value = Reflect.get(target, property, receiver);
        if (property !== 'exports') return value;
        return new Proxy(value, { get(exports, key, receiver) {
            const result = Reflect.get(exports, key, receiver);
            return key === 'BrowserWindow' ? proxyWindow(result) : result;
        } });
    } });
};
