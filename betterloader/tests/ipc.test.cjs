const { test } = require('node:test'); const assert = require('node:assert/strict'); const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const vm = require('node:vm'); const { createRequire } = require('node:module'); const { EventEmitter } = require('node:events');
const { attachWindow } = require('../src/adapters/qqnt.js');
function hostFixture(t) {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-ipc-')); t.after(() => fs.rmSync(temp, { recursive: true, force: true })); fs.mkdirSync(path.join(temp, 'app')); fs.writeFileSync(path.join(temp, 'app/package.json'), JSON.stringify({ version: '9.9.23-42086' }));
    const handles = new Map(); const listeners = new Map(); let opened = 0;
    const app = new EventEmitter();
    const electron = { app, ipcMain: { handle: (name, handler) => handles.set(name, handler), on: (name, handler) => listeners.set(name, handler) }, protocol: { registerSchemesAsPrivileged() {} }, shell: { openExternal: async () => { opened++; }, openPath: async () => '' }, dialog: { showOpenDialog: async () => ({ canceled: true }), showMessageBox: async () => ({ response: 0 }) } };
    const source = path.resolve(__dirname, '../src/main/api.js'); const load = createRequire(source);
    const sandbox = { require: id => id === 'electron' ? electron : load(id), __dirname: path.dirname(source), process: { env: { LITELOADERQQNT_PROFILE: path.join(temp, 'profile') }, versions: process.versions, resourcesPath: temp, platform: 'win32' }, exports: {}, console: { error() {} }, Buffer, URL, Headers, Response, fetch, AbortSignal };
    vm.runInNewContext(fs.readFileSync(source, 'utf8'), sandbox);
    const contents = new EventEmitter(); contents.mainFrame = { url: 'app://./index.html' }; contents.send = () => {}; attachWindow({ webContents: contents }, { triggerHooks() {} });
    const event = { sender: contents, senderFrame: contents.mainFrame }; const invoke = (method, args) => handles.get('BetterLoader.invoke')(event, method, args);
    return { temp, electron, handles, listeners, event, invoke, sandbox, opened: () => opened };
}

test('QQ renderer fetch schemes retain the host schemes and the local plugin protocol at ready', t => {
    for (const [before, after] of [['app,appimg', 'app,appimg,local'], ['app,local,appimg', 'app,local,appimg'], ['', 'local']]) {
        const { electron } = hostFixture(t);
        const switches = new Map([['fetch-schemes', before]]);
        electron.app.commandLine = { getSwitchValue: name => switches.get(name), appendSwitch: (name, value) => switches.set(name, value) };
        electron.app.emit('ready');
        assert.deepEqual([...switches], [['fetch-schemes', after]]);
    }
});

