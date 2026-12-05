const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { zipSync } = require('fflate');
const { createProfileStore } = require('../src/main/store.js');
const { createReceipt, receiptName } = require('../src/core/plugin-package.js');
const { validateManifest } = require('../src/core/manifest.js');
const { planPlugins } = require('../src/core/plugins.js');
const { buildMarket } = require('../tools/marketplace.cjs');

test('installation repairs a known settings stub while retaining other releases, custom code and integrity receipts', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-reviewed-settings-'));
    t.after(() => fs.rmSync(root, { recursive:true, force:true }));
    const original = '\n\nasync function onSettingWindowCreated(view) {\n    return\n}\n\nexport {\n    onSettingWindowCreated\n}';
    const fixture = {
        manifest_version:4, name:'auto_format_message', slug:'auto_format_message', description:'fixture',
        version:'0.0.1', platform:['win32'], authors:[{name:'upstream'}], injects:{ renderer:'./src/renderer.js' }
    };
    for (const [scenario, version, code, needsEdit] of [
        ['original', '0.0.1', original, true], ['custom', '0.0.1', original + '\n// local edit', false],
        ['later', '0.0.2', original, false], ['receipt', '0.0.1', original, false]
    ]) {
        const profile = path.join(root,scenario);
        const store = createProfileStore({profile, plugins:path.join(profile,'plugins'), data:path.join(profile,'data')}, assert.fail);
        const manifest = {...fixture, version};
        const files = {'manifest.json':Buffer.from(JSON.stringify(manifest)), 'src/renderer.js':Buffer.from(code)};
        if (scenario === 'receipt') files[receiptName] = Buffer.from(JSON.stringify(createReceipt(manifest, files)));
        const zip = path.join(profile,'source.zip'), bytes = Buffer.from(zipSync(files));
        fs.writeFileSync(zip, bytes);
        await store.stagePlugin(zip);
        assert.deepEqual(store.applyPending().errors, []);
        const plugin = store.plan('win32', false).plugins.auto_format_message;
        assert.equal(plugin.status, 'ready');
        const installed = fs.readFileSync(plugin.path.injects.renderer, 'utf8');
        if (needsEdit) assert.equal(installed.trim(), '');
        else assert.equal(installed, code);
        assert.ok(fs.readFileSync(zip).equals(bytes));
    }
});

test('the original MergeMessage requires full Euphony and only its reviewed external dependency can be absent from Pages', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-reviewed-market-'));
    t.after(() => fs.rmSync(root, {recursive:true,force:true}));
    const source = require('../catalog/sources.json').entries.find(p => p.manifest?.slug === 'merge_messages');
    const manifest = validateManifest(source.manifest, {sha256:source.manifestSha256});
    assert.deepEqual(manifest.dependencies, ['euphony']);
    assert.deepEqual(validateManifest(source.manifest,{sha256:'0'.repeat(64)}).dependencies || [], []);
    const opts = {platform:'win32',dataRoot:root};
    const item = {path:path.join(root,'consumer'), manifest};
    assert.equal(planPlugins([item],opts).plugins.merge_messages.reason, '缺少依赖：euphony');
    const host = {path:path.join(root,'host'),manifest:{slug:'euphony',platform:['win32']}};
    assert.deepEqual(planPlugins([item,host],opts).order,['euphony','merge_messages']);
    assert.equal(planPlugins([item,host],{...opts,disabled:['euphony']}).plugins.merge_messages.status,'blocked');
    const directory = require('../catalog/index.json');
    const plugin = directory.plugins.find(p=>p.slug==='merge_messages');
    const catalog = {categories:directory.categories,plugins:[plugin]};
    const index = await buildMarket(root,catalog);
    assert.deepEqual(JSON.parse(index.get('marketplace/v2/index.json')).plugins[0].dependencies, ['euphony']);
    await assert.rejects(buildMarket(root,{...catalog,plugins:[{...plugin,dependencies:['euphony','missing']}] }), /市场依赖校验失败/);
});
