const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { zipSync } = require('fflate');
const { PluginInstaller } = require('../src/core/installer.js');
const { verifyEntrypoints } = require('../src/core/plugin-package.js');
const { readManifest } = require('../src/core/manifest.js');
const { canonicalPath } = require('../src/core/paths.js');

const manifest = (slug, extra = {}) => ({
    manifest_version: 4, name: slug, slug, description: 'Fixture', version: '1.0.0',
    platform: ['win32', 'linux', 'darwin'], authors: [{ name: 'QA' }], ...extra
});
function workspace(t) {
    const root = canonicalPath(fs.mkdtempSync(path.join(os.tmpdir(), 'bl-stage-')));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const installer = new PluginInstaller({ plugins: path.join(root, 'plugins'), data: path.join(root, 'data'), state: path.join(root, 'state') });
    return { root, installer };
}

test('staging verifies exactly the declared entrypoint bytes before adding any pending operation', async t => {
    const { root, installer } = workspace(t), source = path.join(root, 'source');
    const meta = manifest('example', { injects: { main: './src/shared.js', preload: './src/shared.js', renderer: null } });
    const files = { 'manifest.json': Buffer.from(JSON.stringify(meta)), 'src/shared.js': Buffer.from('module.exports = {};\n'), 'README.md': Buffer.from('Hello') };
    const digest = name => createHash('sha256').update(files[name]).digest('hex');
    const hashes = { 'manifest.json': digest('manifest.json'), 'src/shared.js': digest('src/shared.js') };
    const sidecar = 'betterloader-integrity.json';
    fs.mkdirSync(path.join(source, 'src'), { recursive: true });
    for (const [name, data] of Object.entries(files)) fs.writeFileSync(path.join(source, name), data);
    assert.equal(await verifyEntrypoints(source, readManifest(source)), false);
    for (const [label, index, match] of [
        ['changed', { ...hashes, 'src/shared.js': '0'.repeat(64) }, /SHA-256 不匹配：src\/shared.js/],
        ['missing', { 'manifest.json': hashes['manifest.json'] }, /全部入口/],
        ['extra', { ...hashes, 'README.md': digest('README.md') }, /全部入口/]
    ]) {
        const file = path.join(root, label + '.zip');
        fs.writeFileSync(file, zipSync({ ...files, [sidecar]: Buffer.from(JSON.stringify({ version: 1, algorithm: 'sha256', files: index })) }));
        await assert.rejects(installer.stage(file), match);
        assert.deepEqual(installer.read().pending, {}); assert.deepEqual(fs.readdirSync(installer.plugins), []);
    }
    fs.writeFileSync(path.join(source, sidecar), JSON.stringify({ version: 1, algorithm: 'sha256', files: hashes }));
    assert.equal(await verifyEntrypoints(source, readManifest(source)), true);
    assert.equal((await installer.stage(path.join(source, 'manifest.json'))).slug, 'example');
    installer.applyPending(); assert.deepEqual(fs.readFileSync(path.join(installer.plugins, 'example/src/shared.js')), files['src/shared.js']);
});

test('local import and retries never displace an unrelated plugin that happens to own the target folder', async t => {
    const { root, installer } = workspace(t);
    const occupied = path.join(installer.plugins, 'wanted'); fs.mkdirSync(occupied);
    fs.writeFileSync(path.join(occupied, 'manifest.json'), JSON.stringify(manifest('unrelated')));
    const archive = path.join(root, 'incoming.zip');
    fs.writeFileSync(archive, zipSync({ 'manifest.json': Buffer.from(JSON.stringify(manifest('wanted'))) }));
    await installer.stage(archive);
    const state = installer.applyPending();
    assert.match(state.errors[0].message, /冲突/); assert.equal(readManifest(occupied).slug, 'unrelated');
    installer.cancel('wanted'); assert.deepEqual(installer.read().pending, {});
    assert.throws(() => installer.remove('LiteLoader', { data: true }), /框架/);
});

test('malformed recovery records stay intact and never substitute a directory root', t => {
    const { installer } = workspace(t);
    const record = JSON.stringify({ backups: {}, errors: [], pending: { example: { type: 'install', stage: 'staging' } } });
    fs.writeFileSync(installer.file, record);
    assert.throws(() => installer.applyPending(), /事务路径/);
    assert.equal(fs.readFileSync(installer.file, 'utf8'), record);
});

test('a batch scans unrelated manifests once per phase and rechecks aliased destinations', async t => {
    const { root, installer } = workspace(t);
    const legacy = path.join(installer.plugins, 'custom-folder');
    fs.mkdirSync(legacy);
    const owner = path.join(legacy, 'manifest.json');
    fs.writeFileSync(owner, JSON.stringify(manifest('provider')));
    const entries = ['first','second','third'].map((slug, i, all) => {
        const meta = manifest(slug, { dependencies: [i ? all[i-1] : 'provider'] });
        const file = path.join(root, slug + '.zip');
        fs.writeFileSync(file, zipSync({ 'manifest.json':Buffer.from(JSON.stringify(meta)) }));
        return { file, entry:meta };
    });
    let scans = 0;
    const readdir = fs.readdirSync;
    t.mock.method(fs, 'readdirSync', (dir, ...args) => {
        if (path.resolve(dir) === installer.plugins) scans++;
        return readdir(dir, ...args);
    });
    await installer.prepare(entries);
    assert.equal(scans, 1);
    assert.deepEqual(installer.applyPending().errors, []);
    assert.equal(scans, 2);
    installer.applyPending();
    assert.equal(scans, 2);
    installer.remove('first');
    installer.remove('provider');
    const rename = fs.renameSync;
    t.mock.method(fs,'renameSync',(from,to) => {
        rename(from,to);
        if (from === path.join(installer.plugins,'first')) fs.writeFileSync(owner,JSON.stringify(manifest('other')));
    });
    const after = installer.applyPending();
    assert.match(after.errors.find(e => e.slug === 'provider').message, /冲突/);
    assert.equal(readManifest(legacy).slug, 'other');
});

test('interrupted removal invalidates the batch index before the restored alias is resolved', async t => {
    const { installer } = workspace(t);
    const backup = path.join(installer.root,'backups','second-recovery');
    fs.mkdirSync(backup);
    fs.writeFileSync(path.join(backup,'manifest.json'),JSON.stringify(manifest('second')));
    installer.remove('first');
    installer.remove('second');
    const state = installer.read();
    Object.assign(state.pending.second,{phase:'prepared',hadOriginal:true,destinationName:'legacy-second',recoveryBackup:'backups/second-recovery'});
    fs.writeFileSync(installer.file,JSON.stringify(state));
    const result = installer.applyPending();
    assert.deepEqual(result.errors,[]);
    assert.deepEqual(result.pending,{});
    assert.equal(fs.existsSync(path.join(installer.plugins,'legacy-second')),false);
    assert.equal(readManifest(path.join(installer.root,result.backups.second)).slug,'second');
});
