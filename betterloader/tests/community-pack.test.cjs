const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { zipSync, unzipSync } = require('fflate');
const { checkCommunity } = require('../tools/check-community.cjs');

const root = path.resolve(__dirname, '..');
const hash = data => createHash('sha256').update(data).digest('hex');
const source = Buffer.from("// require('comment-example')\r\nthrow new Error('fixture entry must never run');\r\nrequire('fixture-peer');\r\nmodule.exports = { onHostInvoke };\r\n", 'utf8');
const protectedFiles = ['main.cjs', 'manifest.json'];
const receiptName = 'betterloader-integrity.json';
const manifest = Buffer.from(JSON.stringify({ manifest_version: 4, type: 'extension', name: '本地测试', slug: 'pack-fixture', version: '1.0.0', description: '打包测试', authors: [{ name: 'Fixture' }], platform: ['win32','linux','darwin'], injects: { main: './main.cjs' } }, null, 2) + '\r\n');
const payload = { 'main.cjs': source, 'manifest.json': manifest, 'assets/sample.bin': Buffer.from([0, 13, 10, 255]), 'LICENSE': Buffer.from('fixture license\r\n') };

function temporary(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-pack-tests-'));
    t.after(() => {
        assert.equal(path.dirname(dir), path.resolve(os.tmpdir()));
        assert.ok(path.basename(dir).startsWith('bl-pack-tests-'));
        fs.rmSync(dir, { recursive: true, force: true });
    });
    return dir;
}
function locked(name, bytes, input) {
    return { repo: 'fixture/' + name, slug: 'pack-fixture', version: '1.0.0', localFile: name, inputSha256: input, packedSha256: hash(bytes), packedBytes: bytes.length, filesKept: Object.keys(payload).length, protected: protectedFiles };
}

test('community verifier calls the installer, rejects a mismatched sidecar, and ignores unlisted archives', async t => {
    const dir = temporary(t), lock = path.join(dir, 'locks.json');
    const files = Object.fromEntries(protectedFiles.map(name => [name, hash(payload[name])]));
    const pack = files => Buffer.from(zipSync({ ...payload, [receiptName]: Buffer.from(JSON.stringify({ version: 1, algorithm: 'sha256', files })) }));
    const ok = pack(files), wrong = pack({ ...files, 'main.cjs': '0'.repeat(64) });
    for (const [name, bytes] of [['good.zip',ok], ['wrong.zip',wrong], ['unlisted.zip',Buffer.from('not a zip')]]) fs.writeFileSync(path.join(dir, name), bytes);
    fs.writeFileSync(lock, JSON.stringify({ schemaVersion: 1, packages: [locked('good.zip',ok, null), locked('wrong.zip',wrong, null)] }));
    const result = await checkCommunity(lock, dir);
    assert.deepEqual([result.total, result.passed, result.failed], [2,1,1]);
    assert.equal(result.pluginCodeExecuted, false);
    assert.deepEqual(result.results[0].phases, ['archive','stage','applyPending','readManifest','scan','entryHashes','retainedFiles','metadataReview']);
    assert.equal(result.results[0].filesCompared, 4);
    assert.deepEqual(result.results[0].entrySha256, files);
    assert.deepEqual(result.results[0].review.literalNpmImports, [{ name: 'fixture-peer', declared: false, bundledDirectory: false }]);
    assert.deepEqual(result.results[0].review.unsupportedMainHookExports, ['onHostInvoke']);
    assert.equal(result.results[1].failedPhase, 'stage');
    assert.match(result.results[1].error, /SHA-256/);
});

const python = ['python3', 'python'].find(program => spawnSync(program, ['-c', 'import sys; sys.exit(0 if sys.version_info >= (3,9) else 1)'], { windowsHide: true }).status === 0);

test('Python recipe is repeatable, preserves bytes, strips only non-runtime extras, and never overwrites files', { skip: !python && '需要 Python 3.9 或更高版本' }, t => {
    const dir = temporary(t);
    fs.mkdirSync(path.join(dir, 'tools')); fs.mkdirSync(path.join(dir, 'catalog'));
    // Same CLI bytes, with its lock file placed beside a synthetic upstream tree.
    const recipe = path.join(dir, 'tools/prepare_plugin.py');
    fs.copyFileSync(path.join(root, 'tools/prepare_plugin.py'), recipe);
    const files = Object.fromEntries(Object.entries(payload).map(([name, bytes]) => ['sample-release/' + name, bytes]));
    for (const filename of ['sample-release/.github/workflows/demo.yml','sample-release/assets/Thumbs.db','__MACOSX/._sample-release']) files[filename] = Buffer.from('discard');
    const input = Buffer.from(zipSync(files)), before = hash(input);
    const original = path.join(dir, 'upstream.zip'), one = path.join(dir, 'one.zip'), two = path.join(dir, 'two.zip');
    fs.writeFileSync(original, input);
    fs.writeFileSync(path.join(dir,'catalog/pack-locks.json'), JSON.stringify({ schemaVersion: 1, packages: [{ inputSha256: before }] }));
    const run = (source, dest) => spawnSync(python, [recipe, source, dest], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' }, windowsHide: true });
    const first = run(original, one);
    assert.equal(first.status, 0, first.stderr);
    const metadata = JSON.parse(first.stdout);
    assert.equal(metadata.inputSha256, before);
    assert.equal(metadata.rootLifted, true);
    assert.equal(metadata.filesRemoved, 3);
    assert.equal(metadata.filesKept, 4);
    const packed = fs.readFileSync(one), archive = unzipSync(packed);
    assert.equal(hash(packed), metadata.packedSha256);
    assert.deepEqual(Object.keys(archive).sort(), [...Object.keys(payload),receiptName].sort());
    for (const [name, bytes] of Object.entries(payload)) assert.ok(bytes.equals(archive[name]), name);
    const sidecar = JSON.parse(Buffer.from(archive[receiptName]).toString());
    assert.deepEqual(sidecar.files, Object.fromEntries(protectedFiles.map(n => [n, hash(payload[n])])));
    assert.equal(run(original, two).status, 0);
    assert.ok(fs.readFileSync(two).equals(packed));
    const sentinel = Buffer.from('existing output'), existing = path.join(dir, 'existing.zip');
    fs.writeFileSync(existing, sentinel);
    const refusal = run(original, existing);
    assert.equal(refusal.status, 2, refusal.stderr);
    assert.ok(fs.readFileSync(existing).equals(sentinel));
    const unknown = path.join(dir, 'unknown.zip'), output = path.join(dir, 'not-created.zip');
    fs.writeFileSync(unknown, zipSync({ 'manifest.json': manifest, 'main.cjs': Buffer.from('/* different */') }));
    for (const bytes of [unknown, one]) {
        const rejected = run(bytes, output);
        assert.equal(rejected.status, 2);
        assert.match(rejected.stderr, /未收录/);
        assert.equal(fs.existsSync(output), false);
    }
    assert.equal(hash(fs.readFileSync(original)), before);
});

test('local locked community ZIPs all survive real stage, apply and a fresh scan', { skip: !fs.existsSync(path.join(root, 'local-packages')) && '可选本机包未附带' }, async () => {
    const report = await checkCommunity();
    const locks = JSON.parse(fs.readFileSync(path.join(root, 'catalog/pack-locks.json'))).packages;
    assert.ok(locks.length);
    assert.equal(report.total, locks.length);
    assert.deepEqual(report.results.filter(r => !r.ok), []);
    assert.ok(report.results.every(r => r.phases.includes('retainedFiles')));
    assert.equal(report.filesCompared, locks.reduce((n, x) => n + x.filesKept, 0));
});
