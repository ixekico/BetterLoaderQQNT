const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const vm = require('node:vm');
const { planPlugins } = require('../src/core/plugins.js');
const { validateManifest, scanPlugins } = require('../src/core/manifest.js');

const options = { platform: 'linux', dataRoot: '/profile/data' };
const plugin = (slug, dependencies = [], extra = {}) => ({
    path: '/plugins/' + slug, manifest: {
        slug, manifest_version: 4, name: slug, version: '1', description: 'fixture',
        authors: [{ name: 'Test' }], platform: ['linux'], dependencies, ...extra
    }
});

test('legacy emojifix author is normalized at discovery without changing its manifest bytes', t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-emojifix-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const dir = path.join(root, 'emojifix'); fs.mkdirSync(dir);
    const actual = require('../catalog/sources.json').entries.find(e => e.repo === 'MingxuanGame/LiteLoaderQQNT-emojifix').manifest;
    const bytes = JSON.stringify(actual);
    fs.writeFileSync(path.join(dir, 'manifest.json'), bytes); fs.writeFileSync(path.join(dir, 'renderer.js'), '');
    const { errors, found } = scanPlugins(root);
    assert.deepEqual(errors, []); assert.deepEqual(found[0].manifest.authors, [actual.author]);
    assert.equal(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'), bytes);
    const current = [{ name: '当前作者' }];
    assert.deepEqual(validateManifest({ ...actual, authors: current }).authors, current);
    assert.throws(() => validateManifest({ ...actual, authors: [] }), /作者/);
});

test('known original engine manifests block without their host and keep their published bytes', t => {
    const { readManifest, validateManifest } = require('../src/core/manifest.js');
    const entries = require('../catalog/sources.json').entries;
    const engines = entries.filter(p => p.manifest?.slug?.startsWith('chronocat-engine-'));
    assert.equal(engines.length, 4);
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-manifest-deps-'));
    t.after(() => fs.rmSync(temp, {recursive:true, force:true}));
    const found = [];
    for (const {manifest} of engines) {
        const dir = path.join(temp, manifest.slug);
        const file = path.join(dir, 'manifest.json'), source = JSON.stringify(manifest);
        fs.mkdirSync(path.join(dir,'src'), {recursive:true});
        fs.writeFileSync(file,source);
        for (const entry of Object.values(manifest.injects)) fs.writeFileSync(path.join(dir,entry),'');
        const normalized = readManifest(dir);
        assert.deepEqual(normalized.dependencies,['chronocat']);
        assert.equal(fs.readFileSync(file,'utf8'),source);
        found.push({path:dir,manifest:normalized});
        fs.writeFileSync(file, source + '\n');
        assert.deepEqual(readManifest(dir).dependencies,[]);
    }
    const options = {platform:'win32',dataRoot:temp};
    for (const p of Object.values(planPlugins(found,options).plugins)) assert.equal(p.reason,'缺少依赖：chronocat');
    const withHost = [...found,plugin('chronocat',[],{platform:['win32']})];
    const ready = planPlugins(withHost,options);
    assert.equal(ready.order[0],'chronocat');
    for (const p of Object.values(ready.plugins)) assert.equal(p.status,'ready');
    const disabled = planPlugins(withHost,{...options,disabled:['chronocat']});
    for (const {manifest} of found) assert.equal(disabled.plugins[manifest.slug].reason,'依赖不可用：chronocat');
    const daily = entries.find(p => p.manifest?.slug === 'daily_card');
    assert.deepEqual(validateManifest(daily.manifest,{sha256:daily.manifestSha256}).dependencies,['euphony']);
    assert.deepEqual(daily.manifest.dependencies || [],[]);
});

test('discovery resolves the root, each manifest and each distinct entry once per scan', t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-scan-paths-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const dir = path.join(root, 'fixture');
    fs.mkdirSync(dir);
    const meta = plugin('fixture', [], { injects: { main: './shared.js', preload: 'shared.js', renderer: 'ui.js' } }).manifest;
    const file = path.join(dir, 'manifest.json');
    fs.writeFileSync(file, JSON.stringify(meta));
    for (const name of ['shared.js', 'ui.js']) fs.writeFileSync(path.join(dir, name), '');
    const resolvedRoot = require('../src/core/paths.js').canonicalPath(root);
    const count = new Map();
    const owner = process.platform === 'win32' ? fs.realpathSync : fs;
    const name = process.platform === 'win32' ? 'native' : 'realpathSync';
    const original = owner[name];
    t.mock.method(owner, name, (target, ...args) => {
        const key = path.relative(resolvedRoot, target);
        count.set(key, (count.get(key) || 0) + 1);
        return original(target, ...args);
    });
    const { found, errors } = scanPlugins(resolvedRoot);
    assert.deepEqual(errors, []);
    assert.equal(found.length, 1);
    assert.deepEqual(found[0].manifest.injects, meta.injects);
    assert.deepEqual(Object.fromEntries(count), {
        '': 1, [path.join('fixture', 'manifest.json')]: 1,
        [path.join('fixture', 'shared.js')]: 1, [path.join('fixture', 'ui.js')]: 1
    });
});

