const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { zipSync, unzipSync } = require('fflate');
const { writeArchive } = require('../tools/archive.cjs');

test('release and source archives preserve their ordering, timestamp and shell permissions', t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-archive-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const target = path.join(dir, 'fixture.zip');
    const files = { 'restore.sh': Buffer.from('exit 0'), 'Install.command': Buffer.from('exit 0'), 'a.txt': Buffer.from('second') };
    for (const executableShellScripts of [false, true]) {
        const expected = zipSync({
            'restore.sh': executableShellScripts
                ? [files['restore.sh'], { os: 3, attrs: (0o100755 << 16) >>> 0 }]
                : files['restore.sh'],
            'Install.command': executableShellScripts
                ? [files['Install.command'], { os: 3, attrs: (0o100755 << 16) >>> 0 }]
                : files['Install.command'],
            'a.txt': files['a.txt']
        }, { mtime: new Date(1980, 0, 1), level: 9 });
        const entry = writeArchive(target, files, { executableShellScripts });
        assert.deepEqual(fs.readFileSync(target), Buffer.from(expected));
        assert.deepEqual(entry, {
            filename: 'fixture.zip', bytes: expected.length,
            sha256: createHash('sha256').update(expected).digest('hex')
        });
    }
});

test('standalone source refresh updates the ZIP, release index and checksum list together', t => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-source-refresh-'));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const out = path.join(root, 'dist/downloads');
    for (const dir of ['dist/downloads', 'tools', 'docs']) fs.mkdirSync(path.join(root, dir), { recursive: true });
    for (const file of ['bundle.cjs', 'archive.cjs']) {
        fs.copyFileSync(path.resolve(__dirname, '../tools', file), path.join(root, 'tools', file));
    }
    const core = { filename: 'core.zip', sha256: 'already-released-core' };
    const plugin = { filename: 'plugin.zip', sha256: 'already-released-plugin' };
    const index = path.join(out, 'index.json');
    fs.writeFileSync(index, JSON.stringify({ core, plugins: [plugin] }));
    let previous;
    for (const content of ['first install guide', 'updated install guide']) {
        fs.writeFileSync(path.join(root, 'docs/install.md'), content);
        execFileSync(process.execPath, ['tools/bundle.cjs', '--refresh-source'], {
            cwd: root, env: { ...process.env, NODE_PATH: path.resolve(__dirname, '../node_modules') }
        });
        const { source, ...unchanged } = JSON.parse(fs.readFileSync(index));
        assert.deepEqual(unchanged, { core, plugins: [plugin] });
        const bytes = fs.readFileSync(path.join(out, source.filename));
        assert.deepEqual(bytes, fs.readFileSync(path.join(root, 'dist', source.filename)));
        assert.equal(source.sha256, createHash('sha256').update(bytes).digest('hex'));
        assert.equal(source.bytes, bytes.length);
        assert.notEqual(source.sha256, previous);
        assert.equal(Buffer.from(unzipSync(bytes)['docs/install.md']).toString(), content);
        assert.equal(fs.readFileSync(path.join(out, 'SHA256SUMS.txt'), 'utf8'),
            [core, plugin, source].map(p => p.sha256 + '  ' + p.filename).join('\n') + '\n');
        previous = source.sha256;
    }
});
