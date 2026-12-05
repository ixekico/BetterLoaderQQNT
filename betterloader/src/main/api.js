const fs = require('node:fs');
const path = require('node:path');
const { fileURLToPath } = require('node:url');
const { isInside } = require('../core/paths.js');
const electron = require('electron');
const { createProfileStore } = require('./store.js');
const { resolveResource } = require('../core/resource.js');
const { webURL, localPath } = require('../core/open.js');
const { isTrusted } = require('../adapters/qqnt.js');
const root = path.resolve(__dirname, '../..');
const profile = process.env.LITELOADERQQNT_PROFILE || (globalThis.qwqnt ? path.join(qwqnt.framework.paths.data, 'LiteLoader') : root);
const diagnostics = [];
function report(error, source) {
    const message = String(error?.message ?? error).slice(0, 1024);
    diagnostics.push({ source, message, time: new Date().toISOString() });
    if (diagnostics.length > 100) diagnostics.shift();
    console.error(`[BetterLoader:${source}]`, message);
}
function listDiagnostics() {
    return diagnostics.map(entry => ({ ...entry }));
}
const packages = { liteloader: require('../../package.json'), qqnt: require(path.join(process.resourcesPath, 'app/package.json')) };
const LiteLoader = {
    plugins: Object.create(null), pluginOrder: [],
    path: { root, profile, data: path.join(profile, 'data'), plugins: path.join(profile, 'plugins') },
    package: packages,
    versions: { liteloader: packages.liteloader.version, qqnt: packages.qqnt.version, electron: process.versions.electron, node: process.versions.node, chrome: process.versions.chrome },
    os: { platform: process.platform }, api: {}
};
// Plugins are trusted local code; stack-string checks are not a sandbox.
Object.defineProperty(globalThis, 'LiteLoader', { value: LiteLoader, configurable: true });
const store = createProfileStore(LiteLoader.path, report);
LiteLoader.api.diagnostics = { report, list: listDiagnostics };
LiteLoader.api.host = { isTrusted };
LiteLoader.api.ipc = { handle(slug, handlers) {
    require('../core/paths.js').assertSlug(slug);
    for (const [name, handler] of Object.entries(handlers)) {
        if (!/^[a-zA-Z][a-zA-Z0-9]*$/.test(name)) throw new Error('无效插件接口名');
        electron.ipcMain.handle(`BetterLoader.plugin:${slug}:${name}`, (event, ...args) => {
            if (!isTrusted(event) || args.length > 5) throw new Error('拒绝插件接口请求');
            return handler(event, ...args);
        });
    }
} };
LiteLoader.api.config = { get: store.getPluginConfig, set: store.setPluginConfig, setAsync: store.setPluginConfigAsync };
LiteLoader.api.plugin = { install: store.installPlugin, delete: store.deletePlugin, disable: store.disablePlugin, setEnabled: store.setEnabled, setGlobalEnabled: store.setGlobalEnabled, rollback: store.rollback, cancel: store.cancel };
LiteLoader.api.openExternal = value => electron.shell.openExternal(webURL(value));
LiteLoader.api.openPath = async value => { const error = await electron.shell.openPath(localPath(value)); if (error) throw new Error(error); return true; };
function snapshot({ plugins = LiteLoader.plugins, order = LiteLoader.pluginOrder } = {}) {
    return JSON.parse(JSON.stringify({
        path: LiteLoader.path, package: LiteLoader.package, versions: LiteLoader.versions, os: LiteLoader.os,
        plugins, pluginOrder: order, metrics: LiteLoader.metrics || null
    }));
}
let market;
function marketplace() {
    if (!market) {
        const directory = fs.existsSync(path.join(root, 'tools/release.cjs')) ? 'dist/marketplace' : 'marketplace';
        market = require('./marketplace.js').createMarketplace({
            directory: path.join(root, directory), endpoint: process.env.BETTERLOADER_MARKET_URL, platform: process.platform,
            stage: store.stageMarketPlugin,
            inventory: () => ({ plugins: store.getDeferredInventory()?.plugins || LiteLoader.plugins, pending: store.operations().pending })
        });
    }
    return market;
}
let reloading = false;
async function reloadPlugins() {
    if (reloading) throw new Error('正在重载插件。');
    reloading = true;
    const windows = () => electron.BrowserWindow.getAllWindows()
        .filter(win => !win.isDestroyed() && !win.webContents.isDestroyed())
        .map(win => win.webContents)
        .filter(contents => isTrusted({ sender: contents, senderFrame: contents.mainFrame }));
    const plan = confirmed => store.windowReload(LiteLoader.plugins, process.platform, process.env.BETTERLOADER_SAFE_MODE === '1', confirmed);
    try {
        const before = plan();
        if (before.restartRequired) return before;
        const original = new Map(windows().map(contents => [contents, contents.mainFrame.url]));
        if (!original.size) throw new Error('没有可重载的 QQ 窗口。');
        if ([...original.values()].some(url => url.startsWith('file:') && isInside(LiteLoader.path.plugins, fileURLToPath(url)))) {
            throw new Error('请先关闭插件打开的独立页面，再重载 QQ 窗口。');
        }
        const answer = await electron.dialog.showMessageBox({
            type: 'question', buttons: ['取消', '重载窗口'], defaultId: 0, cancelId: 0,
            message: '应用插件变更并重载 QQ 窗口？',
            detail: `将刷新 ${original.size} 个窗口。未发送的草稿可能丢失，请先保存正在编辑的内容。`
        });
        if (answer.response !== 1) return false;
        const targets = windows();
        if (targets.length !== original.size || targets.some(contents => original.get(contents) !== contents.mainFrame.url)) {
            throw new Error('QQ 窗口已变化，请重新确认。');
        }
        const result = plan(before.fingerprint);
        if (result.restartRequired) return result;
        LiteLoader.plugins = result.plugins;
        LiteLoader.pluginOrder = result.order;
        for (const contents of targets) {
            if (!contents.isDestroyed()) contents.reloadIgnoringCache();
        }
        if (result.remaining.length) {
            await electron.dialog.showMessageBox({
                type: 'warning', message: '部分插件操作仍待处理',
                detail: result.remaining.join('、') + '。可在「诊断与恢复」查看原因。'
            });
        }
        return true;
    } finally { reloading = false; }
}
const methods = {
    'diagnostics.report': (slug, phase, message) => {
        if (!Object.hasOwn(LiteLoader.plugins, slug) || !['preload', 'renderer'].includes(phase) || typeof message !== 'string') throw new Error('无效插件诊断');
        const plugin = LiteLoader.plugins[slug];
        plugin.runtimeErrors = [...(plugin.runtimeErrors || []), `${phase}: ${message.slice(0, 1000)}`].slice(-5);
        report(new Error(message.slice(0, 1000)), `${slug}:${phase}`); return true;
    },
    'config.get': store.getPluginConfig,
    'config.set': store.setPluginConfigAsync,
    'plugin.install': async file => {
        if (typeof file !== 'string' || !path.isAbsolute(file)) throw new Error('请选择本地插件文件');
        const answer = await electron.dialog.showMessageBox({ type: 'question', buttons: ['取消', '暂存插件'], defaultId: 0, cancelId: 0, message: '暂存这个本地插件？下次启动时插件将以宿主权限运行。', detail: file });
        return answer.response === 1 && store.installPlugin(file);
    },
    'plugin.disable': store.disablePlugin,
    'plugin.setEnabled': store.setEnabled,
    'plugin.setGlobalEnabled': store.setGlobalEnabled,
    'plugin.cancel': store.cancel,
    'plugin.rollback': store.rollback,
    'plugin.reload': reloadPlugins,
    'plugin.delete': async (slug, flags = [true, false]) => {
        if (flags[1]) {
            const answer = await electron.dialog.showMessageBox({ type: 'warning', buttons: ['取消', '删除插件数据'], defaultId: 0, cancelId: 0, message: `确认在重启后删除 ${slug} 的插件数据？`, detail: '这不会清理 QQ 聊天记录。此操作不可撤销。' });
            if (answer.response !== 1) return false;
        }
        return store.deletePlugin(slug, flags);
    },
    'plugin.chooseInstall': async () => {
        const choice = await electron.dialog.showOpenDialog({ title: '安装本地插件', filters: [{ name: '插件包', extensions: ['zip', 'json'] }], properties: ['openFile'] });
        return choice.canceled ? null : store.stagePlugin(choice.filePaths[0]);
    },
    'catalog.list': () => JSON.parse(fs.readFileSync(path.join(root, 'catalog/index.json'), 'utf8')),
    'market.list': () => marketplace().list(),
    'market.install': (slug, digest) => marketplace().install(slug, digest),
    'openExternal': value => LiteLoader.api.openExternal(value),
    'openPath': value => LiteLoader.api.openPath(value),
    'status': () => ({
        ...snapshot(store.getDeferredInventory()),
        diagnostics: listDiagnostics(), operations: store.operations(), config: store.coreConfig(),
        safeMode: process.env.BETTERLOADER_SAFE_MODE === '1'
    })
};
electron.ipcMain.handle('BetterLoader.invoke', async (event, method, args = []) => {
    if (!isTrusted(event) || typeof method !== 'string' || !Object.hasOwn(methods, method) || !Array.isArray(args) || args.length > 5) throw new Error('拒绝无效接口请求');
    try { return await methods[method](...args); } catch (error) { report(error, method); throw error; }
});
const legacyConfig = { 'api.config.get': store.getPluginConfig, 'api.config.set': store.setPluginConfig };
electron.ipcMain.on('LiteLoader.LiteLoader.LiteLoader', (event, method, args) => {
    let reply = null;
    if (Array.isArray(method) && Array.isArray(args) && isTrusted(event)) {
        let source = 'snapshot';
        try {
            if (method.length === 0) reply = snapshot();
            else {
                source = method.join('.');
                if (Object.hasOwn(legacyConfig, source)) reply = legacyConfig[source](...args);
            }
        } catch (error) { report(error, source); }
    }
    // Electron sends the synchronous reply as soon as this setter is called.
    event.returnValue = reply;
});
electron.protocol.registerSchemesAsPrivileged([{ scheme: 'local', privileges: { standard: false, allowServiceWorkers: false, supportFetchAPI: true, corsEnabled: true, stream: true, bypassCSP: false } }]);
// QQ sets its own fetch-schemes after protocol registration, before it creates renderers.
electron.app.once('ready', () => {
    const commandLine = electron.app.commandLine;
    const schemes = commandLine.getSwitchValue('fetch-schemes').split(',').filter(Boolean);
    if (!schemes.includes('local')) commandLine.appendSwitch('fetch-schemes', [...schemes, 'local'].join(','));
});
const registered = new WeakSet();
exports.protocolRegister = protocol => {
    if (registered.has(protocol)) return;
    registered.add(protocol);
    protocol.handle('local', async request => {
        try {
            if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405 });
            const origin = request.headers.get('origin');
            if (/^https?:/i.test(origin || '') || /^https?:/i.test(request.referrer || '')) return new Response('网页不能读取本地插件资源', { status: 403 });
            const blocked = [LiteLoader.path.data, path.join(profile, '.betterloader'), path.join(root, '.git')];
            const response = await electron.net.fetch(resolveResource(request.url, { root, profile }, blocked, [path.join(root, 'src'), LiteLoader.path.plugins]), { method: request.method });
            const headers = new Headers(response.headers); if (origin) headers.set('Access-Control-Allow-Origin', origin);
            return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
        }
        catch (error) { return new Response(error.message, { status: 404 }); }
    });
};
exports.report = report;
exports.store = store;