test('an enumerated directory redirected before reading cannot supply another directory’s manifest', t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-scan-redirect-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const plugins = path.join(root, 'plugins'), dir = path.join(plugins, 'changed'), outside = path.join(root, 'outside');
    fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, 'manifest.json'), JSON.stringify(plugin('outside').manifest));
    const readdir = fs.readdirSync;
    t.mock.method(fs, 'readdirSync', (...args) => {
        const entries = readdir(...args);
        fs.rmdirSync(dir);
        fs.symlinkSync(outside, dir, 'junction');
        return entries;
    }, { times: 1 });
    const result = scanPlugins(plugins, { within: root });
    assert.deepEqual(result.found, []);
    assert.equal(result.errors[0].directory, 'changed');
    assert.match(result.errors[0].message, /越界/);
});

test('discovery skips missing manifests and reports oversized and invalid manifests alongside valid plugins', t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-scan-meta-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    for (const name of ['empty', 'large', 'invalid', 'valid']) fs.mkdirSync(path.join(root, name));
    fs.writeFileSync(path.join(root, 'large/manifest.json'), Buffer.alloc(128 * 1024 + 1));
    fs.writeFileSync(path.join(root, 'invalid/manifest.json'), '{');
    fs.writeFileSync(path.join(root, 'valid/manifest.json'), JSON.stringify(plugin('valid').manifest));
    const { found, errors } = scanPlugins(root);
    assert.deepEqual(found.map(item => item.manifest.slug), ['valid']);
    assert.deepEqual(errors.map(error => error.directory).sort(), ['invalid', 'large']);
    assert.match(errors.find(error => error.directory === 'large').message, /128 KiB/);
});

test('discovery preserves logical profile paths and rechecks nested junctions on every scan', t => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-scan-links-'));
    t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
    const actual = path.join(tmp, 'plugins'), alias = path.join(tmp, 'alias'), dir = path.join(actual, 'fixture');
    const inside = path.join(dir, 'internal'), outside = path.join(actual, 'neighbor');
    for (const folder of [inside, outside]) {
        fs.mkdirSync(folder, { recursive: true });
        fs.writeFileSync(path.join(folder, 'entry.js'), '');
    }
    fs.symlinkSync(actual, alias, 'junction');
    const link = path.join(dir, 'nested');
    fs.symlinkSync(inside, link, 'junction');
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(plugin('fixture', [], { injects: { main: 'nested/entry.js' } }).manifest));
    const good = scanPlugins(alias);
    assert.deepEqual(good.errors, []);
    assert.deepEqual(good.found.map(p => p.path), [path.join(alias, 'fixture')]);

    fs.unlinkSync(link);
    fs.symlinkSync(outside, link, 'junction');
    const invalid = scanPlugins(alias);
    assert.deepEqual(invalid.found, []);
    assert.equal(invalid.errors[0].directory, 'fixture');
    assert.match(invalid.errors[0].message, /越界/);
});

test('standalone manifest reads confine metadata and entry files to the plugin directory', t => {
    const { readManifest } = require('../src/core/manifest.js');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-manifest-scope-'));
    t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
    const dir = path.join(tmp, 'plugin'); fs.mkdirSync(dir);
    const meta = JSON.stringify(plugin('fixture', [], { injects: { main: 'entry.js' } }).manifest);
    const external = path.join(tmp, 'external.json'), manifestFile = path.join(dir, 'manifest.json');
    fs.writeFileSync(external, meta);
    try { fs.symlinkSync(external, manifestFile, 'file'); }
    catch (error) {
        if (process.platform === 'win32' && error.code === 'EPERM') return t.skip('file symlinks require Windows permission');
        throw error;
    }
    assert.throws(() => readManifest(dir), /越界/);
    fs.unlinkSync(manifestFile);
    fs.writeFileSync(manifestFile, meta);
    const entry = path.join(dir, 'entry.js');
    fs.symlinkSync(external, entry, 'file');
    assert.throws(() => readManifest(dir), /越界/);
    fs.unlinkSync(external);
    assert.throws(() => readManifest(dir), /入口不存在/);
    fs.unlinkSync(entry);
    fs.mkdirSync(entry);
    assert.throws(() => readManifest(dir), /入口不存在/);
});

test('cycles report their own component; dependents and disabled entries retain distinct causes', () => {
    const { plugins } = planPlugins([
        plugin('a', ['b']), plugin('b', ['c', 'a']), plugin('c', ['b']), plugin('self', ['self']),
        plugin('outside', ['a']), plugin('absent', ['not_installed']), plugin('manual', ['absent']),
        plugin('mac', ['absent'], { platform: ['darwin'] }), plugin('independent')
    ], { ...options, disabled: ['manual'] });
    for (const slug of ['a', 'b', 'c']) assert.equal(plugins[slug].reason, plugins.a.reason);
    assert.match(plugins.a.reason, /^循环依赖：/); assert.match(plugins.self.reason, /^循环依赖：self$/);
    assert.equal(plugins.outside.reason, '依赖不可用：a'); assert.equal(plugins.absent.reason, '缺少依赖：not_installed');
    assert.equal(plugins.manual.status, 'disabled'); assert.equal(plugins.mac.status, 'incompatible'); assert.equal(plugins.independent.status, 'ready');
});