test('reload confirms the same trusted QQ windows before applying the current queue', async t => {
    const { electron, event, invoke, sandbox, temp } = hostFixture(t);
    const { store } = sandbox.exports;
    let reloads = 0;
    const makeWindow = contents => {
        contents.isDestroyed = () => false;
        contents.reloadIgnoringCache = () => { reloads++; };
        return { isDestroyed: () => false, webContents: contents };
    };
    const first = makeWindow(event.sender);
    const second = makeWindow(new EventEmitter());
    second.webContents.mainFrame = { url: 'app://./settings.html' };
    attachWindow(second);
    const foreign = makeWindow(new EventEmitter());
    foreign.webContents.mainFrame = { url: 'https://untrusted.invalid' };
    attachWindow(foreign);
    let windows = [first, foreign];
    electron.BrowserWindow = { getAllWindows: () => windows };
    const stage = async (slug, injects, version = '1', dependencies = []) => {
        const dir = fs.mkdtempSync(path.join(temp, 'plugin-'));
        fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({
            manifest_version: 4, name: slug, slug, version, description: 'fixture', platform: ['win32'],
            authors: [{ name: 'Test' }], injects, dependencies
        }));
        for (const file of Object.values(injects)) fs.writeFileSync(path.join(dir, file), '/* fixture */');
        await store.stagePlugin(path.join(dir, 'manifest.json'));
    };
    const reload = () => invoke('plugin.reload', []);
    await stage('theme', { renderer: 'theme.js' });
    assert.equal(await reload(), false);
    assert.equal(store.operations().pending.theme.type, 'install');
    assert.equal(reloads, 0);
    electron.dialog.showMessageBox = async () => { windows = [second, foreign]; return { response: 1 }; };
    await assert.rejects(reload(), /窗口已变化/);
    assert.deepEqual(Object.keys(sandbox.LiteLoader.plugins), []);
    electron.dialog.showMessageBox = async () => { store.setEnabled('theme', false); return { response: 1 }; };
    await assert.rejects(reload(), /请重新确认/);
    assert.equal(reloads, 0);
    store.setEnabled('theme', true);
    windows = [first, second, foreign];
    electron.dialog.showMessageBox = async () => ({ response: 1 });
    assert.equal(await reload(), true);
    assert.deepEqual(store.operations().pending, {});
    assert.equal(sandbox.LiteLoader.plugins.theme.status, 'ready');
    assert.equal(reloads, 2);
    await stage('theme', { preload: 'preload.js' }, '2');
    await reload();
    assert.equal(sandbox.LiteLoader.plugins.theme.manifest.version, '2');
    await store.rollback('theme');
    await reload();
    assert.equal(sandbox.LiteLoader.plugins.theme.manifest.version, '1');
    store.setEnabled('theme', false);
    await reload();
    assert.equal(sandbox.LiteLoader.plugins.theme.status, 'disabled');
    store.setEnabled('theme', true);
    await reload();
    assert.equal(sandbox.LiteLoader.plugins.theme.status, 'ready');
    await stage('worker', { main: 'index.js' }, '1', ['theme']);
    await stage('other', { renderer: 'index.js' });
    const before = reloads;
    assert.deepEqual((await reload()).restartRequired, ['worker']);
    assert.deepEqual(Object.keys(store.operations().pending).sort(), ['other', 'worker']);
    assert.equal(reloads, before);
    store.applyPending();
    sandbox.LiteLoader.plugins = store.plan('win32', false).plugins;
    store.setEnabled('theme', false);
    assert.ok((await reload()).restartRequired.includes('worker'));
    store.setEnabled('theme', true);
    await store.deletePlugin('other', [true, true]);
    assert.ok((await reload()).restartRequired.includes('other'));
    await store.cancel('other');
    await store.deletePlugin('other', [true, false]);
    await reload();
    assert.equal(sandbox.LiteLoader.plugins.other, undefined);
    sandbox.process.env.BETTERLOADER_SAFE_MODE = '1';
    await assert.rejects(reload(), /安全模式/);
});

test('legacy settings fetch reads plugin HTML through the guarded session protocol', async t => {
    const { sandbox, electron } = hostFixture(t);
    const { plugins, data } = sandbox.LiteLoader.path;
    const file = path.join(plugins, 'example', 'src', 'settings.html');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '<section>Plugin settings</section>');
    const handlers = new Map();
    sandbox.exports.protocolRegister({ handle: (scheme, fn) => handlers.set(scheme, fn) });
    const handle = handlers.get('local');
    electron.net = { fetch: async url => new Response(await fs.promises.readFile(new URL(url))) };
    const request = (url, origin = 'app://.', method = 'GET') => handle({ method, url, headers: new Headers({ origin }) });
    const url = 'local:///' + file;
    const response = await request(url);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'app://.');
    assert.equal(await response.text(), '<section>Plugin settings</section>');
    assert.equal((await request(url, 'https://example.invalid')).status, 403);
    assert.equal((await request(url, 'app://.', 'POST')).status, 405);
    assert.equal((await request('local:///' + path.join(data, 'example', 'config.json'))).status, 404);
});

