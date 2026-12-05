const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');

const plugins = path.resolve(__dirname, '../plugins');
const ids = ['brevity-btn', 'custom_css', 'LiteLoaderQQNT-Esc-Shortcut-Key', 'mspring-theme', 'qr_code', 'window_on_top'];

test('six maintained plugin packages include attribution, upstream version and real entry points', () => {
    for (const slug of ids) {
        const dir = path.join(plugins, slug);
        const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json')));
        const upstream = JSON.parse(fs.readFileSync(path.join(dir, 'UPSTREAM.json')));
        assert.equal(manifest.manifest_version, 4);
        assert.deepEqual(new Set(manifest.platform), new Set(['win32', 'linux', 'darwin']));
        assert.equal(manifest.slug, slug);
        assert.notEqual(manifest.version, upstream.version);
        assert.match(upstream.commit, /^[a-f\d]{40}$/);
        assert.ok(manifest.authors.length);
        for (const file of [...Object.values(manifest.injects), 'LICENSE', 'NOTICE.md', 'README.md']) {
            assert.ok(fs.statSync(path.join(dir, file)).size > 0, slug + '/' + file);
        }
        const readme = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
        assert.ok(readme.includes('github.com/' + upstream.repo));
    }
});

function makeBridge(slug) {
    const handlers = new Map();
    const windows = new Map();
    const dir = path.join(plugins, slug);
    const run = (filename, electron, extra) => vm.runInNewContext(fs.readFileSync(path.join(dir, filename), 'utf8'), {
        require(name) { assert.equal(name, 'electron'); return electron; }, ...extra
    }, { filename: path.join(dir, filename) });
    run('main.js', { BrowserWindow: { fromWebContents: sender => windows.get(sender) } }, {
        LiteLoader: { api: { ipc: { handle(id, methods) {
            assert.equal(id, slug);
            for (const [name, invoke] of Object.entries(methods)) handlers.set('BetterLoader.plugin:' + id + ':' + name, invoke);
        } } } }
    });
    return window => {
        const sender = {};
        windows.set(sender, window);
        let api;
        run('preload.js', {
            contextBridge: { exposeInMainWorld(_name, exports) { api = exports; } },
            ipcRenderer: { invoke: async (channel, ...args) => handlers.get(channel)({ sender }, ...args) }
        });
        return api;
    };
}

test('window pin and Escape operate only on the requesting window via the matching preload contract', async () => {
    const connectPin = makeBridge('window_on_top'), connectEscape = makeBridge('LiteLoaderQQNT-Esc-Shortcut-Key');
    const makeWindow = () => ({
        pinned: false, visible: true, closed: false,
        isDestroyed() { return this.closed; }, setAlwaysOnTop(value) { this.pinned = value; },
        isAlwaysOnTop() { return this.pinned; }, hide() { this.visible = false; }
    });
    const a = makeWindow(), b = makeWindow();
    const first = connectPin(a), second = connectPin(b);
    assert.equal(await first.get(), false);
    assert.equal(await first.toggle(), true);
    assert.equal(await first.get(), true);
    assert.equal(await second.get(), false);
    const restricted = makeWindow();
    restricted.setAlwaysOnTop = () => {};
    await assert.rejects(connectPin(restricted).toggle(), /窗口管理器/);
    assert.equal(await connectEscape(b).hide(), true);
    assert.deepEqual([a.visible, b.visible], [true, false]);
    a.closed = true;
    await assert.rejects(first.toggle(), /已关闭/);
    assert.equal(await connectEscape(a).hide(), false);
});

test('MSpring migrates only supported preferences, preserves zero and never replaces an existing config', t => {
    const { migrate } = require('../plugins/mspring-theme/migration.js');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-test-theme-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const old = path.join(dir, 'settings.json'), active = path.join(dir, 'config.json');
    assert.equal(migrate(dir, () => assert.fail()), false);
    const before = '{"themeColor":"#aBc123","backgroundOpacity":"0","unsupported":"legacy"}';
    fs.writeFileSync(old, before);
    assert.throws(() => migrate(dir, () => false), /未能保存/);
    assert.equal(migrate(dir, value => fs.writeFileSync(active, JSON.stringify(value))), true);
    assert.deepEqual(JSON.parse(fs.readFileSync(active)), { themeColor: '#aBc123', backgroundOpacity: 0 });
    assert.equal(fs.readFileSync(old, 'utf8'), before);
    assert.equal(migrate(dir, () => assert.fail()), false);
});

test('vendored jsQR decodes a generated sentence without defining a global', async () => {
    const qr = require('qrcode').create('BetterLoader local 123').modules;
    const scale = 4, margin = 4, side = (qr.size + margin * 2) * scale;
    const rgba = new Uint8ClampedArray(side * side * 4).fill(255);
    for (let row = 0; row < qr.size; row++) for (let col = 0; col < qr.size; col++) {
        if (!qr.get(row, col)) continue;
        for (let y = 0; y < scale; y++) for (let x = 0; x < scale; x++) {
            const start = 4 * (((row + margin) * scale + y) * side + (col + margin) * scale + x);
            rgba.fill(0, start, start + 3);
        }
    }
    const { default: decode } = await import(pathToFileURL(path.join(plugins, 'qr_code/vendor/jsQR.mjs')));
    assert.equal(decode(rgba, side, side).data, 'BetterLoader local 123');
    assert.equal(globalThis.jsQR, undefined);
});
