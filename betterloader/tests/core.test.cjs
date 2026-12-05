const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { zipSync, strToU8 } = require('fflate');
const { ConfigStore } = require('../src/core/config.js');
const { resolvePlugins } = require('../src/core/plugins.js');
const { validateManifest, scanPlugins } = require('../src/core/manifest.js');
const { PluginInstaller } = require('../src/core/installer.js');
const { EventRuntime } = require('../src/common/runtime.js');
const { assertSlug, safeRelative, assertRealInside } = require('../src/core/paths.js');
const { resolveResource } = require('../src/core/resource.js');
const { webURL, localPath } = require('../src/core/open.js');
const { attachWindow, isTrusted } = require('../src/adapters/qqnt.js');
const { EventEmitter } = require('node:events');
function temp(t) { const root = fs.mkdtempSync(path.join(os.tmpdir(), 'betterloader-test-')); t.after(() => fs.rmSync(root, { recursive: true, force: true })); return root; }
const manifest = (slug, extra = {}) => ({ manifest_version: 4, slug, name: slug, description: 'fixture', version: '1.0.0', platform: ['win32'], authors: [{ name: 'Test', link: '' }], ...extra });
const item = (slug, extra) => ({ manifest: manifest(slug, extra), path: `/plugins/${slug}` });
const resolve = (plugins, extra = {}) => resolvePlugins(plugins, { platform: 'win32', dataRoot: '/data', ...extra });
test('first configuration creates a file and returned values are detached', t => {
    const store = new ConfigStore(temp(t));
    const value = store.read('example', { nested: { a: 1 } }); value.nested.a = 9;
    assert.equal(store.read('example').nested.a, 1);
    assert.equal(JSON.parse(fs.readFileSync(store.file('example'))).nested.a, 1);
});
test('corrupt configuration is retained rather than overwritten', t => {
    const store = new ConfigStore(temp(t)); const file = store.file('broken'); fs.mkdirSync(path.dirname(file)); fs.writeFileSync(file, '{invalid');
    assert.throws(() => store.read('broken'), /损坏/);
    assert.throws(() => store.write('broken', {}), /损坏/);
    assert.equal(fs.readFileSync(file, 'utf8'), '{invalid');
});
test('concurrent configuration writes are ordered and atomic', async t => {
    const store = new ConfigStore(temp(t));
    await Promise.all(Array.from({ length: 40 }, (_, value) => store.writeAsync('counter', { value })));
    assert.equal(store.read('counter').value, 39);
    assert.equal(JSON.parse(fs.readFileSync(store.file('counter'))).value, 39);
    assert.deepEqual(fs.readdirSync(path.dirname(store.file('counter'))), ['config.json']);
});
test('sync write does not race a queued async write', async t => {
    const store = new ConfigStore(temp(t)); const pending = store.writeAsync('value', { n: 1 });
    assert.throws(() => store.write('value', { n: 2 }), /异步/); await pending;
});
test('paths reject traversal, reserved names and junction escapes', t => {
    for (const slug of ['../x', 'a/b', 'CON', '__proto__', '']) assert.throws(() => assertSlug(slug));
    for (const file of ['../x.js', 'C:/x', '/tmp/x', 'a\\b', 'folder/NUL.txt']) assert.throws(() => safeRelative(file));
    assert.equal(safeRelative('./src/main.js'), 'src/main.js');
    const root = temp(t); const outside = temp(t); fs.symlinkSync(outside, path.join(root, 'jump'), 'junction');
    assert.throws(() => assertRealInside(root, path.join(root, 'jump/file')), /链接/);
});
test('manifest v4 validates legacy relative paths', () => {
    assert.equal(validateManifest(manifest('valid', { injects: { main: './main.js' } })).slug, 'valid');
    assert.throws(() => validateManifest(manifest('bad', { manifest_version: 3 })));
});
test('graph blocks missing dependencies and cycles, preserving unrelated plugins', () => {
    const result = resolve([item('a', { dependencies: ['b'] }), item('b', { dependencies: ['a'] }), item('missing', { dependencies: ['absent'] }), item('fine')]);
    assert.equal(result.a.status, 'blocked'); assert.equal(result.b.status, 'blocked');
    assert.equal(result.missing.status, 'blocked'); assert.equal(result.fine.status, 'ready');
});
test('graph blocks disabled dependencies, duplicate slugs and wrong platforms', () => {
    const result = resolve([item('a'), item('a'), item('dep'), item('child', { dependencies: ['dep'] }), item('mac', { platform: ['darwin'] })], { disabled: ['dep'] });
    assert.equal(result.a.status, 'blocked'); assert.equal(result.child.disabled, true); assert.equal(result.mac.incompatible, true);
});
test('dependencies load first and safe mode disables all entries', () => {
    const result = resolve([item('a', { dependencies: ['z'] }), item('z')]); assert.deepEqual(Object.keys(result), ['z', 'a']);
    assert.ok(Object.values(resolve([item('a'), item('b')], { safeMode: true })).every(plugin => plugin.disabled));
});
test('one invalid manifest does not prevent discovering valid plugins', t => {
    const root = temp(t);
    for (const slug of ['bad', 'good']) fs.mkdirSync(path.join(root, slug));
    fs.writeFileSync(path.join(root, 'bad/manifest.json'), '{bad');
    fs.writeFileSync(path.join(root, 'good/manifest.json'), JSON.stringify(manifest('good')));
    const result = scanPlugins(root); assert.equal(result.found.length, 1); assert.equal(result.errors.length, 1);
});
test('event runtime isolates sync errors and promise rejections', async () => {
    const errors = []; const runtime = new EventRuntime(error => errors.push(error.message)); let called = 0;
    runtime.registerPlugin(item('broken'), { onLogin() { throw new Error('sync'); } });
    runtime.registerPlugin(item('async'), { async onLogin() { throw new Error('async'); } });
    runtime.registerPlugin(item('good'), { onLogin() { called++; } });
    runtime.triggerHooks('onLogin', []); await new Promise(resolve => setImmediate(resolve));
    assert.equal(called, 1); assert.deepEqual(errors, ['sync', 'async']);
});
test('100 lifecycle cycles release all registered resources', () => {
    const runtime = new EventRuntime(); let resources = 0;
    for (let i = 0; i < 100; i++) {
        const own = runtime.registerPlugin(item('cycle'), { onLogin() {} }); resources++; own(() => resources--); runtime.dispose('cycle');
    }
    assert.equal(resources, 0); assert.equal(runtime.events.size, 0); assert.equal(runtime.plugins.size, 0);
});
test('settings subscriptions register early and late modules without running their views', () => {
    const runtime = new EventRuntime(), pages = new Map(), called = [];
    const hooks = { onSettingWindowCreated(view) { called.push(view); } };
    runtime.registerPlugin(item('early'), hooks);
    const stop = runtime.observeHooks('onSettingWindowCreated', (plugin, mount) => pages.set(plugin.manifest.slug,mount));
    runtime.registerPlugin(item('late'), hooks);
    assert.deepEqual([...pages.keys()],['early','late']);
    assert.deepEqual(called,[]);
    pages.get('late')('connected view');
    stop();
    runtime.registerPlugin(item('later'), hooks);
    assert.deepEqual(called,['connected view']); assert.equal(pages.size,2);
    runtime.disposeAll(); assert.equal(runtime.registrations.size,0);
});
test('host adapter wraps once and distrusts destroyed or child frames', () => {
    const contents = new EventEmitter(); contents.mainFrame = { url: 'app://./index.html' }; let sends = 0; contents.send = () => sends++;
    const window = { webContents: contents }; const original = contents.send;
    attachWindow(window); attachWindow(window); contents.send('test', {});
    assert.equal(contents.send, original); assert.equal(sends, 1); assert.equal(contents.listenerCount('destroyed'), 1);
    assert.equal(isTrusted({ sender: contents, senderFrame: {} }), false);
    assert.equal(isTrusted({ sender: contents, senderFrame: contents.mainFrame }), true);
    assert.equal(isTrusted({ sender: contents }), false);
    contents.mainFrame.url = 'https://example.invalid/'; assert.equal(isTrusted({ sender: contents, senderFrame: contents.mainFrame }), false);
    contents.mainFrame.url = 'about:blank'; assert.equal(isTrusted({ sender: contents, senderFrame: contents.mainFrame }), false);
    assert.equal(isTrusted({ sender: contents, senderFrame: contents.mainFrame }), false);
    contents.emit('destroyed'); assert.equal(isTrusted({ sender: contents }), false);
});
test('resource URL handles Chinese paths and forbids arbitrary local files', t => {
    const root = temp(t); fs.writeFileSync(path.join(root, '中文 文件.txt'), 'example');
    assert.match(resolveResource('local://root/%E4%B8%AD%E6%96%87%20%E6%96%87%E4%BB%B6.txt', { root }), /^file:/);
    assert.throws(() => resolveResource('local://server/share.txt', { root }));
    assert.throws(() => resolveResource('local:///outside/secret', { root }));
    fs.mkdirSync(path.join(root, 'data')); fs.writeFileSync(path.join(root, 'data/private.json'), 'private');
    assert.throws(() => resolveResource('local://root/data', { root }), /普通文件/);
    assert.throws(() => resolveResource('local://root/data/private.json', { root }, [path.join(root, 'data')]), /私有/);
    fs.writeFileSync(path.join(root, '.env'), 'private'); assert.throws(() => resolveResource('local://root/.env', { root }), /私有/);
});
test('nested hidden profile allows plugin code while protecting private data', async t => {
    const root = temp(t); const profile = path.join(root, '.test-profile 中文 #%'); const directory = path.join(profile, 'plugins/example'); fs.mkdirSync(directory, { recursive: true });
    const file = path.join(directory, 'renderer.js'); fs.writeFileSync(file, 'export const ready = true;');
    const source = fs.readFileSync(path.resolve(__dirname, '../src/renderer/plugin-ui.js'), 'utf8'); const { resourceURL } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
    assert.equal(resourceURL('/Users/u/资料 #%\\name.js'), 'local:///Users/u/%E8%B5%84%E6%96%99%20%23%25%5Cname.js');
    assert.equal(resourceURL('C:\\Plugins\\a #.js'), 'local:///C%3A/Plugins/a%20%23.js');
    const url = resourceURL(file); assert.equal(decodeURIComponent(new URL(url).pathname).includes('中文 #%'), true);
    assert.equal(resolveResource(url, { root, profile }, [path.join(profile, 'data')]),
        require('node:url').pathToFileURL(fs.realpathSync(file)).href);
});
test('opening validates protocols and refuses executable attachments', t => {
    assert.equal(webURL('https://example.com/?a=1&b=中文').startsWith('https:'), true);
    for (const url of ['javascript:alert(1)', 'file:///C:/Windows', 'https://user:password@example.com']) assert.throws(() => webURL(url));
    const root = temp(t); fs.writeFileSync(path.join(root, '中文 文件.txt'), 'example'); fs.writeFileSync(path.join(root, 'run.cmd'), 'example');
    assert.ok(localPath(path.join(root, '中文 文件.txt'))); assert.throws(() => localPath(path.join(root, 'run.cmd')));
    if (process.platform === 'win32') assert.throws(() => localPath(path.join(root, 'run.exe:notes.txt')), /数据流/);
});
function setupInstaller(t) { const root = temp(t); return { root, installer: new PluginInstaller({ plugins: path.join(root, 'plugins'), data: path.join(root, 'data'), state: path.join(root, 'state') }) }; }
function archive(root, version = '1.0.0', files = {}) {
    const file = path.join(root, `${version}.zip`); fs.writeFileSync(file, zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest('example', { version }))), ...files })); return file;
}
test('install applies only at restart, updates and rolls back without touching data', async t => {
    const { root, installer } = setupInstaller(t); const file = archive(root);
    await installer.stage(file); assert.equal(fs.existsSync(path.join(root, 'plugins/example')), false);
    installer.applyPending(); assert.equal(scanPlugins(installer.plugins).found[0].manifest.version, '1.0.0');
    fs.mkdirSync(path.join(root, 'data/example')); fs.writeFileSync(path.join(root, 'data/example/keep.txt'), 'keep');
    await installer.stage(archive(root, '2.0.0')); installer.applyPending(); assert.equal(scanPlugins(installer.plugins).found[0].manifest.version, '2.0.0');
    installer.rollback('example'); installer.applyPending(); assert.equal(scanPlugins(installer.plugins).found[0].manifest.version, '1.0.0');
    installer.remove('example'); installer.applyPending(); assert.equal(scanPlugins(installer.plugins).found.length, 0);
    assert.equal(fs.readFileSync(path.join(root, 'data/example/keep.txt'), 'utf8'), 'keep');
});
test('corrupt ZIP leaves current plugin unchanged', async t => {
    const { root, installer } = setupInstaller(t); await installer.stage(archive(root)); installer.applyPending();
    const broken = path.join(root, 'broken.zip'); fs.writeFileSync(broken, 'not a zip'); await assert.rejects(installer.stage(broken));
    assert.equal(scanPlugins(installer.plugins).found[0].manifest.version, '1.0.0');
});
test('pending installs can be cancelled and repeated install clicks are coalesced', async t => {
    const { root, installer } = setupInstaller(t); const file = archive(root);
    const results = await Promise.all([installer.stage(file), installer.stage(file)]); assert.equal(results[0].slug, results[1].slug);
    installer.cancel('example'); installer.applyPending(); assert.equal(scanPlugins(installer.plugins).found.length, 0);
});
test('archive traversal and duplicate case-insensitive paths are refused', async t => {
    const { root, installer } = setupInstaller(t);
    for (const [name, files] of [['traversal', { '../outside.txt': strToU8('bad') }], ['duplicate', { 'a.txt': strToU8('one'), 'A.txt': strToU8('two') }]]) {
        const file = path.join(root, name + '.zip'); fs.writeFileSync(file, zipSync(files)); await assert.rejects(installer.stage(file));
    }
    assert.equal(fs.existsSync(path.join(root, 'outside.txt')), false); assert.deepEqual(installer.read().pending, {});
});