test('synchronous IPC sends exactly one reply for snapshots, configuration and rejected requests', t => {
    const { event, listeners } = hostFixture(t);
    const handle = listeners.get('LiteLoader.LiteLoader.LiteLoader');
    function send(method, args, source = event) {
        const replies = [];
        handle({ ...source, set returnValue(value) { replies.push(value); } }, method, args);
        assert.equal(replies.length, 1, 'Electron delivers the first assignment to returnValue');
        return replies[0];
    }
    assert.equal(send([], []).versions.liteloader, require('../package.json').version);
    assert.equal(send(['api','config','set'], ['sample', { x: 42 }]), true);
    assert.equal(send(['api','config','get'], ['sample']).x, 42);
    assert.equal(send(['api','config','get'], ['../invalid']), null);
    assert.equal(send(['api','plugin','install'], ['sample']), null);
    assert.equal(send(null, []), null);
    assert.equal(send([], [], { ...event, senderFrame: {} }), null);
});

test('main/preload IPC contract: asynchronous UI, one bootstrap snapshot, explicit allowlist', async t => {
    const { temp, handles, listeners, event, invoke, sandbox, opened } = hostFixture(t);
    let syncCalls = 0; const exposed = {};
    const preload = { exports: {} };
    vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../src/preload/api.js'), 'utf8'), { module: preload, require: () => ({ ipcRenderer: { sendSync(channel, method, args) { syncCalls++; const query = { ...event }; listeners.get(channel)(query, method, args); return query.returnValue; }, invoke: (channel, method, args) => { assert.equal(channel, 'BetterLoader.invoke'); return invoke(method, args); } }, contextBridge: { executeInMainWorld: () => false, exposeInMainWorld: (name, value) => { exposed[name] = value; } } }) });
    await exposed.LiteLoader.api.config.set('example', { value: 42 }); assert.equal((await exposed.LiteLoader.api.config.get('example', {})).value, 42); assert.equal(syncCalls, 1);
    await assert.rejects(invoke('__proto__', []), /无效/); await assert.rejects(invoke('path.root', []), /无效/);
    await assert.rejects(handles.get('BetterLoader.invoke')({ sender: event.sender, senderFrame: {} }, 'config.get', ['example']), /无效/);
    await assert.rejects(invoke('openExternal', ['file:///private']), /HTTP/); assert.equal(opened(), 0);
    assert.equal(await invoke('plugin.delete', ['example', [true, true]]), false);
    await invoke('plugin.disable', ['example', false]); assert.ok((await invoke('status', [])).config.disabled_plugins.includes('example'));
    assert.equal(await exposed.LiteLoader.api.plugin.setGlobalEnabled(false), true);
    const updated = await exposed.LiteLoader.api.status();
    assert.equal(updated.config.enable_plugins, false);
    assert.deepEqual(Array.from(updated.config.disabled_plugins), ['example']);
    await assert.rejects(exposed.LiteLoader.api.plugin.setGlobalEnabled('false'), /布尔/);
    await invoke('plugin.disable', ['example', true]); assert.equal((await invoke('status', [])).config.disabled_plugins.includes('example'), false);
    const { api } = exposed.LiteLoader;
    assert.equal(await api.config.setAsync('example', { value: 43 }), true);
    assert.equal((await api.config.get('example')).value, 43);
    assert.equal(await api.plugin.install(path.join(temp, 'test.zip')), false);
    assert.equal(await api.plugin.chooseInstall(), null);
    assert.equal(await api.plugin.delete('example', [false, false]), true);
    assert.equal(await api.plugin.cancel('example'), true);
    await assert.rejects(api.plugin.rollback('example'), /没有可回退版本/);
    assert.equal(await api.plugin.setEnabled('example', true), true);
    assert.equal(await api.plugin.disable('example'), true);
    assert.equal((await api.catalog.list()).schemaVersion, 1);
    assert.equal(await api.openPath(temp), true);
    await api.openExternal('https://example.invalid/');
    assert.equal(opened(), 1);
    sandbox.LiteLoader.plugins.example = {};
    assert.equal(await api.diagnostics.report('example', 'renderer', 'fixture'), true);
    const records = sandbox.LiteLoader.api.diagnostics.list();
    records.at(-1).message = 'modified copy';
    const status = await api.status();
    assert.equal(status.diagnostics.at(-1).message, 'fixture');
    assert.equal(status.plugins.example.runtimeErrors[0], 'renderer: fixture');
    assert.equal(syncCalls, 1);
});