test('6,000 nested dependencies plan without recursion, including integer-like slugs', () => {
    const slug = i => 'p' + String(i).padStart(5, '0');
    const inputs = Array.from({ length: 6000 }, (_, i) => plugin(slug(i), i < 5999 ? [slug(i + 1)] : []));
    inputs.push(plugin('1', ['2']), plugin('2'));
    const { plugins, order } = planPlugins(inputs, options);
    assert.equal(order.length, 6002); assert.ok(order.indexOf('2') < order.indexOf('1'));
    assert.ok(Object.values(plugins).every(p => p.status === 'ready'));
    assert.deepEqual(order.slice(2), inputs.slice(0, 6000).map(p => p.manifest.slug).reverse());
});

test('profiles stay portable: aliases are blocked without hiding healthy entries', () => {
    const { plugins } = planPlugins([plugin('Alpha'), plugin('alpha'), plugin('good'), plugin('uses', ['alpha'])], options);
    assert.match(plugins.Alpha.reason, /重复/); assert.match(plugins.alpha.reason, /重复/);
    assert.equal(plugins.uses.status, 'blocked'); assert.equal(plugins.good.status, 'ready');
    const stopped = planPlugins([plugin('good')], { ...options, enabled: false });
    assert.equal(stopped.plugins.good.reason, '已关闭全局加载');
    for (const reserved of ['constructor', 'LiteLoader']) assert.throws(() => validateManifest(plugin(reserved).manifest));
    assert.throws(() => validateManifest(plugin('invalid', [], { authors: [null] }).manifest), /作者/);
});

test('main and preload carry a failed dependency through entry-less intermediate plugins', () => {
    const inputs = [
        plugin('1', ['2'], { injects: { main: 'unexpected.js', preload: 'unexpected.js' } }),
        plugin('2', ['3']), plugin('3', [], { injects: { main: 'broken.js', preload: 'broken.js' } }),
        plugin('good', [], { injects: { main: 'ok.js', preload: 'ok.js' } })
    ];
    for (const phase of ['main', 'preload']) {
        const { plugins, order: pluginOrder } = planPlugins(inputs, options);
        const good = [], errors = [];
        const environment = { plugins, pluginOrder, path: { profile: '/profile' }, versions: { qqnt: 'fixture' }, api: { diagnostics: { list: () => [], report: async (slug, kind, message) => errors.push([slug, kind, message]) } } };
        let transferred;
        const context = {
            LiteLoader: environment, qwqnt: {}, performance, process, console, require(id) {
                if (id === 'node:path') return path;
                if (id === './core/boot.js') return { writeBootReport() {} };
                if (id === './main/hook.js') return { installHook() {} };
                if (id === './main/api.js') return {
                    store: { applyPending() {}, plan: () => ({ plugins, order: pluginOrder }) },
                    report(error, slug) { errors.push([slug, phase, error.message]); }
                };
                if (id === './main/runtime.js' || id === './preload/runtime.js') return { Runtime: { registerPlugin(p) { good.push(p.manifest.slug); } } };
                if (id === 'electron') return { contextBridge: { executeInMainWorld({ args }) { transferred = Array.from(args[1]); } } };
                if (path.basename(id) === 'broken.js') throw new Error('bad entry');
                assert.equal(path.basename(id), 'ok.js'); return {};
            }
        };
        vm.runInNewContext(fs.readFileSync(path.resolve(__dirname, '../src', phase + '.js'), 'utf8'), context);
        assert.deepEqual(good, ['good']); assert.deepEqual(errors, [['3', phase, 'bad entry']]);
        if (phase === 'main') assert.deepEqual(['3','2','1'].map(id => plugins[id].status), ['error','blocked','blocked']);
        else assert.deepEqual(transferred, ['3','2','1']);
    }
});

test('public resources expose framework code and plugin folders, not other profile or repository files', t => {
    const { resolveResource } = require('../src/core/resource.js');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-resource-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const profile = path.join(root, 'workspace'), publicRoots = [path.join(root, 'src'), path.join(profile, 'plugins')];
    for (const dir of publicRoots) fs.mkdirSync(dir, { recursive: true });
    for (const file of ['src/script.js', 'workspace/plugins/theme.css', 'workspace/notes.txt', 'README.md']) fs.writeFileSync(path.join(root, file), 'fixture');
    const resolve = url => resolveResource(url, { root, profile }, [], publicRoots);
    assert.match(resolve('local://profile/plugins/theme.css'), /^file:/); assert.match(resolve('local://root/src/script.js'), /^file:/);
    assert.throws(() => resolve('local://profile/notes.txt'), /超出/); assert.throws(() => resolve('local://root/README.md'), /超出/);
});
