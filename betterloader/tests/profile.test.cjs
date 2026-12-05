const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createProfileStore } = require('../src/main/store.js');

test('each profile owns its preferences, plugin scan and diagnostic sink', async t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-profiles-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const errors = [];
    const [a, b] = ['one', 'two'].map(name => {
        const profile = path.join(root, name);
        return createProfileStore({ profile, plugins: path.join(profile, 'plugins'), data: path.join(profile, 'data') },
            (error, source) => errors.push([name, source]));
    });
    await a.setPluginConfigAsync('fixture', { answer: 42 });
    assert.deepEqual(b.getPluginConfig('fixture'), {});
    a.disablePlugin('fixture');
    assert.deepEqual(b.coreConfig().disabled_plugins, []);
    const broken = path.join(root, 'two/plugins/broken');
    fs.mkdirSync(broken);
    fs.writeFileSync(path.join(broken, 'manifest.json'), '{');
    a.plan('win32', false);
    assert.deepEqual(errors, []);
    b.plan('win32', false);
    assert.deepEqual(errors, [['two', 'scan:broken']]);
    a.setPluginConfig('LiteLoader', { enable_plugins: true, disabled_plugins: 'damaged' });
    assert.equal(a.coreConfig().enable_plugins, false);
    assert.throws(() => a.setEnabled('fixture', false), /配置类型/);
    assert.throws(() => a.setGlobalEnabled(false), /配置类型/);
    assert.equal(a.getPluginConfig('LiteLoader').disabled_plugins, 'damaged');
});

test('deferred management discovery validates the current plugin root and can retry', t => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-lazy-root-'));
    t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
    const profile = path.join(tmp, 'profile'), plugins = path.join(profile, 'plugins');
    const store = createProfileStore({ profile, plugins, data: path.join(profile, 'data') }, assert.fail);
    store.setGlobalEnabled(false);
    store.plan('win32', false);

    const elsewhere = path.join(tmp, 'elsewhere');
    fs.mkdirSync(elsewhere);
    fs.rmdirSync(plugins);
    fs.symlinkSync(elsewhere, plugins, 'junction');
    assert.throws(() => store.getDeferredInventory(), /越界/);
    fs.unlinkSync(plugins);
    fs.mkdirSync(plugins);
    assert.deepEqual(store.getDeferredInventory(), { plugins: {}, order: [] });
});

test('disabled profiles apply removals and rollbacks without inspecting unrelated entries', t => {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-disabled-transactions-'));
    t.after(() => fs.rmSync(profile, { recursive: true, force: true }));
    const plugins = path.join(profile, 'plugins');
    const paths = { profile, plugins, data: path.join(profile, 'data') };
    const store = createProfileStore(paths, assert.fail);
    for (const [folder, slug] of [['different-folder', 'sample'], ['other-folder', 'other']]) {
        const directory = path.join(plugins, folder);
        fs.mkdirSync(directory);
        fs.writeFileSync(path.join(directory, 'manifest.json'), JSON.stringify({
            manifest_version: 4, slug, name: slug, version: '1', description: 'fixture',
            platform: ['win32'], authors: [{ name: 'Test' }], injects: { main: slug + '.js' }
        }));
        fs.writeFileSync(path.join(directory, slug + '.js'), '');
    }
    let unrelatedEntries = 0;
    const stat = fs.statSync;
    t.mock.method(fs, 'statSync', (file, ...args) => {
        if (path.basename(file) === 'other.js') unrelatedEntries++;
        return stat(file, ...args);
    });
    store.setGlobalEnabled(false);
    store.setPluginConfig('sample', { keep: true });
    store.deletePlugin('sample', [true, false]);
    const removed = store.applyPending();
    assert.deepEqual(removed.errors, []);
    assert.ok(removed.backups.sample);
    assert.equal(fs.existsSync(path.join(plugins, 'different-folder')), false);
    assert.ok(fs.existsSync(path.join(paths.data, 'sample/config.json')));
    assert.deepEqual(store.plan('win32', false).order, []);

    store.rollback('sample');
    const next = createProfileStore(paths, assert.fail);
    assert.deepEqual(next.applyPending().errors, []);
    assert.deepEqual(next.plan('win32', false).order, []);
    assert.equal(unrelatedEntries, 0);
    const { plugins: inventory } = next.getDeferredInventory();
    assert.equal(inventory.sample.status, 'disabled');
    assert.equal(inventory.other.status, 'disabled');
    assert.equal(unrelatedEntries, 1);
    assert.deepEqual(next.getPluginConfig('sample'), { keep: true });
});