test('global off defers discovery until management requests status, without activating plugins', async t => {
    const { sandbox, invoke, event, listeners } = hostFixture(t);
    const { store } = sandbox.exports;
    const paths = sandbox.LiteLoader.path;
    const installed = path.join(paths.plugins, 'installed-under-another-name');
    fs.mkdirSync(installed);
    fs.writeFileSync(path.join(installed, 'manifest.json'), JSON.stringify({
        manifest_version: 4, name: 'Sample', slug: 'sample', version: '1', description: 'fixture',
        platform: ['win32'], authors: [{ name: 'Test' }], injects: { main: 'main.js' }
    }));
    fs.writeFileSync(path.join(installed, 'main.js'), '');
    fs.mkdirSync(path.join(paths.plugins, 'broken'));
    fs.writeFileSync(path.join(paths.plugins, 'broken/manifest.json'), '{');
    store.setGlobalEnabled(false);

    let scans = 0;
    const root = require('../src/core/paths.js').canonicalPath(paths.plugins);
    const readdir = fs.readdirSync;
    t.mock.method(fs, 'readdirSync', (dir, ...args) => {
        if (path.relative(root, dir) === '') scans++;
        return readdir(dir, ...args);
    });
    const source = path.resolve(__dirname, '../src/main.js');
    const load = createRequire(source);
    const loadedEntries = [];
    vm.runInNewContext(fs.readFileSync(source, 'utf8'), {
        LiteLoader: sandbox.LiteLoader, process: sandbox.process, console, performance, qwqnt: {},
        require(id) {
            if (id === './main/api.js') return sandbox.exports;
            if (id === './main/hook.js') return { installHook() {} };
            if (path.isAbsolute(id)) loadedEntries.push(id);
            return load(id);
        }
    });
    const bootstrap = () => {
        const request = { ...event };
        listeners.get('LiteLoader.LiteLoader.LiteLoader')(request, [], []);
        return request.returnValue;
    };
    const report = JSON.parse(fs.readFileSync(path.join(paths.profile, '.betterloader/boot.json')));
    assert.equal(report.pluginDiscoveryDeferred, true);
    assert.deepEqual(report.plugins, []);
    assert.deepEqual(report.diagnostics, []);
    assert.deepEqual(loadedEntries, []);
    assert.deepEqual(Object.keys(bootstrap().plugins), []);
    assert.deepEqual(Array.from(bootstrap().pluginOrder), []);
    assert.equal(scans, 0);

    // The request to enable applies next boot, even if it precedes the first scan.
    await invoke('plugin.setGlobalEnabled', [true]);
    const first = await invoke('status', []);
    assert.equal(scans, 1);
    assert.equal(first.config.enable_plugins, true);
    assert.deepEqual(Array.from(first.pluginOrder), ['sample']);
    assert.equal(first.plugins.sample.reason, '已关闭全局加载');
    assert.equal(first.plugins.sample.disabled, true);
    assert.equal(first.diagnostics.filter(d => d.source === 'scan:broken').length, 1);

    first.plugins.sample.status = 'changed-copy';
    await invoke('plugin.delete', ['sample', [true, false]]);
    const next = await invoke('status', []);
    assert.equal(next.plugins.sample.status, 'disabled');
    assert.equal(next.operations.pending.sample.type, 'remove');
    assert.equal(await invoke('plugin.cancel', ['sample']), true);
    assert.deepEqual(Object.keys(bootstrap().plugins), []);
    assert.equal(scans, 1);

    const restarted = store.plan('win32', false);
    assert.equal(restarted.plugins.sample.status, 'ready');
    assert.equal(store.getDeferredInventory(), undefined);
    assert.equal(scans, 2);
});
