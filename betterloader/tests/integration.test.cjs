const { test } = require('node:test'); const assert = require('node:assert/strict');
const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const vm = require('node:vm');
const { PluginInstaller } = require('../src/core/installer.js'); const { zipSync, strToU8 } = require('fflate');
function temp(t) { const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-integration-')); t.after(() => fs.rmSync(root, { recursive: true, force: true })); return root; }
test('two distinct preload module wrappers share one trusted bootstrap, not a CommonJS export', t => {
    const root = path.join(temp(t), process.platform === 'win32' ? '插件 #%' : '插件 #%\\名称');
    fs.mkdirSync(root); const source = path.resolve(__dirname, '..');
    fs.writeFileSync(path.join(root, 'a.js'), 'module.exports = 2;'); fs.writeFileSync(path.join(root, 'b.js'), 'module.exports = 3;');
    fs.writeFileSync(path.join(root, 'entry.js'), "global.result = require('./a.js') + require('./b.js');");
    const loader = { os: { platform: process.platform }, path: { root: source }, pluginOrder: ['example'], plugins: { example: { manifest: { slug: 'example' }, path: { injects: { preload: path.join(root, 'entry.js') } } } } };
    for (const allowed of [false, true]) {
        let requests = 0, snapshots = 0, renderer; const exposed = [];
        const isolated = vm.createContext({ console, process, Buffer, setImmediate, clearImmediate, window: { addEventListener() {} }, XMLHttpRequest: class {
            open(method, url) { requests++; this.method = method; const decoded = decodeURIComponent(new URL(url).pathname); this.file = process.platform === 'win32' ? decoded.slice(1) : decoded; }
            send() { this.status = fs.existsSync(this.file) ? 200 : 404; this.responseText = this.status === 200 && this.method === 'GET' ? fs.readFileSync(this.file, 'utf8') : ''; }
        } });
        isolated.global = isolated;
        const hostRequire = id => {
            assert.equal(id, 'electron');
            return {
                ipcRenderer: { sendSync() { snapshots++; return allowed ? loader : null; } },
                contextBridge: {
                    executeInMainWorld(call) { if (call.args) renderer = call.args[0]; return false; },
                    exposeInMainWorld(name) { exposed.push(name); }
                }
            };
        };
        for (const script of ['api.js', 'module.js']) {
            const body = fs.readFileSync(path.join(source, 'src/preload', script), 'utf8');
            const run = vm.runInContext('(function(module, require) {\n' + body + '\n})', isolated);
            run({ exports: {} }, hostRequire);
        }
        assert.equal(snapshots, 1); assert.equal(isolated[Symbol.for('BetterLoader.preload.environment')], undefined);
        assert.deepEqual(exposed, allowed ? ['LiteLoader'] : []);
        if (allowed) { assert.ok(requests > 0); assert.equal(isolated.result, 5); assert.equal(renderer, 'local://root/src/renderer.js'); }
        else { assert.equal(requests, 0); assert.equal(isolated.result, undefined); assert.equal(renderer, undefined); }
    }
});
test('restart recovers an interrupted directory swap before completing install', async t => {
    const root = temp(t); const installer = new PluginInstaller({ plugins: path.join(root, 'plugins'), data: path.join(root, 'data'), state: path.join(root, 'state') });
    function archive(version) { const file = path.join(root, version + '.zip'); fs.writeFileSync(file, zipSync({ 'manifest.json': strToU8(JSON.stringify({ manifest_version: 4, slug: 'example', name: 'Example', version, description: 'fixture', authors: [{ name: 'test' }], platform: ['win32'] })) })); return file; }
    await installer.stage(archive('1.0.0')); installer.applyPending(); await installer.stage(archive('2.0.0'));
    const state = installer.read(); const operation = state.pending.example; Object.assign(operation, { phase: 'prepared', destinationName: 'example', recoveryBackup: 'backups/example-interrupted', hadOriginal: true });
    fs.writeFileSync(installer.file, JSON.stringify(state)); fs.renameSync(path.join(installer.plugins, 'example'), path.join(installer.root, operation.recoveryBackup)); fs.renameSync(path.join(installer.root, operation.stage), path.join(installer.plugins, 'example'));
    installer.applyPending(); assert.equal(JSON.parse(fs.readFileSync(path.join(installer.plugins, 'example/manifest.json'))).version, '2.0.0'); assert.deepEqual(installer.read().pending, {});
});
